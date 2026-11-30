interface LogoMarcaProps {
  /** positiva = colorida (fundo claro); negativa = branca (fundo vinho); mono = 1 cor vinho; auto = positiva no tema claro e negativa nos temas escuros. */
  variante?: 'positiva' | 'negativa' | 'mono' | 'auto';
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
  if (variante === 'auto') {
    return (
      <>
        <LogoMarca variante="positiva" largura={largura} className={`logo-tema-claro ${className}`} alt={alt} />
        <LogoMarca variante="negativa" largura={largura} className={`logo-tema-escuro ${className}`} alt={alt} />
      </>
    );
  }
  const base = ARQUIVOS[variante];
  return (
    <picture>
      <source srcSet={`${base}.webp`} type="image/webp" />
      <img src={`${base}.png`} alt={alt} width={largura} className={`h-auto ${className}`} style={{ width: largura }} />
    </picture>
  );
}
