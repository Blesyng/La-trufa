import type { ReactNode } from 'react';
import { MessageCircle } from 'lucide-react';
import { linkWhatsapp } from '../formatacao';

export function Estado({ carregando, erro, vazio, children }: { carregando: boolean; erro: string; vazio?: string | false; children: ReactNode }) {
  if (erro) return <p role="alert" className="rounded-card bg-surface p-4 text-sm font-semibold text-danger">{erro}</p>;
  if (carregando) return <p role="status" className="p-4 text-center text-sm text-text-muted">Carregando...</p>;
  if (vazio) return <p className="rounded-card bg-surface p-5 text-center text-sm text-text-muted">{vazio}</p>;
  return <>{children}</>;
}

export function Chip({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativo}
      className={`min-h-12 shrink-0 rounded-pilula border-2 px-4 text-sm font-bold ${ativo ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-titulo'}`}
    >
      {children}
    </button>
  );
}

export function BotaoWhats({ whatsapp, texto, rotulo = 'WhatsApp' }: { whatsapp: string; texto?: string; rotulo?: string }) {
  const href = linkWhatsapp(whatsapp, texto);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-12 items-center justify-center gap-2 rounded-pilula bg-vinho px-5 text-sm font-bold text-white shadow-marca"
    >
      <MessageCircle aria-hidden="true" size={18} />
      {rotulo}
    </a>
  );
}

export const classeCampo = 'min-h-12 w-full rounded-pilula border-2 border-coral-claro bg-surface px-4 text-base text-text-main outline-none focus:border-vinho';
