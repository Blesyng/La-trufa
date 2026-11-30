interface LogoMarcaProps {
  /** positiva = colorida (fundo claro); negativa = branca (fundo vinho); mono = 1 cor vinho. */
  variante?: 'positiva' | 'negativa' | 'mono';
  /** Largura em px (a altura acompanha). */
  largura?: number;
  className?: string;
  alt?: string;
}

const ARQUIVOS = {
  positiva: '/marca/logo',
  negativa: '/marca/logo-negativa',
  mono: '/marca/logo-mono',
} as const;

/** Logo "la truffa doces" (arquivos em public/marca, em webp com png de reserva). */
export default function LogoMarca({ variante = 'positiva', largura = 160, className = '', alt = 'La Truffa Doces' }: LogoMarcaProps) {
  const base = ARQUIVOS[variante];
  return (
    <picture>
      <source srcSet={`${base}.webp`} type="image/webp" />
      <img src={`${base}.png`} alt={alt} width={largura} className={`h-auto ${className}`} style={{ width: largura }} />
    </picture>
  );
}
