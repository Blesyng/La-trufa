import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, History, Mic, Plus, Send, Sparkles, Square, X } from 'lucide-react';
import { gravacaoSuportada, LIMITE_GRAVACAO_S, useGravadorVoz } from '../ia/useGravadorVoz';
import { CartaoAcao } from './CartaoAcao';
import { useTrufinha } from './contexto';
import { Historico } from './Historico';

const tempo = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Painel de conversa: bottom sheet no celular, painel lateral no desktop. */
export const PainelTrufinha: React.FC = () => {
  const t = useTrufinha();
  const [texto, setTexto] = useState('');
  const [verHistorico, setVerHistorico] = useState(false);
  const [erroVoz, setErroVoz] = useState<string | null>(null);
  const fim = useRef<HTMLDivElement>(null);
  const { enviarAudio } = t;

  const gravador = useGravadorVoz(
    (audio, mime) => void enviarAudio(audio, mime).then((falado) => falado && setTexto(falado)),
    (m) => setErroVoz(m),
  );
  const gravando = gravador.estado === 'gravando';
  const bloqueado = t.bloqueio !== null;
  const mostrarFalar = t.status?.voz === true && gravacaoSuportada() && !bloqueado;

  useEffect(() => {
    fim.current?.scrollIntoView?.({ block: 'end' });
  }, [t.mensagens, t.pensando, t.acoes, verHistorico, t.aberto]);

  useEffect(() => {
    if (!t.aberto) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') t.fechar();
    };
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, [t]);

  if (!t.aberto) return null;

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    if (bloqueado || t.pensando || !texto.trim()) return;
    const v = texto;
    setTexto('');
    // Se não houve resposta, o texto volta para o campo (a menos que já se tenha começado outro).
    void t.enviarTexto(v).then((ok) => !ok && setTexto((atual) => atual || v));
  };

  const botaoCab = 'flex min-h-12 min-w-12 items-center justify-center rounded-pilula text-creme hover:bg-vinho-escuro';

  return (
    <>
      <div className="fixed inset-0 z-[340] bg-black/50 lg:hidden" onClick={t.fechar} aria-hidden="true" />
      <div
        role="dialog"
        aria-label="Trufinha"
        className="fixed inset-x-0 bottom-0 z-[350] flex h-[88dvh] flex-col overflow-hidden rounded-t-[1.75rem] border-t-4 border-dourado bg-background text-text-main shadow-2xl lg:inset-y-0 lg:left-auto lg:right-0 lg:h-auto lg:w-[26rem] lg:rounded-none lg:border-l-4 lg:border-t-0"
      >
        <header className="flex items-center gap-1 bg-vinho px-3 py-2">
          {verHistorico ? (
            <button type="button" aria-label="Voltar para a conversa" onClick={() => setVerHistorico(false)} className={botaoCab}>
              <ArrowLeft size={20} aria-hidden="true" />
            </button>
          ) : (
            <Sparkles size={20} aria-hidden="true" className="ml-1 text-dourado" />
          )}
          <h2 className="flex-1 pl-1 font-marca text-2xl text-creme">{verHistorico ? 'Histórico' : 'Trufinha'}</h2>
          {!verHistorico && (
            <button type="button" aria-label="Histórico" onClick={() => setVerHistorico(true)} className={botaoCab}>
              <History size={20} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            aria-label="Nova conversa"
            onClick={() => {
              t.novaConversa();
              setVerHistorico(false);
            }}
            className={botaoCab}
          >
            <Plus size={20} aria-hidden="true" />
          </button>
          <button type="button" aria-label="Fechar" onClick={t.fechar} className={botaoCab}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        {verHistorico ? (
          <div className="flex-1 overflow-y-auto">
            <Historico aoEscolher={() => setVerHistorico(false)} />
          </div>
        ) : (
          <>
            <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
              {bloqueado && (
                <p role="alert" className="rounded-card border-2 border-dourado bg-surface px-3 py-2 text-sm font-bold text-text-main">
                  {t.bloqueio}
                </p>
              )}
              {t.mensagens.length === 0 && !bloqueado && (
                <p className="rounded-card bg-surface px-3 py-3 text-sm text-text-muted">
                  Oi! Eu sou a Trufinha. Peça o que precisar, por exemplo: &quot;sobe 10% todos os dindins&quot; ou &quot;cadastra esta lista de insumos&quot;. Antes de mudar qualquer coisa, eu mostro a lista e pergunto se você confirma. Dá para desfazer depois.
                </p>
              )}
              {t.mensagens.map((m) => (
                <div key={m.id} className={`flex flex-col gap-2 ${m.papel === 'usuario' ? 'items-end' : 'items-start'}`}>
                  <p
                    className={`max-w-[85%] whitespace-pre-wrap rounded-card px-3 py-2 text-sm ${
                      m.papel === 'usuario' ? 'bg-vinho text-creme' : 'border border-coral-claro bg-surface text-text-main'
                    }`}
                  >
                    {m.texto}
                  </p>
                  {m.acao_ids.map((id) => (t.acoes[id] ? <div key={id} className="w-full"><CartaoAcao acao={t.acoes[id]} /></div> : null))}
                </div>
              ))}
              {t.pensando && (
                <p role="status" className="text-sm italic text-text-muted">
                  Trufinha está pensando…
                </p>
              )}
              {(t.erro && !bloqueado) && (
                <p role="alert" className="rounded-card border border-danger bg-background px-3 py-2 text-xs font-bold text-danger">{t.erro}</p>
              )}
              {erroVoz && <p role="alert" className="rounded-card border border-danger bg-background px-3 py-2 text-xs font-bold text-danger">{erroVoz}</p>}
              <div ref={fim} />
            </div>

            <div className="border-t-2 border-coral-claro bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              {gravando ? (
                <div role="status" className="flex items-center gap-2">
                  <span className="flex-1 text-sm font-bold text-titulo">{`Gravando… ${tempo(gravador.segundos)} / ${tempo(LIMITE_GRAVACAO_S)}`}</span>
                  <button type="button" onClick={gravador.cancelar} className="min-h-12 rounded-pilula border-2 border-coral-claro px-4 text-sm font-bold text-text-main">
                    Cancelar
                  </button>
                  <button type="button" onClick={gravador.parar} className="inline-flex min-h-12 items-center gap-2 rounded-pilula bg-vinho px-4 text-sm font-extrabold text-creme">
                    <Square size={16} aria-hidden="true" />
                    Enviar áudio
                  </button>
                </div>
              ) : (
                <form onSubmit={enviar} className="flex items-end gap-2">
                  <label htmlFor="trufinha-texto" className="sr-only">Mensagem para a Trufinha</label>
                  <textarea
                    id="trufinha-texto"
                    rows={1}
                    maxLength={8000}
                    value={texto}
                    disabled={bloqueado}
                    onChange={(e) => setTexto(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                    placeholder="Escreva aqui…"
                    className="min-h-12 flex-1 resize-none rounded-card border-2 border-coral-claro bg-background px-3 py-3 text-sm text-text-main placeholder:text-text-muted focus:border-vinho focus:outline-none disabled:opacity-50"
                  />
                  {mostrarFalar && (
                    <button
                      type="button"
                      aria-label="Falar"
                      disabled={t.pensando}
                      onClick={() => {
                        setErroVoz(null);
                        void gravador.iniciar();
                      }}
                      className="flex min-h-12 min-w-12 items-center justify-center rounded-pilula border-2 border-vinho bg-background text-titulo disabled:opacity-50"
                    >
                      <Mic size={20} aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="submit"
                    aria-label="Enviar"
                    disabled={bloqueado || t.pensando || !texto.trim()}
                    className="flex min-h-12 min-w-12 items-center justify-center rounded-pilula bg-vinho text-creme disabled:opacity-50"
                  >
                    <Send size={20} aria-hidden="true" />
                  </button>
                </form>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
};
