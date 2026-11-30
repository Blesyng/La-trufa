import { useEffect, useState } from 'react';
import { TituloMarca } from '../../../componentes/marca';
import { QRCodeSVG } from 'qrcode.react';
import { Printer, Plus, Gift, MessageCircle } from 'lucide-react';
import apiClient from '../../../services/apiClient';

interface CodigoGerado {
  id: number;
  codigo: string;
  gerado_em: string;
  expira_em: string;
  usado_em: string | null;
  observacao: string | null;
  usado_por_nome?: string | null;
}

interface Lead {
  id: number;
  nome: string;
  whatsapp: string;
  selos_atuais: number;
  total_selos_historico: number;
  total_resgates: number;
  ultima_pontuacao_em: string | null;
}

interface ConfigFidelidade {
  nome_promocao: string;
  selos_necessarios: number;
  descricao_premio: string;
  validade_codigo_dias: number;
}

export default function FidelidadePainel() {
  const [config, setConfig] = useState<ConfigFidelidade | null>(null);
  const [codigos, setCodigos] = useState<CodigoGerado[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [quantidade, setQuantidade] = useState(1);
  const [observacao, setObservacao] = useState('');
  const [gerando, setGerando] = useState(false);

  const urlFidelidade = typeof window !== 'undefined' ? `${window.location.origin}/fidelidade` : '/fidelidade';

  async function carregar() {
    const [cfg, cods, lds] = await Promise.all([
      apiClient.get('/fidelidade/config'),
      apiClient.get('/fidelidade/codigos'),
      apiClient.get('/fidelidade/leads'),
    ]);
    setConfig(cfg.data.config);
    setCodigos(cods.data.codigos);
    setLeads(lds.data.leads);
  }

  useEffect(() => {
    // Carga inicial; a tela inteira é reescrita na onda 2 da v1.2.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    carregar().catch(() => {});
  }, []);

  async function aoGerarCodigos(e: React.FormEvent) {
    e.preventDefault();
    setGerando(true);
    try {
      await apiClient.post('/fidelidade/codigos', { quantidade, observacao: observacao || null });
      setObservacao('');
      await carregar();
    } finally {
      setGerando(false);
    }
  }

  async function aoResgatar(clienteId: number) {
    await apiClient.post(`/fidelidade/leads/${clienteId}/resgatar`);
    await carregar();
  }

  return (
    <div className="space-y-6">
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #area-impressao-etiquetas, #area-impressao-etiquetas * { visibility: visible; }
          #area-impressao-etiquetas { position: absolute; left: 0; top: 0; width: 100%; }
        }
      `}</style>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <TituloMarca tamanho="md">Fidelidade &amp; Etiquetas</TituloMarca>
          <p className="text-sm opacity-75">
            {config ? `${config.nome_promocao} · ${config.selos_necessarios} selos = ${config.descricao_premio}` : 'Carregando...'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-lg bg-vinho text-white px-4 py-2 text-sm font-semibold hover:bg-vinho-escuro cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          Imprimir Folha A4 (12 Etiquetas)
        </button>
      </div>

      {/* Gerador de códigos de 4 dígitos */}
      <form onSubmit={aoGerarCodigos} className="rounded-xl border p-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs font-medium mb-1">Qtd. Códigos</label>
          <input
            type="number"
            min={1}
            max={50}
            value={quantidade}
            onChange={(e) => setQuantidade(Number(e.target.value))}
            className="w-24 rounded-lg border px-3 py-2 text-sm"
          />
        </div>
        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs font-medium mb-1">Observação (opcional)</label>
          <input
            type="text"
            value={observacao}
            onChange={(e) => setObservacao(e.target.value)}
            placeholder="Ex.: Lote Dindim Maracujá"
            className="w-full rounded-lg border px-3 py-2 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={gerando}
          className="inline-flex items-center gap-2 rounded-lg bg-vinho text-white px-4 py-2 text-sm font-semibold hover:bg-vinho-escuro disabled:opacity-60 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {gerando ? 'Gerando...' : 'Gerar Código(s)'}
        </button>
      </form>

      {/* Códigos recentes */}
      <section className="rounded-xl border p-4 space-y-3">
        <h2 className="font-semibold text-sm">Códigos Recentes (4 dígitos)</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
          {codigos.slice(0, 12).map((c) => (
            <div
              key={c.id}
              className={`rounded-lg border p-2.5 text-center ${
                c.usado_em ? 'opacity-50 bg-black/5' : 'border-vinho/40 bg-creme/40'
              }`}
            >
              <div className="font-mono text-lg font-bold tracking-widest text-vinho">{c.codigo}</div>
              <div className="text-[11px] opacity-75">{c.usado_em ? `Usado (${c.usado_por_nome || ''})` : 'Disponível'}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Leads capturados */}
      <section className="rounded-xl border p-4 space-y-3">
        <h2 className="font-semibold text-sm">Leads Capturados ({leads.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b opacity-70 text-xs">
                <th className="py-2 pr-3">Nome</th>
                <th className="py-2 pr-3">WhatsApp</th>
                <th className="py-2 pr-3">Selos</th>
                <th className="py-2 pr-3">Resgates</th>
                <th className="py-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((l) => {
                const podeResgatar = config ? l.selos_atuais >= config.selos_necessarios : false;
                return (
                  <tr key={l.id} className="border-b last:border-0">
                    <td className="py-2 pr-3 font-medium">{l.nome}</td>
                    <td className="py-2 pr-3">{l.whatsapp}</td>
                    <td className="py-2 pr-3 font-semibold">{l.selos_atuais} / {config?.selos_necessarios ?? 10}</td>
                    <td className="py-2 pr-3">{l.total_resgates}</td>
                    <td className="py-2 text-right space-x-2">
                      <a
                        href={`https://wa.me/${l.whatsapp}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:bg-black/5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                      </a>
                      {podeResgatar && (
                        <button
                          type="button"
                          onClick={() => aoResgatar(l.id)}
                          className="inline-flex items-center gap-1 rounded bg-dourado text-tinta px-2.5 py-1 text-xs font-semibold cursor-pointer"
                        >
                          <Gift className="w-3.5 h-3.5" /> Resgatar Prêmio
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Área de impressão A4 com identidade visual La Truffa Doces */}
      <section id="area-impressao-etiquetas" className="rounded-xl border p-4 bg-white text-tinta">
        <h2 className="text-xs font-semibold uppercase tracking-wider mb-3 print:hidden">
          Prévia da Folha de Etiquetas (QR Code Fixo: {urlFidelidade})
        </h2>
        <div className="grid grid-cols-3 gap-3">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div
              key={idx}
              className="border-2 border-vinho rounded-xl p-3 bg-creme flex flex-col items-center text-center"
            >
              <div className="font-serif font-bold text-sm text-vinho">La Truffa Doces</div>
              <div className="text-[10px] text-chocolate mb-2">Escaneie, digite o código e junte selos!</div>
              <div className="bg-white p-1.5 rounded-lg border border-coral-claro">
                <QRCodeSVG value={urlFidelidade} size={84} fgColor="var(--color-vinho)" bgColor="white" />
              </div>
              <div className="mt-2 flex gap-1.5">
                {[0, 1, 2, 3].map((box) => (
                  <span
                    key={box}
                    className="w-5 h-6 border border-vinho bg-white rounded text-xs inline-block"
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
