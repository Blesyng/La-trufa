import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BotaoPilula } from '../../../componentes/marca';

interface BotaoEntradaProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Durante o envio o botão fica desabilitado e mostra o texto de carregamento. */
  carregando?: boolean;
  textoCarregando?: string;
  variante?: 'principal' | 'secundario';
}

// Botão de ação das telas de entrada: pílula vinho de 48 px com "›". Desabilitado
// e com aria-busy enquanto envia, o que evita o duplo clique.
export function BotaoEntrada({
  carregando = false,
  textoCarregando,
  variante = 'principal',
  disabled,
  children,
  ...resto
}: BotaoEntradaProps) {
  return (
    <BotaoPilula
      {...resto}
      variante={variante === 'principal' ? 'principal' : 'secundaria'}
      seta={variante === 'principal'}
      disabled={disabled}
      carregando={carregando}
      textoCarregando={textoCarregando}
    >
      {children}
    </BotaoPilula>
  );
}

interface LinkEntradaProps {
  to: string;
  children: ReactNode;
}

// Link de texto das telas de entrada, com alvo de toque de 44 px de altura.
export function LinkEntrada({ to, children }: LinkEntradaProps) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-11 items-center justify-center px-2 font-bold text-titulo underline underline-offset-4"
    >
      {children}
    </Link>
  );
}
