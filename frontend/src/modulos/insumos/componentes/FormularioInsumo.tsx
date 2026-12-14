import React, { useMemo, useRef, useState } from 'react';
import { mensagemDeErro } from '../../../utils/apiError';
import {
  ALERGENOS,
  UNIDADES_POR_FAMILIA,
  familiaDaUnidade,
  fatorParaBase,
  unidadeBaseDe,
  type TipoInsumo,
  type UnidadeEmbalagem,
} from '../dominio';
import {
  custoEstimadoTexto,
  custoPorUnidadeParaExibir,
  estimarValorCompraCentavos,
  exibirQuantidadeBase,
  tamanhoBaseMilesimos,
} from '../formatacao';
import {
  centavosDoPreco,
  decimalParaMilesimos,
  mascararPreco,
  milesimosDeNumero,
  milesimosParaTexto,
  normalizarDigitosPreco,
} from '../../../utils/entradaNumerica';
import { atualizarInsumo, criarInsumo, lancarEstoque, statusDoErro, type Insumo } from '../api';
import { nutricaoDosTextos, textosDaNutricao } from '../nutricao';
import CamposNutricao from './CamposNutricao';
import { BotaoPilula } from '../../../componentes/marca';
import { CampoDinheiro } from '../../custos/componentes/Campos';
import AssistenteIA from '../../ia/AssistenteIA';
import { centavosDaSugestao, dentroDaLista, soSeVazio } from '../../ia/preenchimento';
import { dataTexto } from '../../relatorios/periodo';
import { MSG_NOME_EM_USO, mensagemDeFalhaAoSalvar } from '../mensagens';
import { validarInsumo, type CampoErro, type CamposInsumo, type ErrosInsumo } from '../validacao';

// Formulário de criar e editar insumo. Fica dentro de um Modal (na tela de Insumos).
// Erros do servidor: 400 mostra o texto dele; 409 de nome vai junto do campo; 402, 403 e 404
// têm texto próprio. Rede e 5xx o apiClient já mostra num toast.

const IDS: Record<CampoErro, string> = {
  nome: 'insumo-nome',
  quantidade: 'insumo-quantidade',
  preco: 'insumo-preco',
  estoque: 'insumo-estoque-quantidade',
  atual: 'insumo-estoque-atual',
  dataCompra: 'insumo-data-compra',
  valorCompra: 'insumo-valor-compra',
};
const ORDEM_CAMPOS: readonly CampoErro[] = ['nome', 'quantidade', 'preco', 'atual', 'estoque', 'dataCompra', 'valorCompra'];
const TODAS_UNIDADES: readonly UnidadeEmbalagem[] = ['g', 'kg', 'ml', 'L', 'un'];
const OPCOES_TIPO: readonly [TipoInsumo, string][] = [
  ['ingrediente', 'Ingrediente'],
  ['embalagem', 'Embalagem'],
  ['utensilio', 'Utensílio'],
];

const CLASSE_CAMPO = 'w-full min-h-12 px-4 rounded-pilula border-2 border-coral-claro bg-surface text-text-main focus:border-vinho outline-none';
const CLASSE_ROTULO = 'block px-2 text-sm font-bold text-text-main';
const CLASSE_AJUDA = 'text-xs text-text-muted';
const CLASSE_ERRO = 'text-sm font-bold text-danger';

function camposIniciais(insumo: Insumo | null): CamposInsumo {
  if (insumo === null) {
    return {
      nome: '',
      tipo: 'ingrediente',
      quantidadeAtual: '',
      quantidadeEmbalagem: '',
      unidadeEmbalagem: 'g',
      precoDigitos: '',
      alergenos: [],
      quantidadeEstoque: '',
      unidadeEstoque: 'g',
    };
  }
  // A API guarda a unidade base; aqui se volta à forma que a pessoa conhece (1,5 kg, não 1500 g).
  const embalagem = exibirQuantidadeBase(milesimosDeNumero(insumo.tamanho_embalagem_base), insumo.unidade_base);
  const minimo = milesimosDeNumero(insumo.estoque_minimo_base);
  const estoque = minimo === 0n ? null : exibirQuantidadeBase(minimo, insumo.unidade_base);
  const unidadeEstoque = estoque ? estoque.unidade : UNIDADES_POR_FAMILIA[familiaDaUnidade(embalagem.unidade)][0];
  const saldoNaUnidade = (milesimosDeNumero(insumo.saldo_base) * 1000n) / (1000n * fatorParaBase(unidadeEstoque));
  return {
    nome: insumo.nome,
    tipo: insumo.tipo,
    quantidadeAtual: insumo.saldo_base === 0 ? '' : milesimosParaTexto(saldoNaUnidade),
    quantidadeEmbalagem: embalagem.valor,
    unidadeEmbalagem: embalagem.unidade,
    precoDigitos: String(insumo.preco_embalagem_centavos),
    alergenos: [...insumo.alergenos],
    quantidadeEstoque: estoque ? estoque.valor : '',
    unidadeEstoque,
  };
}

function focarPrimeiroErro(erros: ErrosInsumo): void {
  const primeiro = ORDEM_CAMPOS.find((campo) => erros[campo] !== undefined);
  if (primeiro) document.getElementById(IDS[primeiro])?.focus();
}

interface PropsFormulario {
  /** null para criar; o insumo atual para editar. */
  insumo: Insumo | null;
  onSalvo: (salvo: Insumo, criado: boolean) => void;
  onCancelar: () => void;
  /** Chamado quando o servidor diz que o insumo não existe mais (404). */
  onAtualizarLista: () => void;
}

const FormularioInsumo: React.FC<PropsFormulario> = ({ insumo, onSalvo, onCancelar, onAtualizarLista }) => {
  const edicao = insumo !== null;
  const [campos, setCampos] = useState<CamposInsumo>(() => camposIniciais(insumo));
  const [nutricao, setNutricao] = useState(() => textosDaNutricao(insumo?.nutricao));
  const [registrarFinanceiro, setRegistrarFinanceiro] = useState(false);
  const [financeiroTocado, setFinanceiroTocado] = useState(false);
  const [tipoTocado, setTipoTocado] = useState(false);
  const [unidadeTocada, setUnidadeTocada] = useState(false);
  const [dataCompra, setDataCompra] = useState(() => dataTexto(new Date()));
  const [valorCompraEditado, setValorCompraEditado] = useState<number | null>(null);
  const [erros, setErros] = useState<ErrosInsumo>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // Ref além do estado: impede dois envios seguidos antes de o botão desabilitar.
  const enviandoRef = useRef(false);

  const familia = familiaDaUnidade(campos.unidadeEmbalagem);
  // Na edição a família não muda (o servidor recusa trocar massa por volume).
  const unidadesEmbalagem = edicao ? UNIDADES_POR_FAMILIA[familia] : TODAS_UNIDADES;
  const unidadesEstoque = UNIDADES_POR_FAMILIA[familia];

  const previa = useMemo(() => {
    const quantidade = decimalParaMilesimos(campos.quantidadeEmbalagem);
    if (quantidade === null || quantidade === 0n || campos.precoDigitos === '') return null;
    const tamanho = tamanhoBaseMilesimos(quantidade, campos.unidadeEmbalagem);
    return custoPorUnidadeParaExibir(
      custoEstimadoTexto(centavosDoPreco(campos.precoDigitos), tamanho),
      unidadeBaseDe(campos.unidadeEmbalagem)
    );
  }, [campos.quantidadeEmbalagem, campos.unidadeEmbalagem, campos.precoDigitos]);

  const valorCompraEstimado = useMemo(() => {
    if (campos.precoDigitos === '') return 0;
    const precoCentavos = centavosDoPreco(campos.precoDigitos);
    if (precoCentavos <= 0n) return 0;
    const qtdEmb = decimalParaMilesimos(campos.quantidadeEmbalagem);
    const qtdAtual = campos.quantidadeAtual.trim() !== '' ? decimalParaMilesimos(campos.quantidadeAtual) : null;
    if (
      qtdEmb !== null &&
      qtdEmb > 0n &&
      qtdAtual !== null &&
      qtdAtual > 0n &&
      unidadeBaseDe(campos.unidadeEstoque) === unidadeBaseDe(campos.unidadeEmbalagem)
    ) {
      const embBase = tamanhoBaseMilesimos(qtdEmb, campos.unidadeEmbalagem);
      const atualBase = tamanhoBaseMilesimos(qtdAtual, campos.unidadeEstoque);
      return estimarValorCompraCentavos(precoCentavos, embBase, atualBase);
    }
    return Number(precoCentavos);
  }, [
    campos.precoDigitos,
    campos.quantidadeEmbalagem,
    campos.unidadeEmbalagem,
    campos.quantidadeAtual,
    campos.unidadeEstoque,
  ]);

  const valorCompraCentavos = valorCompraEditado ?? valorCompraEstimado;

  const limparErro = (campo: CampoErro) => setErros((atuais) => ({ ...atuais, [campo]: undefined }));

  const trocarTipo = (novoTipo: TipoInsumo) => {
    setCampos((atuais) => ({
      ...atuais,
      tipo: novoTipo,
      ...(novoTipo === 'utensilio' ? { alergenos: [] } : {}),
    }));
    if (!edicao && !financeiroTocado) {
      setRegistrarFinanceiro(novoTipo === 'utensilio');
    }
  };

  const trocarUnidadeEmbalagem = (nova: UnidadeEmbalagem) => {
    setUnidadeTocada(true);
    if (familiaDaUnidade(nova) !== familia) {
      // Trocou a família (massa, volume ou unidades): o estoque mínimo não faz mais sentido. Limpa e avisa.
      setCampos((atuais) => ({
        ...atuais,
        unidadeEmbalagem: nova,
        quantidadeEstoque: '',
        unidadeEstoque: UNIDADES_POR_FAMILIA[familiaDaUnidade(nova)][0],
      }));
      setAviso('Você trocou a família da embalagem. O estoque mínimo foi limpo: informe de novo, na nova unidade.');
    } else {
      setCampos((atuais) => ({ ...atuais, unidadeEmbalagem: nova }));
    }
  };

  const alternarAlergeno = (chave: string) => {
    setCampos((atuais) => ({
      ...atuais,
      alergenos: atuais.alergenos.includes(chave)
        ? atuais.alergenos.filter((item) => item !== chave)
        : [...atuais.alergenos, chave],
    }));
  };

  const enviar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (enviandoRef.current) return;
    setErroGeral(null);
    const resultado = validarInsumo(
      {
        ...campos,
        registrarFinanceiro: !edicao && registrarFinanceiro,
        dataCompra,
        valorCompraCentavos,
      },
      { edicao }
    );
    setErros(resultado.erros);
    if (resultado.corpo === null) {
      focarPrimeiroErro(resultado.erros);
      return;
    }

    if (campos.tipo === 'ingrediente') {
      const { valor, erro } = nutricaoDosTextos(nutricao);
      if (erro) {
        setErroGeral(erro);
        return;
      }
      // Só manda quando há algo a gravar ou a apagar.
      if (valor !== null || insumo?.nutricao) resultado.corpo.nutricao = valor;
    }

    enviandoRef.current = true;
    setEnviando(true);
    try {
      const salvo = insumo ? await atualizarInsumo(insumo.id, resultado.corpo) : await criarInsumo(resultado.corpo);
      if (resultado.atualMilesimos !== null) {
        // Estoque atual = contagem da Camila: vira um movimento no livro de estoque (entrada ou ajuste).
        const desejado = resultado.atualMilesimos * fatorParaBase(campos.unidadeEstoque);
        const atual = insumo ? milesimosDeNumero(insumo.saldo_base) : 0n;
        const diferenca = desejado - atual;
        if (diferenca !== 0n) {
          const quantidade = milesimosParaTexto(diferenca < 0n ? -diferenca : diferenca, '.');
          const unidade = unidadeBaseDe(campos.unidadeEmbalagem);
          await lancarEstoque(
            salvo.id,
            diferenca > 0n && !insumo
              ? { tipo: 'entrada', quantidade, unidade }
              : { tipo: 'ajuste', quantidade, unidade, sentido: diferenca > 0n ? 'acrescimo' : 'reducao', motivo: 'Contagem na despensa' }
          );
        }
      }
      onSalvo(salvo, insumo === null);
    } catch (erro) {
      const status = statusDoErro(erro);
      if (status === 409) {
        const porNome: ErrosInsumo = { nome: MSG_NOME_EM_USO };
        setErros(porNome);
        focarPrimeiroErro(porNome);
      } else if (status === 400) {
        setErroGeral(mensagemDeErro(erro, 'Confira os dados do insumo.'));
      } else {
        setErroGeral(mensagemDeFalhaAoSalvar(status));
        if (status === 404) onAtualizarLista();
      }
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={enviar} noValidate className="p-6 md:p-8 space-y-6">
      <h2 className="font-marca text-2xl text-titulo">{edicao ? 'Editar item' : 'Novo item da despensa'}</h2>

      {!edicao && (
        <AssistenteIA
          tipo="insumo"
          aoAplicar={(sugestao) => {
            // Só preenche o que a cliente ainda não digitou.
            const tipoSugerido = dentroDaLista(sugestao.tipo, OPCOES_TIPO.map(([v]) => v));
            const unidadeSugerida = dentroDaLista(sugestao.unidade, TODAS_UNIDADES);
            const tipoFinal = tipoTocado || !tipoSugerido ? campos.tipo : tipoSugerido;
            const alergenosValidos = Array.isArray(sugestao.alergenos)
              ? ALERGENOS.map((a) => a.chave).filter((chave) => sugestao.alergenos.includes(chave))
              : [];
            const preco = centavosDaSugestao(sugestao.preco_centavos);
            setCampos((atuais) => {
              const embalagemVazia = atuais.quantidadeEmbalagem.trim() === '';
              const usarUnidade = unidadeSugerida !== null && embalagemVazia && !unidadeTocada;
              return {
                ...atuais,
                nome: soSeVazio(atuais.nome, sugestao.nome),
                tipo: tipoFinal,
                quantidadeEmbalagem:
                  embalagemVazia && sugestao.quantidade_embalagem !== null && sugestao.quantidade_embalagem > 0
                    ? milesimosParaTexto(milesimosDeNumero(sugestao.quantidade_embalagem))
                    : atuais.quantidadeEmbalagem,
                unidadeEmbalagem: usarUnidade ? unidadeSugerida : atuais.unidadeEmbalagem,
                unidadeEstoque: usarUnidade ? unidadeSugerida : atuais.unidadeEstoque,
                precoDigitos: atuais.precoDigitos === '' && preco !== null ? String(preco) : atuais.precoDigitos,
                quantidadeAtual:
                  atuais.quantidadeAtual.trim() === '' && sugestao.estoque_inicial !== null && sugestao.estoque_inicial > 0
                    ? milesimosParaTexto(milesimosDeNumero(sugestao.estoque_inicial))
                    : atuais.quantidadeAtual,
                alergenos:
                  tipoFinal === 'utensilio'
                    ? []
                    : atuais.alergenos.length === 0 && alergenosValidos.length > 0
                      ? alergenosValidos
                      : atuais.alergenos,
              };
            });
            if (!financeiroTocado && tipoFinal !== campos.tipo) {
              setRegistrarFinanceiro(tipoFinal === 'utensilio');
            }
            setValorCompraEditado(null);
            setErros({});
            setErroGeral(null);
          }}
        />
      )}

      <fieldset className="space-y-2">
        <legend className={CLASSE_ROTULO}>O que é?</legend>
        <div className="grid grid-cols-3 gap-2">
          {OPCOES_TIPO.map(([valor, rotulo]) => (
            <label
              key={valor}
              className={`flex min-h-12 cursor-pointer items-center justify-center rounded-pilula border-2 px-2 text-center text-xs font-bold sm:px-4 sm:text-sm ${
                campos.tipo === valor ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-text-main'
              }`}
            >
              <input
                type="radio"
                name="insumo-tipo"
                value={valor}
                checked={campos.tipo === valor}
                onChange={() => {
                  setTipoTocado(true);
                  trocarTipo(valor);
                }}
                className="sr-only"
              />
              {rotulo}
            </label>
          ))}
        </div>
        {campos.tipo === 'embalagem' && (
          <p className={CLASSE_AJUDA}>Saquinho, palito, adesivo, caixa: o custo entra por unidade produzida.</p>
        )}
        {campos.tipo === 'utensilio' && (
          <p className={CLASSE_AJUDA}>Forma, espátula, termômetro ou material da cozinha: controlado aqui e opcionalmente no Financeiro.</p>
        )}
      </fieldset>

      {aviso && <p role="status" className="text-sm font-bold text-text-main">{aviso}</p>}

      <div className="space-y-1">
        <label htmlFor={IDS.nome} className={CLASSE_ROTULO}>Nome do item</label>
        <input
          id={IDS.nome}
          type="text"
          autoComplete="off"
          value={campos.nome}
          onChange={(e) => {
            const { value } = e.target;
            setCampos((atuais) => ({ ...atuais, nome: value }));
            limparErro('nome');
          }}
          aria-invalid={erros.nome ? true : undefined}
          aria-describedby={erros.nome ? `${IDS.nome}-erro` : undefined}
          className={CLASSE_CAMPO}
        />
        {erros.nome && <p id={`${IDS.nome}-erro`} role="alert" className={CLASSE_ERRO}>{erros.nome}</p>}
      </div>

      <fieldset className="space-y-2">
        <legend className={CLASSE_ROTULO}>Embalagem que você compra</legend>
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1 space-y-1">
            <label htmlFor={IDS.quantidade} className="block text-sm font-bold text-text-main">Quantidade</label>
            <input
              id={IDS.quantidade}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={campos.quantidadeEmbalagem}
              onChange={(e) => {
                const { value } = e.target;
                setCampos((atuais) => ({ ...atuais, quantidadeEmbalagem: value }));
                limparErro('quantidade');
              }}
              aria-invalid={erros.quantidade ? true : undefined}
              aria-describedby={`${IDS.quantidade}-ajuda${erros.quantidade ? ` ${IDS.quantidade}-erro` : ''}`}
              className={CLASSE_CAMPO}
            />
          </div>
          <div className="space-y-1 sm:w-40">
            <label htmlFor="insumo-unidade" className="block text-sm font-bold text-text-main">Unidade</label>
            <select
              id="insumo-unidade"
              value={campos.unidadeEmbalagem}
              onChange={(e) => trocarUnidadeEmbalagem(e.target.value as UnidadeEmbalagem)}
              className={CLASSE_CAMPO}
            >
              {unidadesEmbalagem.map((unidade) => (
                <option key={unidade} value={unidade}>{unidade}</option>
              ))}
            </select>
          </div>
        </div>
        <p id={`${IDS.quantidade}-ajuda`} className={CLASSE_AJUDA}>
          Use vírgula ou ponto no decimal, como 1,5 ou 1.5. Sem separador de milhar: 1500 g se escreve 1500.
        </p>
        {erros.quantidade && <p id={`${IDS.quantidade}-erro`} role="alert" className={CLASSE_ERRO}>{erros.quantidade}</p>}
      </fieldset>

      <div className="space-y-1">
        <label htmlFor={IDS.preco} className={CLASSE_ROTULO}>Preço da embalagem (R$)</label>
        <input
          id={IDS.preco}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={mascararPreco(campos.precoDigitos)}
          onChange={(e) => {
            const digitos = normalizarDigitosPreco(e.target.value);
            setCampos((atuais) => ({ ...atuais, precoDigitos: digitos }));
            limparErro('preco');
          }}
          aria-invalid={erros.preco ? true : undefined}
          aria-describedby={`${IDS.preco}-ajuda${erros.preco ? ` ${IDS.preco}-erro` : ''}`}
          className={CLASSE_CAMPO}
        />
        <p id={`${IDS.preco}-ajuda`} className={CLASSE_AJUDA}>Digite só os números: 1250 vira 12,50.</p>
        {erros.preco && <p id={`${IDS.preco}-erro`} role="alert" className={CLASSE_ERRO}>{erros.preco}</p>}
      </div>

      <div
        aria-live="polite"
        className="rounded-card border border-border-subtle bg-background p-4 space-y-1"
      >
        {previa ? (
          <p className="text-sm font-bold text-text-main">Custo por unidade: {previa}</p>
        ) : (
          <p className="text-sm text-text-muted">Preencha a embalagem e o preço para ver a estimativa.</p>
        )}
        <p className={CLASSE_AJUDA}>Estimativa; o valor oficial vem do servidor</p>
      </div>

      {campos.tipo !== 'utensilio' && (
        <fieldset className="space-y-2">
          <legend className={CLASSE_ROTULO}>Alérgenos (se houver)</legend>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {ALERGENOS.map((alergeno) => (
              <label
                key={alergeno.chave}
                className="flex items-center gap-3 min-h-12 px-3 rounded-button border border-border-subtle text-sm font-bold text-text-main"
              >
                <input
                  type="checkbox"
                  checked={campos.alergenos.includes(alergeno.chave)}
                  onChange={() => alternarAlergeno(alergeno.chave)}
                  className="w-5 h-5 accent-primary"
                />
                <span>{alergeno.rotulo}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {campos.tipo === 'ingrediente' && (
        <CamposNutricao nome={campos.nome} unidadeBase={unidadeBaseDe(campos.unidadeEmbalagem)} textos={nutricao} aoMudar={setNutricao} />
      )}

      <fieldset className="space-y-2">
        <legend className={CLASSE_ROTULO}>Estoque (opcional)</legend>
        <div className="space-y-1">
          <label htmlFor={IDS.atual} className="block px-2 text-sm font-bold text-text-main">Quanto tem agora</label>
          <input
            id={IDS.atual}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={campos.quantidadeAtual}
            onChange={(e) => {
              const { value } = e.target;
              setCampos((atuais) => ({ ...atuais, quantidadeAtual: value }));
              limparErro('atual');
            }}
            aria-invalid={erros.atual ? true : undefined}
            className={CLASSE_CAMPO}
          />
          {erros.atual && <p role="alert" className={CLASSE_ERRO}>{erros.atual}</p>}
          <p className={CLASSE_AJUDA}>Na mesma unidade do mínimo abaixo. Deixe vazio para não mexer no estoque.</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1 space-y-1">
            <label htmlFor={IDS.estoque} className="block px-2 text-sm font-bold text-text-main">Quantidade mínima</label>
            <input
              id={IDS.estoque}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={campos.quantidadeEstoque}
              onChange={(e) => {
                const { value } = e.target;
                setCampos((atuais) => ({ ...atuais, quantidadeEstoque: value }));
                limparErro('estoque');
              }}
              aria-invalid={erros.estoque ? true : undefined}
              aria-describedby={`${IDS.estoque}-ajuda${erros.estoque ? ` ${IDS.estoque}-erro` : ''}`}
              className={CLASSE_CAMPO}
            />
          </div>
          <div className="space-y-1 sm:w-40">
            <label htmlFor="insumo-estoque-unidade" className="block text-sm font-bold text-text-main">Unidade do mínimo</label>
            <select
              id="insumo-estoque-unidade"
              value={campos.unidadeEstoque}
              onChange={(e) => setCampos((atuais) => ({ ...atuais, unidadeEstoque: e.target.value as UnidadeEmbalagem }))}
              className={CLASSE_CAMPO}
            >
              {unidadesEstoque.map((unidade) => (
                <option key={unidade} value={unidade}>{unidade}</option>
              ))}
            </select>
          </div>
        </div>
        <p id={`${IDS.estoque}-ajuda`} className={CLASSE_AJUDA}>
          Deixe vazio para não definir um mínimo. A unidade segue a família da embalagem.
        </p>
        {erros.estoque && <p id={`${IDS.estoque}-erro`} role="alert" className={CLASSE_ERRO}>{erros.estoque}</p>}
      </fieldset>

      {!edicao && (
        <fieldset className="space-y-3 rounded-card border-2 border-coral-claro bg-background p-4">
          <label className="flex min-h-12 cursor-pointer items-center gap-3 text-sm font-extrabold text-text-main">
            <input
              type="checkbox"
              checked={registrarFinanceiro}
              onChange={(e) => {
                setFinanceiroTocado(true);
                setRegistrarFinanceiro(e.target.checked);
                limparErro('dataCompra');
                limparErro('valorCompra');
              }}
              className="h-5 w-5 accent-primary"
            />
            <span>Contabilizar compra no Financeiro do mês</span>
          </label>
          <p className={CLASSE_AJUDA}>
            Lança esta compra automaticamente em Financeiro → Compras e gastos do mês.
          </p>

          {registrarFinanceiro && (
            <div className="space-y-3 pt-1">
              <div className="space-y-1">
                <label htmlFor={IDS.dataCompra} className={CLASSE_ROTULO}>Data da compra</label>
                <input
                  id={IDS.dataCompra}
                  type="date"
                  value={dataCompra}
                  onChange={(e) => {
                    setDataCompra(e.target.value);
                    limparErro('dataCompra');
                  }}
                  aria-invalid={erros.dataCompra ? true : undefined}
                  className={CLASSE_CAMPO}
                />
                {erros.dataCompra && <p role="alert" className={CLASSE_ERRO}>{erros.dataCompra}</p>}
              </div>

              <CampoDinheiro
                id={IDS.valorCompra}
                rotulo="Valor da compra"
                centavos={valorCompraCentavos}
                onChange={(novoValor) => {
                  setValorCompraEditado(novoValor);
                  limparErro('valorCompra');
                }}
                ajuda="Pré-calculado pelo preço e quantidade informada; você pode ajustar."
                erro={erros.valorCompra}
              />
            </div>
          )}
        </fieldset>
      )}

      {erroGeral && <p role="alert" className={CLASSE_ERRO}>{erroGeral}</p>}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <BotaoPilula type="button" variante="secundaria" seta={false} onClick={onCancelar}>
          Cancelar
        </BotaoPilula>
        <BotaoPilula type="submit" carregando={enviando} textoCarregando="Salvando...">
          {edicao ? 'Salvar alterações' : 'Cadastrar item'}
        </BotaoPilula>
      </div>
    </form>
  );
};

export default FormularioInsumo;
