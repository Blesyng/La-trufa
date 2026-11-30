import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

type Variante = 'principal' | 'secundaria' | 'dourada';

interface ComunsBotao {
  variante?: Variante;
  /** Mostra o "›" à direita (padrão: sim). */
  seta?: boolean;
  /** Ícone opcional à esquerda do texto. */
  icone?: ReactNode;
  /** Ocupa a largura toda (padrão: sim, como nos mockups). */
  larguraTotal?: boolean;
  carregando?: boolean;
  textoCarregando?: string;
  className?: string;
  children: ReactNode;
}

type PropsBotao = ComunsBotao & Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof ComunsBotao> & { to?: undefined };
type PropsLink = ComunsBotao & { to: string; onClick?: () => void; 'aria-label'?: string };

const ESTILOS: Record<Variante, string> = {
  principal: 'bg-vinho text-white shadow-marca hover:bg-vinho-escuro',
  secundaria: 'bg-coral-claro text-vinho-escuro border border-coral hover:bg-coral/60',
  dourada: 'bg-dourado text-tinta shadow-marca hover:brightness-95',
};

/**
 * Botão em pílula (vinho, texto branco, "›" à direita). Com `to` vira link de rota.
 * Altura mínima de 48 px.
 */
export default function BotaoPilula(props: PropsBotao | PropsLink) {
  const { variante = 'principal', seta = true, icone, larguraTotal = true, carregando = false, textoCarregando, className = '', children, to, ...resto } = props;
  const classe = `inline-flex min-h-12 items-center justify-center gap-2 rounded-pilula px-6 text-base font-bold transition ${
    larguraTotal ? 'w-full' : ''
  } ${ESTILOS[variante]} disabled:cursor-not-allowed disabled:opacity-60 ${className}`;
  const conteudo = (
    <>
      {icone}
      <span>{carregando && textoCarregando ? textoCarregando : children}</span>
      {seta && <ChevronRight aria-hidden="true" size={22} strokeWidth={2.5} />}
    </>
  );

  if (to !== undefined) {
    return (
      <Link to={to} className={classe} {...(resto as Omit<PropsLink, keyof ComunsBotao | 'to'>)}>
        {conteudo}
      </Link>
    );
  }

  const { disabled, type = 'button', ...botao } = resto as ButtonHTMLAttributes<HTMLButtonElement>;
  return (
    <button type={type} {...botao} disabled={disabled || carregando} aria-busy={carregando || undefined} className={classe}>
      {conteudo}
    </button>
  );
}
