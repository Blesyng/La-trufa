import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

/** Depois do X, o aviso some por 14 dias. */
export const DIAS_SILENCIO_INSTALAR = 14;
const MS_DIA = 24 * 60 * 60 * 1000;
export const CHAVE_INSTALAR = 'latruffa_instalar_adiado_em';

interface EventoInstalacao extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const ehIphone = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const jaInstalado = () =>
  window.matchMedia?.('(display-mode: standalone)').matches === true ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

function adiadoRecentemente(agora = Date.now()): boolean {
  try {
    const t = Number(localStorage.getItem(CHAVE_INSTALAR));
    return Number.isFinite(t) && t > 0 && agora - t < DIAS_SILENCIO_INSTALAR * MS_DIA;
  } catch {
    return false;
  }
}

/**
 * Faixa discreta no rodapé: "Adicione o cartão à tela inicial".
 * Android/Chrome usa o beforeinstallprompt; iPhone/Safari mostra a instrução de Compartilhar.
 * Não aparece se o app já está instalado, nem por 14 dias depois do X.
 */
export default function AvisoInstalar() {
  const [evento, setEvento] = useState<EventoInstalacao | null>(null);
  const [oculto, setOculto] = useState(() => jaInstalado() || adiadoRecentemente());
  const iphone = ehIphone();

  useEffect(() => {
    const antes = (e: Event) => {
      e.preventDefault();
      setEvento(e as EventoInstalacao);
    };
    const depois = () => setOculto(true);
    window.addEventListener('beforeinstallprompt', antes);
    window.addEventListener('appinstalled', depois);
    return () => {
      window.removeEventListener('beforeinstallprompt', antes);
      window.removeEventListener('appinstalled', depois);
    };
  }, []);

  if (oculto || (!evento && !iphone)) return null;

  const fechar = () => {
    try {
      localStorage.setItem(CHAVE_INSTALAR, String(Date.now()));
    } catch {
      /* sem armazenamento: some só nesta visita */
    }
    setOculto(true);
  };

  const instalar = async () => {
    if (!evento) return;
    await evento.prompt();
    const { outcome } = await evento.userChoice;
    setEvento(null);
    if (outcome === 'accepted') setOculto(true);
  };

  return (
    <aside
      role="region"
      aria-label="Adicionar à tela inicial"
      className="fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-md items-center gap-2 rounded-card border border-border-subtle bg-surface py-1 pl-3 pr-1 text-text-main shadow-marca"
    >
      {evento ? <Download aria-hidden="true" size={20} className="shrink-0 text-titulo" /> : <Share aria-hidden="true" size={20} className="shrink-0 text-titulo" />}
      <p className="min-w-0 flex-1 text-xs font-semibold leading-snug">
        {evento ? (
          'Adicione o cartão à tela inicial'
        ) : (
          <>Adicione o cartão à tela inicial: toque em <strong>Compartilhar</strong> e depois em <strong>Adicionar à Tela de Início</strong>.</>
        )}
      </p>
      {evento && (
        <button
          type="button"
          onClick={() => void instalar()}
          className="min-h-12 shrink-0 rounded-pilula bg-vinho px-4 text-sm font-bold text-white transition hover:bg-vinho-escuro"
        >
          Adicionar
        </button>
      )}
      <button
        type="button"
        aria-label="Fechar aviso"
        onClick={fechar}
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-text-muted transition hover:text-titulo"
      >
        <X aria-hidden="true" size={20} />
      </button>
    </aside>
  );
}
