import React, { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { mensagemDeErro } from './erro';
import * as api from './api';
import { CartaoAcao } from './CartaoAcao';
import { useTrufinha } from './contexto';

const dataCurta = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

type Aba = 'conversas' | 'alteracoes';

/** Histórico de conversas e lista do que a Trufinha alterou (com Desfazer). */
export const Historico: React.FC<{ aoEscolher: () => void }> = ({ aoEscolher }) => {
  const { abrirConversa, conversaId, novaConversa, acoes } = useTrufinha();
  const [aba, setAba] = useState<Aba>('conversas');
  const [conversas, setConversas] = useState<api.ResumoConversa[] | null>(null);
  const [alteradas, setAlteradas] = useState<api.Acao[] | null>(null);
  const [temMais, setTemMais] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const carregarConversas = useCallback(() => {
    api.listarConversas().then(setConversas).catch((e) => setErro(mensagemDeErro(e, 'Não consegui carregar o histórico.')));
  }, []);
  const carregarAlteradas = useCallback(() => {
    api.listarAlteracoes()
      .then((l) => {
        setAlteradas(l);
        setTemMais(l.length >= api.ACOES_POR_PAGINA);
      })
      .catch((e) => setErro(mensagemDeErro(e, 'Não consegui carregar as alterações.')));
  }, []);
  const carregarMais = () => {
    const ultima = alteradas?.at(-1);
    if (!ultima) return;
    api.listarAlteracoes(ultima.id)
      .then((l) => {
        setAlteradas((atual) => [...(atual ?? []), ...l]);
        setTemMais(l.length >= api.ACOES_POR_PAGINA);
      })
      .catch((e) => setErro(mensagemDeErro(e, 'Não consegui carregar as alterações.')));
  };

  useEffect(() => {
    if (aba === 'conversas') carregarConversas();
    else carregarAlteradas();
  }, [aba, carregarConversas, carregarAlteradas]);

  const apagar = async (id: number) => {
    try {
      await api.apagarConversa(id);
      setConversas((l) => (l ?? []).filter((c) => c.id !== id));
      if (id === conversaId) novaConversa();
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não consegui apagar a conversa.'));
    }
  };

  const abaClasse = (ativa: boolean) =>
    `min-h-12 flex-1 rounded-pilula px-3 text-sm font-extrabold ${ativa ? 'bg-vinho text-creme' : 'border-2 border-coral-claro text-text-main'}`;

  return (
    <div className="space-y-3 p-4">
      <div role="tablist" aria-label="Histórico" className="flex gap-2">
        <button type="button" role="tab" aria-selected={aba === 'conversas'} onClick={() => { setErro(null); setAba('conversas'); }} className={abaClasse(aba === 'conversas')}>
          Conversas
        </button>
        <button type="button" role="tab" aria-selected={aba === 'alteracoes'} onClick={() => { setErro(null); setAba('alteracoes'); }} className={abaClasse(aba === 'alteracoes')}>
          O que a Trufinha alterou
        </button>
      </div>

      {erro && <p role="alert" className="rounded-card border border-danger bg-background px-3 py-2 text-xs font-bold text-danger">{erro}</p>}

      {aba === 'conversas' && (
        <>
          <p className="text-xs text-text-muted">O histórico é apagado depois de 30 dias.</p>
          {conversas === null && !erro && <p className="text-sm text-text-muted">Carregando…</p>}
          {conversas?.length === 0 && <p className="text-sm text-text-muted">Nenhuma conversa ainda.</p>}
          <ul className="space-y-2">
            {conversas?.map((c) => (
              <li key={c.id} className="flex items-center gap-2 rounded-card border-2 border-coral-claro bg-surface pl-3">
                <button
                  type="button"
                  onClick={() => {
                    void abrirConversa(c.id);
                    aoEscolher();
                  }}
                  className="min-h-12 min-w-0 flex-1 text-left"
                >
                  <span className="block truncate text-sm font-bold text-text-main">{c.titulo || 'Conversa'}</span>
                  <span className="block text-xs text-text-muted">{dataCurta(c.atualizada_em)}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Apagar conversa ${c.titulo || c.id}`}
                  onClick={() => void apagar(c.id)}
                  className="flex min-h-12 min-w-12 items-center justify-center text-danger"
                >
                  <Trash2 size={18} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {aba === 'alteracoes' && (
        <>
          <p className="text-xs text-text-muted">Cada alteração fica guardada por 30 dias, com o valor de antes. Dá para voltar tudo ou só um item.</p>
          {alteradas === null && !erro && <p className="text-sm text-text-muted">Carregando…</p>}
          {alteradas?.length === 0 && <p className="text-sm text-text-muted">A Trufinha ainda não alterou nada.</p>}
          <div className="space-y-3">
            {alteradas?.map((a) => (
              <div key={a.id}>
                <p className="mb-1 px-1 text-xs font-bold text-text-muted">
                  {[dataCurta(a.executada_em ?? a.criada_em), a.usuario].filter(Boolean).join(' · ')}
                </p>
                <CartaoAcao acao={acoes[a.id] ?? a} compacto />
              </div>
            ))}
          </div>
          {temMais && (
            <button type="button" onClick={carregarMais} className="min-h-12 w-full rounded-pilula border-2 border-coral-claro bg-background px-4 text-sm font-bold text-text-main">
              Ver mais antigas
            </button>
          )}
        </>
      )}
    </div>
  );
};
