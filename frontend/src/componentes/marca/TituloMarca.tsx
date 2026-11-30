import type { ElementType, ReactNode } from 'react';

type Tamanho = 'sm' | 'md' | 'lg' | 'xl';

interface TituloMarcaProps {
  children: ReactNode;
  /** Tag do título (h1 por padrão). */
  como?: ElementType;
  tamanho?: Tamanho;
  centralizado?: boolean;
  className?: string;
  id?: string;
}

const TAMANHOS: Record<Tamanho, string> = {
  sm: 'text-xl',
  md: 'text-2xl',
  lg: 'text-3xl',
  xl: 'text-4xl',
};

/** Título em Pacifico, na cor de título do tema (vinho no claro). */
export default function TituloMarca({ children, como: Tag = 'h1', tamanho = 'lg', centralizado = false, className = '', id }: TituloMarcaProps) {
  return (
    <Tag id={id} className={`font-marca font-normal leading-tight text-titulo ${TAMANHOS[tamanho]} ${centralizado ? 'text-center' : ''} ${className}`}>
      {children}
    </Tag>
  );
}
