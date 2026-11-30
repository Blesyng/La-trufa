import type { ElementType, HTMLAttributes, ReactNode } from 'react';

interface CartaoMarcaProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode;
  /** Tag do cartão (section por padrão). */
  como?: ElementType;
  /** Menos espaço interno, para listas. */
  compacto?: boolean;
}

/** Cartão creme claro, borda coral clara, cantos grandes e sombra suave. */
export default function CartaoMarca({ children, como: Tag = 'section', compacto = false, className = '', ...resto }: CartaoMarcaProps) {
  return (
    <Tag {...resto} className={`rounded-card border border-border-subtle bg-surface text-text-main shadow-marca ${compacto ? 'p-3' : 'p-5'} ${className}`}>
      {children}
    </Tag>
  );
}
