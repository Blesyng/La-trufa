import { useContext, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { BotaoPilula, CartaoMarca, CaixasCodigo } from '../../../componentes/marca';
import { AuthContext } from '../../../context/AuthContextValue';
import { useConfirm } from '../../../context/ConfirmContextValue';
import { mensagemDeErro } from '../../../utils/apiError';
import { nomeDaLoja } from '../../casca/perfil';
import {
  cancelarCodigo,
  gerarCodigosAvulsos,
  lerConfigPainel,
  listarCodigos,
  type CodigoFidelidade,
  type StatusCodigo,
} from '../api';
import { dataHora, dinheiro, exibirWhatsapp, nomeCanal } from '../formatacao';
import EtiquetaCodigoTermica from '../impressao/EtiquetaCodigoTermica';
import { acionarImpressaoNavegadorCodigo, imprimirCodigoEscPos } from '../impressao/impressoraTermica';
import { Chip, Estado, classeCampo } from './ui';
import { useCarga } from './useCarga';

const ROTULO_STATUS: Record<StatusCodigo, string> = { aberto: 'Em aberto', validado: 'Validado', expirado: 'Expirado', cancelado: 'Cancelado' };
const COR_STATUS: Record<StatusCodigo, string> = {
  aberto: 'bg-dourado text-tinta',
  validado: 'bg-vinho text-white',
  expirado: 'bg-coral-claro text-vinho-escuro',
  cancelado: 'bg-creme text-text-muted line-through',
};

function Linha({
  c,
  aoCancelar,
  aoImprimir,
  imprimindo,
}: {
  c: CodigoFidelidade;
  aoCancelar: (codigo: CodigoFidelidade) => void;
  aoImprimir: (codigo: CodigoFidelidade) => void;
  imprimindo: boolean;
}) {
  return (
    <CartaoMarca como="div" compacto>
      <div className="flex items-center justify-between gap-3">
        <span
          className="font-codigo text-3xl font-extrabold leading-none tracking-[0.12em] text-titulo"
          aria-label={`Código ${c.codigo.split('').join(' ')}`}
        >
          {c.codigo}
        </span>
        <span className={`rounded-pilula px-3 py-1 text-xs font-bold ${COR_STATUS[c.status]}`}>{ROTULO_STATUS[c.status]}</span>
      </div>
      <p className="mt-1 text-xs text-text-muted">
        Gerado {dataHora(c.gerado_em)} · {c.status === 'validado' ? `validado ${dataHora(c.usado_em)}` : `vale até ${dataHora(c.expira_em)}`}
      </p>
      {c.sabores && <p className="mt-1 text-sm font-semibold">{c.sabores}</p>}
      {(c.canal || c.total_centavos) && <p className="text-xs">{[nomeCanal(c.canal), c.total_centavos ? dinheiro(c.total_centavos) : ''].filter(Boolean).join(' · ')}</p>}
      {c.codigo_lote && <p className="text-xs text-text-muted">Lote {c.codigo_lote}</p>}
      {c.observacao && !c.sabores && <p className="text-xs text-text-muted">{c.observacao}</p>}
      {c.comprador_nome && c.comprador_nome !== c.usado_por_nome && <p className="mt-1 text-sm">Vendido para: <strong>{c.comprador_nome}</strong></p>}
      {c.usado_por_nome && <p className="mt-1 text-sm">Cliente: <strong>{c.usado_por_nome}</strong> ({exibirWhatsapp(c.usado_por_whatsapp ?? '')})</p>}
      {c.status === 'aberto' && (
        <div className="mt-2 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={imprimindo}
            onClick={() => aoImprimir(c)}
            aria-label={`Imprimir código ${c.codigo}`}
            className="inline-flex min-h-12 items-center gap-2 rounded-pilula bg-vinho px-5 text-sm font-bold text-white disabled:opacity-60"
          >
            <Printer size={16} aria-hidden="true" />
            {imprimindo ? 'Imprimindo…' : 'Imprimir'}
          </button>
          <button
            type="button"
            onClick={() => aoCancelar(c)}
            aria-label={`Cancelar código ${c.codigo}`}
            className="inline-flex min-h-12 items-center gap-1 rounded-pilula px-3 text-sm font-bold text-danger underline-offset-2 hover:underline"
          >
            <X size={16} aria-hidden="true" />
            Cancelar
          </button>
        </div>
      )}
    </CartaoMarca>
  );
}

export default function Codigos({ aoMudar }: { aoMudar: () => void }) {
  const auth = useContext(AuthContext);
  const confirmar = useConfirm();
  const loja = nomeDaLoja(auth?.user ?? null) ?? 'La Truffa Doces';

  const [status, setStatus] = useState<'' | StatusCodigo>('');
  const [dia, setDia] = useState('');
  const { dados, erro, carregando, recarregar } = useCarga(() => listarCodigos({ status: status || undefined, dia: dia || undefined }), `${status}|${dia}`);
  const [qtd, setQtd] = useState(5);
  const [novos, setNovos] = useState<{ codigo: string; expira_em: string }[]>([]);
  const [erroAcao, setErroAcao] = useState('');
  const [avisoAcao, setAvisoAcao] = useState('');
  const [gerando, setGerando] = useState(false);
  const [imprimindoId, setImprimindoId] = useState<number | null>(null);
  const [codigoImpressao, setCodigoImpressao] = useState<CodigoFidelidade | null>(null);
  const [urlCartao, setUrlCartao] = useState(() =>
    typeof window !== 'undefined' ? `${window.location.origin}/fidelidade` : 'https://la-truffas.andersonfsantos.com/fidelidade'
  );

  useEffect(() => {
    let vivo = true;
    lerConfigPainel()
      .then((c) => {
        if (vivo && c.url_publica) setUrlCartao(c.url_publica);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);

  const gerar = async () => {
    setErroAcao('');
    setAvisoAcao('');
    setGerando(true);
    try {
      setNovos(await gerarCodigosAvulsos(qtd, 'Código avulso (sem venda)'));
      recarregar();
      aoMudar();
    } catch (e) {
      setErroAcao(mensagemDeErro(e, 'Não foi possível gerar.'));
    } finally {
      setGerando(false);
    }
  };

  const cancelar = async ({ id, codigo }: CodigoFidelidade) => {
    const ok = await confirmar({
      variant: 'danger',
      title: 'Cancelar este código?',
      message: `O código ${codigo} deixa de valer e não poderá ser usado pela cliente. Esta ação não pode ser desfeita.`,
      confirmText: 'Sim, cancelar',
      cancelText: 'Voltar',
    });
    if (!ok) return;
    setErroAcao('');
    setAvisoAcao('');
    try {
      await cancelarCodigo(id);
      recarregar();
    } catch (e) {
      setErroAcao(mensagemDeErro(e, 'Não foi possível cancelar.'));
    }
  };

  const imprimir = async (codigo: CodigoFidelidade) => {
    setErroAcao('');
    setAvisoAcao('');
    setImprimindoId(codigo.id);
    try {
      const { modo } = await imprimirCodigoEscPos({
        loja,
        codigo: codigo.codigo,
        expiraEm: codigo.expira_em,
        urlCartao,
      });
      if (modo === 'navegador') {
        flushSync(() => setCodigoImpressao(codigo));
        acionarImpressaoNavegadorCodigo();
      } else {
        setAvisoAcao(
          modo === 'bluetooth'
            ? `Código ${codigo.codigo} enviado para a impressora Bluetooth!`
            : `Código ${codigo.codigo} enviado para a impressora USB!`
        );
      }
    } catch (e) {
      setErroAcao(e instanceof Error && e.message ? e.message : 'Não foi possível imprimir este código.');
    } finally {
      setImprimindoId(null);
    }
  };

  return (
    <div className="space-y-4">
      <CartaoMarca como="div" compacto>
        <h3 className="font-marca text-lg text-titulo">Gerar códigos avulsos</h3>
        <p className="text-xs text-text-muted">Para vendas fora do sistema. Pela tela de venda o código já nasce com os sabores.</p>
        <div className="mt-3 flex gap-3">
          <label className="w-24 shrink-0"><span className="sr-only">Quantidade</span>
            <input type="number" min={1} max={50} value={qtd} onChange={(e) => setQtd(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} className={`${classeCampo} text-center`} />
          </label>
          <BotaoPilula seta={false} carregando={gerando} textoCarregando="Gerando..." onClick={gerar}>Gerar</BotaoPilula>
        </div>
        {novos.length > 0 && (
          <div className="mt-3 space-y-2" aria-live="polite">
            {novos.map((n) => <CaixasCodigo key={n.codigo} valor={n.codigo} />)}
          </div>
        )}
      </CartaoMarca>

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <Chip ativo={status === ''} onClick={() => setStatus('')}>Todos</Chip>
        {(Object.keys(ROTULO_STATUS) as StatusCodigo[]).map((s) => <Chip key={s} ativo={status === s} onClick={() => setStatus(s)}>{ROTULO_STATUS[s]}</Chip>)}
      </div>
      <div className="flex items-center gap-2">
        <label className="flex-1"><span className="sr-only">Filtrar por dia</span><input type="date" value={dia} onChange={(e) => setDia(e.target.value)} className={classeCampo} /></label>
        {dia && <button type="button" onClick={() => setDia('')} className="min-h-12 rounded-pilula px-4 text-sm font-bold text-titulo">Limpar dia</button>}
      </div>
      {avisoAcao && <p role="status" className="text-sm font-semibold text-titulo">{avisoAcao}</p>}
      {erroAcao && <p role="alert" className="text-sm font-semibold text-danger">{erroAcao}</p>}
      <Estado carregando={carregando} erro={erro} vazio={dados?.length === 0 && 'Nenhum código neste filtro.'}>
        <ul className="space-y-3">
          {dados?.map((c) => (
            <li key={c.id}>
              <Linha c={c} aoCancelar={cancelar} aoImprimir={imprimir} imprimindo={imprimindoId === c.id} />
            </li>
          ))}
        </ul>
      </Estado>
      {codigoImpressao && (
        <EtiquetaCodigoTermica
          loja={loja}
          codigo={codigoImpressao.codigo}
          expiraEm={codigoImpressao.expira_em}
          urlCartao={urlCartao}
        />
      )}
    </div>
  );
}
