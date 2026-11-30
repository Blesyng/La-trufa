import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../../componentes/marca';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { useToast } from '../../../context/ToastContextValue';
import { mensagemDeErro } from '../../../utils/apiError';
import { milesimosDeNumero, milesimosParaTexto } from '../../../utils/entradaNumerica';
import { useCasca } from '../../casca/contextos';
import { buscarConfig, CONFIG_PADRAO, type ConfigCustos } from '../../custos/api';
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
} from '../corpo';
import { ATRASO_PREVIA_MS, CATEGORIAS, type UnidadeEmbalagem } from '../dominio';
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
  const { success } = useToast();
  const [campos, setCampos] = useState<CamposReceita>(() => (receita ? camposDaReceita(receita) : camposVazios()));
  const [erros, setErros] = useState<ErrosReceita>({ linhas: {} });
  const [erroServidor, setErroServidor] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [previa, setPrevia] = useState<{ chave: string; ficha: FichaReceita; alergenos: string[] } | null>(
    receita?.ficha ? { chave: '', ficha: receita.ficha, alergenos: receita.alergenos } : null
  );

  const contexto = useMemo(() => contextoDaReceita(receita, config), [receita, config]);
  const mapaDespensa = useMemo(() => new Map(despensa.map((d) => [d.id, d])), [despensa]);
  const ingredientesDisponiveis = useMemo(() => despensa.filter((d) => d.tipo === 'ingrediente'), [despensa]);
  const embalagensDisponiveis = useMemo(() => despensa.filter((d) => d.tipo === 'embalagem'), [despensa]);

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

      <CartaoMarca className="space-y-4">
        <CampoPilula
          id="receita-nome"
          rotulo="Nome da receita"
          rotuloVisivel
          placeholder="Ex.: Dindin de Ninho"
          autoComplete="off"
          value={campos.nome}
          disabled={!podeEscrever}
          erro={erros.nome}
          onChange={(e) => atualizar({ nome: e.target.value })}
        />
        <div className="space-y-1.5">
          <label htmlFor="receita-categoria" className="block px-4 text-sm font-bold text-text-main">Categoria</label>
          <select
            id="receita-categoria"
            value={campos.categoria}
            disabled={!podeEscrever}
            onChange={(e) => atualizar({ categoria: e.target.value })}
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
