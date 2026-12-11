import type { ReactNode } from 'react';
import { Camera, MessageCircle, Star } from 'lucide-react';
import type { ContatoLoja } from '../api';
import { linkInstagram, linkWhatsapp, whatsappValido } from '../formatacao';

/** Só aceita https (o backend já valida; defesa extra contra link malformado). */
function linkGoogleSeguro(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

interface ItemContato {
  href: string;
  rotulo: string;
  legenda: string;
  icone: ReactNode;
  estilo: string;
}

/**
 * Linha de ícones redondos de contato da loja: WhatsApp, Instagram e avaliação no Google.
 * Cada um só aparece se o dado existe; sem nenhum, não renderiza nada. Alvo de toque 48 px.
 */
export default function BotoesContato({ contato, nomeLoja, className = '' }: { contato: ContatoLoja; nomeLoja: string; className?: string }) {
  const whatsapp = whatsappValido(contato.whatsapp_loja) ? contato.whatsapp_loja : null;
  const hrefWhats = whatsapp ? linkWhatsapp(whatsapp, `Oi, ${nomeLoja}! Vim pelo Cartão Fidelidade`) : null;
  const hrefInsta = linkInstagram(contato.instagram_loja);
  const hrefGoogle = linkGoogleSeguro(contato.avaliacao_google_url);

  const itens: ItemContato[] = [];
  if (hrefWhats) itens.push({ href: hrefWhats, rotulo: 'Falar no WhatsApp', legenda: 'WhatsApp', icone: <MessageCircle aria-hidden="true" size={24} />, estilo: 'bg-vinho text-white hover:bg-vinho-escuro' });
  if (hrefInsta) itens.push({ href: hrefInsta, rotulo: 'Instagram', legenda: 'Instagram', icone: <Camera aria-hidden="true" size={24} />, estilo: 'border-2 border-vinho bg-surface text-titulo hover:bg-coral-claro/30' });
  if (hrefGoogle) itens.push({ href: hrefGoogle, rotulo: 'Avaliar no Google', legenda: 'Avaliar', icone: <Star aria-hidden="true" size={24} />, estilo: 'bg-dourado text-tinta hover:brightness-95' });
  if (itens.length === 0) return null;

  return (
    <nav aria-label="Contato com a loja" className={`flex w-full items-start justify-center gap-6 ${className}`}>
      {itens.map((item) => (
        <a
          key={item.rotulo}
          href={item.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={item.rotulo}
          className="flex min-w-16 flex-col items-center gap-1 text-titulo"
        >
          <span className={`flex h-12 w-12 items-center justify-center rounded-full shadow-marca transition ${item.estilo}`}>{item.icone}</span>
          <span aria-hidden="true" className="text-[11px] font-bold leading-none">{item.legenda}</span>
        </a>
      ))}
    </nav>
  );
}
