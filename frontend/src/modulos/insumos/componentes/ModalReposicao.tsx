import React, { useMemo, useRef, useState } from 'react';
import { BotaoPilula } from '../../../componentes/marca';
import { useToast } from '../../../context/ToastContextValue';
import { mensagemDeErro } from '../../../utils/apiError';
import {
  decimalParaMilesimos,
  milesimosDeNumero,
  milesimosParaTexto,
  MSG_MILHAR_AMBIGUO,
  pareceMilharAmbiguo,
} from '../../../utils/entradaNumerica';
import { reaisDeCentavos } from '../../../utils/format';
import { CampoDinheiro } from '../../custos/componentes/Campos';
import { dataTexto } from '../../relatorios/periodo';
import { lancarEstoque, type Insumo } from '../api';
import {
  LIMITE_BASE_MILESIMOS,
  UNIDADES_POR_FAMILIA,
  familiaDaUnidade,
  type UnidadeEmbalagem,
} from '../dominio';
import { estimarValorCompraCentavos, exibirQuantidadeBase, formatarEmbalagem, tamanhoBaseMilesimos } from '../formatacao';
import {
  MSG_DATA_COMPRA_INVALIDA,
  MSG_QUANTIDADE_GRANDE,
  MSG_QUANTIDADE_INVALIDA,
  MSG_QUANTIDADE_ZERO,
  MSG_VALOR_COMPRA_INVALIDO,
} from '../validacao';

interface PropsModalReposicao {
  insumo: Insumo;
  onSalvo: () => void;
  onCancelar: () => void;
}

const CLASSE_CAMPO =
  'w-full min-h-12 px-4 rounded-pilula border-2 border-coral-claro bg-surface text-text-main focus:border-vinho outline-none';
const CLASSE_ROTULO = 'block px-2 text-sm font-bold text-text-main';
const CLASSE_AJUDA = 'text-xs text-text-muted';
const CLASSE_ERRO = 'text-sm font-bold text-danger';

/** Modal de compra/reposição de item da despensa, com lançamento opcional no Financeiro. */
const ModalReposicao: React.FC<PropsModalReposicao> = ({ insumo, onSalvo, onCancelar }) => {
  const { success } = useToast();
  const embalagemMilesimos = milesimosDeNumero(insumo.tamanho_embalagem_base);
  const exibicaoInicial = exibirQuantidadeBase(embalagemMilesimos, insumo.unidade_base);
  const unidadesDisponiveis = UNIDADES_POR_FAMILIA[familiaDaUnidade(exibicaoInicial.unidade)];

  const [quantidade, setQuantidade] = useState(exibicaoInicial.valor);
  const [unidade, setUnidade] = useState<UnidadeEmbalagem>(exibicaoInicial.unidade);
  const [registrarFinanceiro, setRegistrarFinanceiro] = useState(true);
  const [dataCompra, setDataCompra] = useState(() => dataTexto(new Date()));
  const [valorEditado, setValorEditado] = useState<number | null>(null);
  const [erroQuantidade, setErroQuantidade] = useState<string | null>(null);
  const [erroData, setErroData] = useState<string | null>(null);
  const [erroValor, setErroValor] = useState<string | null>(null);
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const enviandoRef = useRef(false);

  const valorEstimado = useMemo(() => {
    const qtdMilesimos = decimalParaMilesimos(quantidade);
    if (qtdMilesimos === null || qtdMilesimos <= 0n || pareceMilharAmbiguo(quantidade)) return 0;
    const baseMilesimos = tamanhoBaseMilesimos(qtdMilesimos, unidade);
    return estimarValorCompraCentavos(
      BigInt(insumo.preco_embalagem_centavos),
      embalagemMilesimos,
      baseMilesimos
    );
  }, [quantidade, unidade, insumo.preco_embalagem_centavos, embalagemMilesimos]);

  const valorCentavos = valorEditado ?? valorEstimado;

  const aplicarMultiploEmbalagem = (multiplicador: bigint) => {
    const totalBase = embalagemMilesimos * multiplicador;
    const exibido = exibirQuantidadeBase(totalBase, insumo.unidade_base);
    setQuantidade(exibido.valor);
    setUnidade(exibido.unidade);
    setValorEditado(null);
    setErroQuantidade(null);
    setErroValor(null);
  };

  const enviar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (enviandoRef.current) return;

    setErroGeral(null);
    let ok = true;

    const qtdMilesimos = decimalParaMilesimos(quantidade);
    if (pareceMilharAmbiguo(quantidade)) {
      setErroQuantidade(MSG_MILHAR_AMBIGUO);
      ok = false;
    } else if (qtdMilesimos === null) {
      setErroQuantidade(MSG_QUANTIDADE_INVALIDA);
      ok = false;
    } else if (qtdMilesimos === 0n) {
      setErroQuantidade(MSG_QUANTIDADE_ZERO);
      ok = false;
    } else if (tamanhoBaseMilesimos(qtdMilesimos, unidade) > LIMITE_BASE_MILESIMOS) {
      setErroQuantidade(MSG_QUANTIDADE_GRANDE);
      ok = false;
    } else {
      setErroQuantidade(null);
    }

    if (registrarFinanceiro) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dataCompra.trim())) {
        setErroData(MSG_DATA_COMPRA_INVALIDA);
        ok = false;
      } else {
        setErroData(null);
      }
      if (!Number.isSafeInteger(valorCentavos) || valorCentavos <= 0) {
        setErroValor(MSG_VALOR_COMPRA_INVALIDO);
        ok = false;
      } else {
        setErroValor(null);
      }
    } else {
      setErroData(null);
      setErroValor(null);
    }

    if (!ok || qtdMilesimos === null) return;

    enviandoRef.current = true;
    setEnviando(true);
    try {
      await lancarEstoque(insumo.id, {
        tipo: 'entrada',
        quantidade: milesimosParaTexto(qtdMilesimos, '.'),
        unidade,
        ...(registrarFinanceiro
          ? {
              registrar_financeiro: true,
              valor_centavos: valorCentavos,
              data_compra: dataCompra.trim(),
            }
          : {}),
      });
      success(
        registrarFinanceiro
          ? `Reposição de ${insumo.nome} registrada e lançada no financeiro.`
          : `Reposição de ${insumo.nome} registrada no estoque.`
      );
      onSalvo();
    } catch (e) {
      setErroGeral(mensagemDeErro(e, 'Não foi possível registrar a reposição agora.'));
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={enviar} noValidate className="space-y-5 p-6 md:p-8">
      <div className="space-y-1">
        <h2 className="font-marca text-2xl text-titulo">Comprar / Repor</h2>
        <p className="text-sm font-bold text-text-main">{insumo.nome}</p>
        <p className={CLASSE_AJUDA}>
          Saldo atual: {formatarEmbalagem(milesimosDeNumero(insumo.saldo_base), insumo.unidade_base)} · Embalagem de{' '}
          {formatarEmbalagem(embalagemMilesimos, insumo.unidade_base)} por {reaisDeCentavos(insumo.preco_embalagem_centavos)}
        </p>
      </div>

      {erroGeral && <p role="alert" className={CLASSE_ERRO}>{erroGeral}</p>}

      <div className="space-y-2">
        <p className={CLASSE_ROTULO}>Atalhos por embalagem</p>
        <div className="flex flex-wrap gap-2">
          {([1n, 2n, 5n] as const).map((n) => (
            <button
              key={String(n)}
              type="button"
              onClick={() => aplicarMultiploEmbalagem(n)}
              className="min-h-12 rounded-pilula border-2 border-coral-claro bg-surface px-3.5 text-xs font-bold text-text-main"
            >
              {String(n)} {n === 1n ? 'emb.' : 'embs.'}
            </button>
          ))}
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className={CLASSE_ROTULO}>Quanto você comprou?</legend>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="flex-1 space-y-1">
            <label htmlFor="reposicao-quantidade" className="block px-2 text-sm font-bold text-text-main">
              Quantidade
            </label>
            <input
              id="reposicao-quantidade"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={quantidade}
              onChange={(e) => {
                setQuantidade(e.target.value);
                setErroQuantidade(null);
              }}
              aria-invalid={erroQuantidade ? true : undefined}
              className={CLASSE_CAMPO}
            />
          </div>
          <div className="space-y-1 sm:w-36">
            <label htmlFor="reposicao-unidade" className="block px-2 text-sm font-bold text-text-main">
              Unidade
            </label>
            <select
              id="reposicao-unidade"
              value={unidade}
              onChange={(e) => setUnidade(e.target.value as UnidadeEmbalagem)}
              className={CLASSE_CAMPO}
            >
              {unidadesDisponiveis.map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
          </div>
        </div>
        {erroQuantidade && <p role="alert" className={CLASSE_ERRO}>{erroQuantidade}</p>}
      </fieldset>

      <fieldset className="space-y-3 rounded-card border-2 border-coral-claro bg-background p-4">
        <label className="flex min-h-12 cursor-pointer items-center gap-3 text-sm font-extrabold text-text-main">
          <input
            type="checkbox"
            checked={registrarFinanceiro}
            onChange={(e) => {
              setRegistrarFinanceiro(e.target.checked);
              setErroData(null);
              setErroValor(null);
            }}
            className="h-5 w-5 accent-primary"
          />
          <span>Lançar compra no financeiro do mês</span>
        </label>

        {registrarFinanceiro && (
          <div className="space-y-3 pt-1">
            <div className="space-y-1">
              <label htmlFor="reposicao-data" className={CLASSE_ROTULO}>Data da compra</label>
              <input
                id="reposicao-data"
                type="date"
                value={dataCompra}
                onChange={(e) => {
                  setDataCompra(e.target.value);
                  setErroData(null);
                }}
                aria-invalid={erroData ? true : undefined}
                className={CLASSE_CAMPO}
              />
              {erroData && <p role="alert" className={CLASSE_ERRO}>{erroData}</p>}
            </div>

            <CampoDinheiro
              id="reposicao-valor"
              rotulo="Valor da compra"
              centavos={valorCentavos}
              onChange={(novoValor) => {
                setValorEditado(novoValor);
                setErroValor(null);
              }}
              ajuda="Estimado pelo preço da embalagem; altere se pagou outro valor."
              erro={erroValor ?? undefined}
            />
          </div>
        )}
      </fieldset>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <BotaoPilula type="button" variante="secundaria" seta={false} onClick={onCancelar}>
          Cancelar
        </BotaoPilula>
        <BotaoPilula type="submit" carregando={enviando} textoCarregando="Registrando...">
          Confirmar reposição
        </BotaoPilula>
      </div>
    </form>
  );
};

export default ModalReposicao;
