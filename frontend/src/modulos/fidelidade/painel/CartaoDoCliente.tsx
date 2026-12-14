import { useState } from 'react';
import { Link2 } from 'lucide-react';
import { mensagemDeErro } from '../../../utils/apiError';
import { gerarLinkAcesso, lerLead, type Lead, type LeadDetalhe } from '../api';
import { dataCurta, dataHora, dinheiro, nomeCanal } from '../formatacao';
import AjusteSelos from './AjusteSelos';
import { BotaoWhats, Estado } from './ui';
import { useCarga } from './useCarga';

/** Cartão fidelidade dentro da ficha do cliente: histórico de selos, ajuste e link de acesso. */
export default function CartaoDoCliente({ lead, aoMudar }: { lead: Pick<Lead, 'id' | 'nome' | 'whatsapp'>; aoMudar: () => void }) {
  const { dados, erro, carregando, recarregar } = useCarga<LeadDetalhe>(() => lerLead(lead.id), lead.id);
  const [link, setLink] = useState('');
  const [erroLink, setErroLink] = useState('');

  const criarLink = async () => {
    setErroLink('');
    try {
      setLink(await gerarLinkAcesso(lead.id));
    } catch (e) {
      setErroLink(mensagemDeErro(e, 'Não foi possível gerar o link.'));
    }
  };

  return (
    <div className="space-y-4">
      <Estado carregando={carregando} erro={erro} vazio={dados?.historico.length === 0 && 'Ainda sem selos registrados.'}>
        <ul className="max-h-80 space-y-2 overflow-y-auto" aria-label="Histórico de selos">
          {dados?.historico.map((h) => (
            <li key={h.id} className="rounded-2xl bg-creme-claro p-3 text-sm text-tinta">
              <div className="flex justify-between gap-2 font-bold">
                <span>{dataHora(h.data)}</span>
                <span>{h.tipo === 'ganho' ? '+1 selo' : h.tipo === 'resgate' ? 'Prêmio resgatado' : `${h.quantidade > 0 ? '+' : ''}${h.quantidade} (ajuste)`}</span>
              </div>
              {h.sabores && <p>{h.sabores}</p>}
              {h.codigo_lote && <p className="text-xs">Lote {h.codigo_lote}{h.lote_fabricado_em && ` · feito em ${h.lote_fabricado_em.split('-').reverse().join('/')}`}</p>}
              {(h.canal || h.total_centavos) && <p className="text-xs">{[nomeCanal(h.canal), h.total_centavos ? dinheiro(h.total_centavos) : ''].filter(Boolean).join(' · ')}</p>}
              {h.codigo_lote && h.vendido_em && <p className="text-xs">Vendido em {dataCurta(h.vendido_em)}</p>}
              {h.motivo && <p className="text-xs">Motivo: {h.motivo}</p>}
            </li>
          ))}
        </ul>
      </Estado>
      <div>
        <h4 className="mb-2 text-sm font-bold text-titulo">Ajustar selos</h4>
        <AjusteSelos leads={[]} clienteId={lead.id} aoAjustar={() => { recarregar(); aoMudar(); }} />
      </div>
      <div className="space-y-2">
        <button type="button" onClick={criarLink} className="inline-flex min-h-12 items-center gap-2 rounded-pilula border-2 border-coral-claro px-4 text-sm font-bold text-titulo">
          <Link2 aria-hidden="true" size={18} /> Link de acesso (troca de aparelho)
        </button>
        {link && (
          <div className="space-y-2 rounded-2xl bg-creme-claro p-3 text-xs text-tinta">
            <p className="break-all select-all">{link}</p>
            <BotaoWhats whatsapp={lead.whatsapp} texto={`Oi, ${lead.nome.split(' ')[0]}! Aqui está o link do seu Cartão Fidelidade La Truffa: ${link}`} rotulo="Enviar pelo WhatsApp" />
          </div>
        )}
        {erroLink && <p role="alert" className="text-sm font-semibold text-danger">{erroLink}</p>}
      </div>
    </div>
  );
}
