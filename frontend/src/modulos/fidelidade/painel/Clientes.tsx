import { useEffect, useState } from 'react';
import { Link2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CartaoMarca } from '../../../componentes/marca';
import { mensagemDeErro } from '../../../utils/apiError';
import { gerarLinkAcesso, lerConfigPainel, lerLead, listarLeads, type Lead, type LeadDetalhe } from '../api';
import { dataCurta, dataHora, dinheiro, exibirWhatsapp, mensagemWhatsappCliente, nomeCanal } from '../formatacao';
import AjusteSelos from './AjusteSelos';
import { BotaoWhats, Estado, classeCampo } from './ui';
import { useCarga } from './useCarga';

function Detalhe({ lead, aoMudar }: { lead: Lead; aoMudar: () => void }) {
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
    <div className="mt-3 space-y-4 border-t border-border-subtle pt-3">
      <Estado carregando={carregando} erro={erro} vazio={dados?.historico.length === 0 && 'Ainda sem compras validadas.'}>
        {dados?.sabores_etiquetas && dados.sabores_etiquetas.length > 0 && (
          <div className="mb-3">
            <h4 className="mb-2 text-sm font-bold text-titulo">O que já comprou (pelas etiquetas)</h4>
            <ul aria-label="Sabores comprados" className="flex flex-wrap gap-2">
              {dados.sabores_etiquetas.map((s) => (
                <li key={s.sabor} className="rounded-pilula bg-coral-claro px-3 py-1 text-sm font-bold text-vinho-escuro">{s.quantidade}× {s.sabor}</li>
              ))}
            </ul>
          </div>
        )}
        <ul className="space-y-2" aria-label="Histórico de compras">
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

interface ClientesProps {
  aoMudar: () => void;
  selosNecessarios?: number;
  descricaoPremio?: string;
}

const SELOS_PADRAO = 10;
const PREMIO_PADRAO = '1 Dindin Gourmet Grátis';

export default function Clientes({ aoMudar, selosNecessarios, descricaoPremio }: ClientesProps) {
  const { dados, erro, carregando, recarregar } = useCarga(listarLeads);
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState<number | null>(null);
  const [config, setConfig] = useState<{ selosNecessarios: number; descricaoPremio: string } | null>(null);

  useEffect(() => {
    if (selosNecessarios !== undefined && descricaoPremio !== undefined) return;
    let vivo = true;
    lerConfigPainel()
      .then((c) => {
        if (vivo) {
          setConfig({
            selosNecessarios: c.selos_necessarios,
            descricaoPremio: c.descricao_premio,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [selosNecessarios, descricaoPremio]);

  const metaSelos = selosNecessarios ?? config?.selosNecessarios ?? SELOS_PADRAO;
  const premioTexto = descricaoPremio ?? config?.descricaoPremio ?? PREMIO_PADRAO;

  const termo = busca.trim().toLowerCase();
  const lista = (dados ?? []).filter((l) => !termo || l.nome.toLowerCase().includes(termo) || l.whatsapp.includes(termo.replace(/\D/g, '') || '§'));

  return (
    <div className="space-y-3">
      <p className="text-sm text-text-muted">
        Aqui você vê e ajusta os selos de quem participa do cartão. O cadastro completo fica em{' '}
        <Link to="/clientes" className="font-bold text-titulo underline">Clientes</Link>.
      </p>
      <label className="block">
        <span className="sr-only">Buscar cliente</span>
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome ou WhatsApp" className={classeCampo} />
      </label>
      <Estado carregando={carregando} erro={erro} vazio={dados?.length === 0 ? 'Ninguém se cadastrou ainda. Imprima o QR Code na aba Imprimir.' : lista.length === 0 && 'Nenhum cliente encontrado.'}>
        <ul className="space-y-3">
          {lista.map((l) => (
            <li key={l.id}>
              <CartaoMarca como="div" compacto>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-base font-bold text-titulo">{l.nome}</p>
                    <p className="text-xs text-text-muted">{exibirWhatsapp(l.whatsapp)} · desde {dataCurta(l.created_at)}</p>
                  </div>
                  <span className="shrink-0 rounded-pilula bg-vinho px-3 py-1 text-sm font-extrabold text-dourado" aria-label={`${l.selos_atuais} selos`}>{l.selos_atuais} ★</span>
                </div>
                <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                  <div><dt className="text-text-muted">Última compra</dt><dd className="font-bold">{dataCurta(l.ultima_compra)}</dd></div>
                  <div><dt className="text-text-muted">Total gasto</dt><dd className="font-bold">{dinheiro(l.total_gasto_centavos)}</dd></div>
                  <div><dt className="text-text-muted">Sabor favorito</dt><dd className="font-bold">{l.sabor_favorito ?? '—'}</dd></div>
                </dl>
                <div className="mt-3 flex flex-wrap gap-2">
                  <BotaoWhats
                    whatsapp={l.whatsapp}
                    texto={mensagemWhatsappCliente({
                      nome: l.nome,
                      selosAtuais: l.selos_atuais,
                      selosNecessarios: metaSelos,
                      saborFavorito: l.sabor_favorito,
                      descricaoPremio: premioTexto,
                    })}
                  />
                  <button
                    type="button"
                    aria-expanded={aberto === l.id}
                    onClick={() => setAberto(aberto === l.id ? null : l.id)}
                    className="min-h-12 rounded-pilula border-2 border-coral-claro px-5 text-sm font-bold text-titulo"
                  >
                    {aberto === l.id ? 'Fechar' : 'Histórico e ajustes'}
                  </button>
                </div>
                {aberto === l.id && <Detalhe lead={l} aoMudar={() => { recarregar(); aoMudar(); }} />}
              </CartaoMarca>
            </li>
          ))}
        </ul>
      </Estado>
    </div>
  );
}
