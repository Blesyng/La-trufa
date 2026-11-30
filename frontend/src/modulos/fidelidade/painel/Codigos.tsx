import { useState } from 'react';
import { BotaoPilula, CartaoMarca, CaixasCodigo } from '../../../componentes/marca';
import { mensagemDeErro } from '../../../utils/apiError';
import { cancelarCodigo, gerarCodigosAvulsos, listarCodigos, type CodigoFidelidade, type StatusCodigo } from '../api';
import { dataHora, dinheiro, exibirWhatsapp, nomeCanal } from '../formatacao';
import { Chip, Estado, classeCampo } from './ui';
import { useCarga } from './useCarga';

const ROTULO_STATUS: Record<StatusCodigo, string> = { aberto: 'Em aberto', validado: 'Validado', expirado: 'Expirado', cancelado: 'Cancelado' };
const COR_STATUS: Record<StatusCodigo, string> = {
  aberto: 'bg-dourado text-tinta',
  validado: 'bg-vinho text-white',
  expirado: 'bg-coral-claro text-vinho-escuro',
  cancelado: 'bg-creme text-text-muted line-through',
};

function Linha({ c, aoCancelar }: { c: CodigoFidelidade; aoCancelar: (id: number) => void }) {
  return (
    <CartaoMarca como="div" compacto>
      <div className="flex items-center justify-between gap-3">
        <span className="text-2xl font-extrabold leading-none tracking-[0.2em] text-titulo" aria-label={`Código ${c.codigo.split('').join(' ')}`}>{c.codigo}</span>
        <span className={`rounded-pilula px-3 py-1 text-xs font-bold ${COR_STATUS[c.status]}`}>{ROTULO_STATUS[c.status]}</span>
      </div>
      <p className="mt-1 text-xs text-text-muted">
        Gerado {dataHora(c.gerado_em)} · {c.status === 'validado' ? `validado ${dataHora(c.usado_em)}` : `vale até ${dataHora(c.expira_em)}`}
      </p>
      {c.sabores && <p className="mt-1 text-sm font-semibold">{c.sabores}</p>}
      {(c.canal || c.total_centavos) && <p className="text-xs">{[nomeCanal(c.canal), c.total_centavos ? dinheiro(c.total_centavos) : ''].filter(Boolean).join(' · ')}</p>}
      {c.observacao && !c.sabores && <p className="text-xs text-text-muted">{c.observacao}</p>}
      {c.usado_por_nome && <p className="mt-1 text-sm">Cliente: <strong>{c.usado_por_nome}</strong> ({exibirWhatsapp(c.usado_por_whatsapp ?? '')})</p>}
      {c.status === 'aberto' && (
        <button type="button" onClick={() => aoCancelar(c.id)} className="mt-2 min-h-12 rounded-pilula border-2 border-coral-claro px-5 text-sm font-bold text-titulo">
          Cancelar código
        </button>
      )}
    </CartaoMarca>
  );
}

export default function Codigos({ aoMudar }: { aoMudar: () => void }) {
  const [status, setStatus] = useState<'' | StatusCodigo>('');
  const [dia, setDia] = useState('');
  const { dados, erro, carregando, recarregar } = useCarga(() => listarCodigos({ status: status || undefined, dia: dia || undefined }), `${status}|${dia}`);
  const [qtd, setQtd] = useState(5);
  const [novos, setNovos] = useState<{ codigo: string; expira_em: string }[]>([]);
  const [erroAcao, setErroAcao] = useState('');
  const [gerando, setGerando] = useState(false);

  const gerar = async () => {
    setErroAcao('');
    setGerando(true);
    try {
      setNovos(await gerarCodigosAvulsos(qtd, 'Lote avulso'));
      recarregar();
      aoMudar();
    } catch (e) {
      setErroAcao(mensagemDeErro(e, 'Não foi possível gerar.'));
    } finally {
      setGerando(false);
    }
  };

  const cancelar = async (id: number) => {
    setErroAcao('');
    try {
      await cancelarCodigo(id);
      recarregar();
    } catch (e) {
      setErroAcao(mensagemDeErro(e, 'Não foi possível cancelar.'));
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
      {erroAcao && <p role="alert" className="text-sm font-semibold text-danger">{erroAcao}</p>}
      <Estado carregando={carregando} erro={erro} vazio={dados?.length === 0 && 'Nenhum código neste filtro.'}>
        <ul className="space-y-3">{dados?.map((c) => <li key={c.id}><Linha c={c} aoCancelar={cancelar} /></li>)}</ul>
      </Estado>
    </div>
  );
}
