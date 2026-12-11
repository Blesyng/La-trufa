import { Camera, MessageCircle, Star } from 'lucide-react';
import type { ContatoLoja } from '../api';
import { linkInstagram, linkWhatsapp, whatsappValido } from '../formatacao';

const BASE =
  'inline-flex min-h-12 w-full items-center justify-center gap-2.5 rounded-pilula px-5 text-base font-bold transition';

/** Só aceita https (o backend já valida; defesa extra contra link malformado). */
function linkGoogleSeguro(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/**
 * Botões grandes de contato da loja: WhatsApp, Instagram e avaliação no Google.
 * Cada um só aparece se o dado existe; sem nenhum, não renderiza nada.
 */
export default function BotoesContato({ contato, nomeLoja, className = '' }: { contato: ContatoLoja; nomeLoja: string; className?: string }) {
  const whatsapp = whatsappValido(contato.whatsapp_loja) ? contato.whatsapp_loja : null;
  const hrefWhats = whatsapp ? linkWhatsapp(whatsapp, `Oi, ${nomeLoja}! Vim pelo Cartão Fidelidade`) : null;
  const hrefInsta = linkInstagram(contato.instagram_loja);
  const hrefGoogle = linkGoogleSeguro(contato.avaliacao_google_url);
  if (!hrefWhats && !hrefInsta && !hrefGoogle) return null;

  return (
    <nav aria-label="Contato com a loja" className={`flex w-full flex-col gap-3 ${className}`}>
      {hrefWhats && (
        <a href={hrefWhats} target="_blank" rel="noopener noreferrer" className={`${BASE} bg-vinho text-white shadow-marca hover:bg-vinho-escuro`}>
          <MessageCircle aria-hidden="true" size={22} />
          Falar no WhatsApp
        </a>
      )}
      {hrefInsta && (
        <a href={hrefInsta} target="_blank" rel="noopener noreferrer" className={`${BASE} border-2 border-vinho bg-surface text-titulo hover:bg-coral-claro/30`}>
          <Camera aria-hidden="true" size={22} />
          Instagram
        </a>
      )}
      {hrefGoogle && (
        <a href={hrefGoogle} target="_blank" rel="noopener noreferrer" className={`${BASE} bg-dourado text-tinta shadow-marca hover:brightness-95`}>
          <Star aria-hidden="true" size={22} />
          Avaliar no Google
        </a>
      )}
    </nav>
  );
}
