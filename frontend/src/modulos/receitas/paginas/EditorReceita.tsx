import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../../componentes/marca';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { useToast } from '../../../context/ToastContextValue';
import { mensagemDeErro } from '../../../utils/apiError';
import { milesimosDeNumero, milesimosParaTexto } from '../../../utils/entradaNumerica';
import { useCasca } from '../../casca/contextos';
import { AssistenteIA } from '../../ia/AssistenteIA';
import type { SugestaoReceitaIA } from '../../ia/api';
import { dentroDaLista, soSeVazio } from '../../ia/preenchimento';
import { buscarConfig, CONFIG_PADRAO, type ConfigCustos } from '../../custos/api';
import CampoSaborAutocomplete from '../../custos/componentes/CampoSaborAutocomplete';
import { sugerirNomePorIngredientes } from '../../custos/sugestoesSabor';
import {
  atualizarReceita,
  buscarReceita,
  calcularPrevia,
  criarReceita,
  listarDespensa,
  statusDoErro,
  type FichaReceita,
  type ItemDespensa,
  type ReceitaDetalhe,
} from '../api';
import {
  camposVazios,
  centavosParaReais,
  montarCorpo,
  novaLinha,
  type CamposReceita,
  type ContextoCorpo,
  type ErrosReceita,
  type LinhaItem,
} from '../corpo';
import { ATRASO_PREVIA_MS, CATEGORIAS, UNIDADES_POR_BASE, type UnidadeEmbalagem } from '../dominio';
import {
  EXPLICACAO_PLANO,
  MSG_FALHA_CARREGAR,
  MSG_FALHA_SALVAR,
  MSG_NOME_EM_USO,
  MSG_PLANO,
  MSG_SEM_PERMISSAO_SALVAR,
  MSG_SUMIU,
} from '../mensagens';
import FichaVivo from '../componentes/FichaVivo';
import LinhasItens from '../componentes/LinhasItens';

// Editor de receita (nova e existente): categoria, ingredientes com quantidade, embalagens por
// unidade, rendimento, tempo de trabalho, validade e alérgenos. A ficha ao vivo vem do servidor
// (POST /api/receitas/calcular) enquanto se digita. Valor da hora e gás/luz/água vêm de "Custos e taxas".

interface Carregado {
  receita: ReceitaDetalhe | null;
  despensa: ItemDespensa[];
  config: ConfigCustos;
}

function camposDaReceita(r: ReceitaDetalhe): CamposReceita {
  const linha = (i: ReceitaDetalhe['itens'][number]) =>
    novaLinha({
      itemId: String(i.ingrediente_id),
      quantidade: milesimosParaTexto(milesimosDeNumero(i.quantidade)),
      unidade: i.unidade as UnidadeEmbalagem,
      perda: String(i.perda_percentual),
    });
  return {
    nome: r.nome,
    categoria: r.categoria,
    rendimento: milesimosParaTexto(milesimosDeNumero(r.rendimento_unidades)),
    tempoMinutos: r.horas * 60 + r.minutos === 0 ? '' : String(r.horas * 60 + r.minutos),
    validadeDias: r.validade_dias === null ? '' : String(r.validade_dias),
    ingredientes: r.itens.filter((i) => i.tipo !== 'embalagem').map(linha),
    embalagens: r.itens.filter((i) => i.tipo === 'embalagem').map(linha),
  };
}

function contextoDaReceita(r: ReceitaDetalhe | null, config: ConfigCustos): ContextoCorpo {
  const opcoes = (r?.opcoes ?? []).map((o) => ({
    grupo: o.grupo,
    nome: o.nome,
    custo_adicional: centavosParaReais(o.custo_adicional_centavos),
    preco_adicional: centavosParaReais(o.preco_adicional_centavos),
  }));
  if (config.configurado) {
    return { valorHora: centavosParaReais(config.valor_hora_centavos), indiretosPercentual: (config.gas_luz_agua_bp / 100).toFixed(2), opcoes };
  }
  return {
    valorHora: centavosParaReais(r?.valor_hora_centavos ?? 0),
    indiretosPercentual: String(r?.indiretos_percentual ?? 0),
    opcoes,
  };
}

const Formulario: React.FC<Carregado & { podeEscrever: boolean }> = ({ receita, despensa, config, podeEscrever }) => {
  const navegar = useNavigate();
  const { success, info } = useToast();
  const [campos, setCampos] = useState<CamposReceita>(() => (receita ? camposDaReceita(receita) : camposVazios()));
  const [erros, setErros] = useState<ErrosReceita>({ linhas: {} });
  const [erroServidor, setErroServidor] = useState<string | null>(null);
  const [categoriaTocada, setCategoriaTocada] = useState(false);
  const [avisoIA, setAvisoIA] = useState<string | null>(null);
  const [avisoSugestaoNome, setAvisoSugestaoNome] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [previa, setPrevia] = useState<{ chave: string; ficha: FichaReceita; alergenos: string[] } | null>(
    receita?.ficha ? { chave: '', ficha: receita.ficha, alergenos: receita.alergenos } : null
  );

  const contexto = useMemo(() => contextoDaReceita(receita, config), [receita, config]);
  const mapaDespensa = useMemo(() => new Map(despensa.map((d) => [d.id, d])), [despensa]);
  const ingredientesDisponiveis = useMemo(() => despensa.filter((d) => d.tipo === 'ingrediente'), [despensa]);
  const embalagensDisponiveis = useMemo(() => despensa.filter((d) => d.tipo === 'embalagem'), [despensa]);

  const nomesIngredientesSelecionados = useMemo(
    () =>
      campos.ingredientes
        .map((linha) => (linha.itemId === '' ? null : (mapaDespensa.get(Number(linha.itemId))?.nome ?? null)))
        .filter((nome): nome is string => nome !== null),
    [campos.ingredientes, mapaDespensa],
  );

  const nomeSugeridoPelosIngredientes = useMemo(
    () => sugerirNomePorIngredientes(nomesIngredientesSelecionados, campos.categoria),
    [nomesIngredientesSelecionados, campos.categoria],
  );

  const sugestoesExtrasNome = useMemo(
    () => (nomeSugeridoPelosIngredientes ? [nomeSugeridoPelosIngredientes] : []),
    [nomeSugeridoPelosIngredientes],
  );

  // Ficha ao vivo: chave = o corpo da prévia. Só pede ao servidor quando o corpo muda.
  const corpoPrevia = useMemo(() => montarCorpo(campos, mapaDespensa, contexto, { modoPrevia: true }).corpo, [campos, mapaDespensa, contexto]);
  const chavePrevia = corpoPrevia ? JSON.stringify(corpoPrevia) : '';
  const corpoRef = useRef(corpoPrevia);
  useEffect(() => {
    corpoRef.current = corpoPrevia;
  }, [corpoPrevia]);

  useEffect(() => {
    if (chavePrevia === '' || !corpoRef.current) return undefined;
    const controle = new AbortController();
    const relogio = window.setTimeout(() => {
      const corpo = corpoRef.current;
      if (!corpo) return;
      calcularPrevia(corpo, controle.signal)
        .then(({ ficha, alergenos }) => setPrevia({ chave: chavePrevia, ficha, alergenos }))
        .catch(() => {
          // Falha ao calcular: mantém a última ficha; o erro de verdade aparece ao salvar.
        });
    }, ATRASO_PREVIA_MS);
    return () => {
      window.clearTimeout(relogio);
      controle.abort();
    };
  }, [chavePrevia]);

  const atualizar = (parcial: Partial<CamposReceita>) => setCampos((atual) => ({ ...atual, ...parcial }));

  const sugerirNomeDosIngredientes = () => {
    if (nomeSugeridoPelosIngredientes !== '') {
      atualizar({ nome: nomeSugeridoPelosIngredientes });
      setErros((e) => ({ ...e, nome: undefined }));
      setAvisoSugestaoNome(null);
    } else {
      setAvisoSugestaoNome('Adicione um ingrediente de sabor (ex.: Ninho, Nutella, Morango) para sugerir o nome.');
    }
  };

  const aplicarSugestaoIA = (sugestao: SugestaoReceitaIA) => {
    const novosIngredientes: LinhaItem[] = [];
    const novasEmbalagens: LinhaItem[] = [];
    const naoEncontrados: string[] = [];

    for (const item of sugestao.itens) {
      const despensaItem = item.ingredient_id !== null ? mapaDespensa.get(item.ingredient_id) : undefined;
      if (!despensaItem) {
        const rotulo = item.nome.trim();
        if (rotulo !== '') naoEncontrados.push(rotulo);
        continue;
      }
      const permitidas = UNIDADES_POR_BASE[despensaItem.unidade_base];
      const unidade: UnidadeEmbalagem = permitidas.includes(item.unidade) ? item.unidade : permitidas[0];
      const quantidade = item.quantidade > 0 ? milesimosParaTexto(milesimosDeNumero(item.quantidade)) : '';
      const linha = novaLinha({
        itemId: String(despensaItem.id),
        quantidade,
        unidade,
      });
      if (despensaItem.tipo === 'embalagem') {
        novasEmbalagens.push(linha);
      } else {
        novosIngredientes.push(linha);
      }
    }

    setCampos((atual) => {
      const ingredientesExistentes = atual.ingredientes.filter(
        (l) => l.itemId !== '' || l.quantidade.trim() !== '',
      );
      const embalagensExistentes = atual.embalagens.filter(
        (l) => l.itemId !== '' || l.quantidade.trim() !== '',
      );
      const ingredientesFinais =
        novosIngredientes.length > 0
          ? [...ingredientesExistentes, ...novosIngredientes]
          : atual.ingredientes;
      const embalagensFinais =
        novasEmbalagens.length > 0
          ? [...embalagensExistentes, ...novasEmbalagens]
          : atual.embalagens;

      return {
        ...atual,
        // Só preenche o que a cliente ainda não digitou.
        nome: soSeVazio(atual.nome, sugestao.nome),
        categoria: categoriaTocada ? atual.categoria : (dentroDaLista(sugestao.categoria.trim(), CATEGORIAS) ?? atual.categoria),
        rendimento:
          atual.rendimento.trim() === '' && sugestao.rendimento_unidades !== null && sugestao.rendimento_unidades > 0
            ? milesimosParaTexto(milesimosDeNumero(sugestao.rendimento_unidades))
            : atual.rendimento,
        tempoMinutos:
          atual.tempoMinutos.trim() === '' && sugestao.tempo_minutos !== null && sugestao.tempo_minutos >= 0
            ? String(Math.round(sugestao.tempo_minutos))
            : atual.tempoMinutos,
        ingredientes: ingredientesFinais,
        embalagens: embalagensFinais,
      };
    });

    setErros({ linhas: {} });
    setAvisoSugestaoNome(null);

    if (naoEncontrados.length > 0) {
      const mensagem = `Não encontrados na despensa: ${naoEncontrados.join(', ')}. Cadastre-os na Despensa para incluir na receita.`;
      setAvisoIA(mensagem);
      info(mensagem);
    } else {
      setAvisoIA(null);
    }
  };

  const salvar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroServidor(null);
    const { erros: novos, corpo } = montarCorpo(campos, mapaDespensa, contexto);
    setErros(novos);
    if (!corpo) {
      document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    setSalvando(true);
    try {
      const salva = receita ? await atualizarReceita(receita.id, corpo) : await criarReceita(corpo);
      success(receita ? `${salva.nome} atualizada.` : `${salva.nome} criada.`);
      navegar('/receitas');
    } catch (erro) {
      const status = statusDoErro(erro);
      if (status === 409) setErros({ linhas: {}, nome: MSG_NOME_EM_USO });
      else if (status === 402) setErroServidor(`${MSG_PLANO}. ${EXPLICACAO_PLANO}`);
      else if (status === 403) setErroServidor(MSG_SEM_PERMISSAO_SALVAR);
      else if (status === 404) setErroServidor(MSG_SUMIU);
      else if (status === 400) setErroServidor(mensagemDeErro(erro, 'Confira os dados da receita.'));
      else setErroServidor(MSG_FALHA_SALVAR);
    } finally {
      setSalvando(false);
    }
  };


  return (
    <form onSubmit={salvar} noValidate className="space-y-5">
      {erroServidor && <p role="alert" className="rounded-card border-2 border-danger bg-surface p-3 text-sm font-bold text-text-main">{erroServidor}</p>}
      {erros.geral && <p role="alert" className="rounded-card border-2 border-danger bg-surface p-3 text-sm font-bold text-text-main">{erros.geral}</p>}
      {!config.configurado && (
        <p role="status" className="rounded-card border-2 border-dourado bg-creme-claro p-3 text-sm font-bold text-vinho-escuro">
          Preencha <Link to="/custos" className="underline">Custos e taxas</Link> para o custo incluir o valor da sua hora e o gás, luz e água.
        </p>
      )}

      {podeEscrever && <AssistenteIA tipo="receita" aoAplicar={aplicarSugestaoIA} />}
      {avisoIA && (
        <p role="status" className="rounded-card border-2 border-dourado bg-surface p-3 text-sm font-bold text-text-main">
          {avisoIA}
        </p>
      )}

      <CartaoMarca className="space-y-4">
        <div className="space-y-2">
          <CampoSaborAutocomplete
            id="receita-nome"
            rotulo="Nome da receita"
            placeholder="Ex.: Dindin de Ninho"
            valor={campos.nome}
            disabled={!podeEscrever}
            erro={erros.nome}
            sugestoesExtras={sugestoesExtrasNome}
            onChange={(novoNome) => {
              atualizar({ nome: novoNome });
              setErros((e) => ({ ...e, nome: undefined }));
              setAvisoSugestaoNome(null);
            }}
          />
          {podeEscrever && nomesIngredientesSelecionados.length > 0 && (
            <div className="space-y-1.5 px-1">
              <button
                type="button"
                onClick={sugerirNomeDosIngredientes}
                className="inline-flex min-h-12 items-center gap-1.5 rounded-pilula border border-dourado bg-background px-3.5 py-2 text-xs font-extrabold text-titulo hover:border-vinho"
              >
                <Sparkles size={15} aria-hidden="true" className="text-dourado" />
                Sugerir nome pelos ingredientes
              </button>
              {avisoSugestaoNome && (
                <p role="status" className="px-3 text-xs font-semibold text-text-muted">
                  {avisoSugestaoNome}
                </p>
              )}
            </div>
          )}
        </div>
        <div className="space-y-1.5">
          <label htmlFor="receita-categoria" className="block px-4 text-sm font-bold text-text-main">Categoria</label>
          <select
            id="receita-categoria"
            value={campos.categoria}
            disabled={!podeEscrever}
            onChange={(e) => {
              setCategoriaTocada(true);
              atualizar({ categoria: e.target.value });
            }}
            className="min-h-12 w-full rounded-pilula border-2 border-coral-claro bg-surface px-4 text-base text-text-main outline-none focus:border-vinho"
          >
            {CATEGORIAS.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
            {!CATEGORIAS.some((c) => c === campos.categoria) && <option value={campos.categoria}>{campos.categoria}</option>}
          </select>
        </div>
        <CampoPilula
          id="receita-rendimento"
          rotulo="Rende quantas unidades"
          rotuloVisivel
          inputMode="decimal"
          placeholder="Ex.: 20"
          autoComplete="off"
          value={campos.rendimento}
          disabled={!podeEscrever}
          erro={erros.rendimento}
          onChange={(e) => atualizar({ rendimento: e.target.value })}
        />
        <div className="grid grid-cols-2 items-end gap-3">
          <CampoPilula
            id="receita-tempo"
            rotulo="Tempo de trabalho (min)"
            rotuloVisivel
            inputMode="numeric"
            placeholder="Ex.: 90"
            autoComplete="off"
            value={campos.tempoMinutos}
            disabled={!podeEscrever}
            erro={erros.tempo}
            onChange={(e) => atualizar({ tempoMinutos: e.target.value.replace(/\D/g, '').slice(0, 5) })}
          />
          <CampoPilula
            id="receita-validade"
            rotulo="Validade (dias)"
            rotuloVisivel
            inputMode="numeric"
            placeholder="Ex.: 60"
            autoComplete="off"
            value={campos.validadeDias}
            disabled={!podeEscrever}
            erro={erros.validade}
            onChange={(e) => atualizar({ validadeDias: e.target.value.replace(/\D/g, '').slice(0, 4) })}
          />
        </div>
      </CartaoMarca>

      <CartaoMarca className="space-y-5">
        <LinhasItens
          titulo="Ingredientes"
          tipo="ingrediente"
          linhas={campos.ingredientes}
          opcoes={ingredientesDisponiveis}
          erros={erros.linhas}
          disabled={!podeEscrever}
          onMudar={(ingredientes) => atualizar({ ingredientes })}
          onNova={() => novaLinha()}
        />
        <LinhasItens
          titulo="Embalagens (por unidade)"
          tipo="embalagem"
          linhas={campos.embalagens}
          opcoes={embalagensDisponiveis}
          erros={erros.linhas}
          disabled={!podeEscrever}
          onMudar={(embalagens) => atualizar({ embalagens })}
          onNova={() => novaLinha({ quantidade: '1', unidade: 'un' })}
        />
      </CartaoMarca>

      <FichaVivo
        ficha={previa?.ficha ?? null}
        alergenos={previa?.alergenos ?? []}
        atualizando={chavePrevia !== '' && previa?.chave !== chavePrevia && previa?.chave !== ''}
      />

      <div className="space-y-3">
        {podeEscrever && (
          <BotaoPilula type="submit" carregando={salvando} textoCarregando="Salvando...">
            {receita ? 'Salvar receita' : 'Criar receita'}
          </BotaoPilula>
        )}
        {receita && podeEscrever && (
          <BotaoPilula to={`/sabores/novo?receita=${receita.id}`} variante="dourada">Criar sabor com esta receita</BotaoPilula>
        )}
        <BotaoPilula to="/receitas" variante="secundaria" seta={false}>Voltar para as receitas</BotaoPilula>
      </div>
    </form>
  );
};

const EditorReceita: React.FC = () => {
  const { id } = useParams();
  const { papel } = useCasca();
  const idReceita = id ? Number(id) : null;
  const [carregado, setCarregado] = useState<Carregado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    const controle = new AbortController();
    const { signal } = controle;
    (async () => {
      const [despensa, config, receita] = await Promise.all([
        listarDespensa(signal),
        buscarConfig(signal).catch(() => CONFIG_PADRAO),
        idReceita === null ? Promise.resolve(null) : buscarReceita(idReceita, signal),
      ]);
      setCarregado({ receita, despensa, config });
      setErro(null);
    })().catch((e) => {
      if (!signal.aborted) setErro(statusDoErro(e) === 404 ? MSG_SUMIU : MSG_FALHA_CARREGAR);
    });
    return () => controle.abort();
  }, [idReceita, tentativa]);

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <TituloMarca>{idReceita === null ? 'Nova receita' : (carregado?.receita?.nome ?? 'Receita')}</TituloMarca>
        <p className="text-sm text-text-muted">Ingredientes, embalagem e tempo: o sistema calcula o custo de cada unidade.</p>
      </header>
      {erro && (
        <CartaoMarca className="space-y-3">
          <p role="alert" className="text-sm font-bold text-text-main">{erro}</p>
          <BotaoPilula variante="secundaria" seta={false} onClick={() => setTentativa((t) => t + 1)}>Tentar de novo</BotaoPilula>
        </CartaoMarca>
      )}
      {carregado === null && !erro && <SkeletonList count={3} />}
      {carregado && <Formulario key={carregado.receita?.id ?? 'nova'} {...carregado} podeEscrever={papel === 'owner' || papel === 'manager'} />}
    </div>
  );
};

export default EditorReceita;
