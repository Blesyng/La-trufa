interface LogoMarcaProps {
  /** positiva = colorida (fundo claro); negativa = branca (fundo vinho); mono = 1 cor vinho; auto = positiva no tema claro e negativa nos temas escuros. */
  variante?: 'positiva' | 'negativa' | 'mono' | 'auto';
  /** Largura em px (a altura acompanha). */
  largura?: number;
  className?: string;
  alt?: string;
  /** Marca esta logo como destino da animação de introdução (IntroLogo). */
  alvoIntro?: boolean;
}

const ARQUIVOS = {
  positiva: '/marca/logo',
  negativa: '/marca/logo-negativa',
  mono: '/marca/logo-mono',
} as const;

/** Logo "la truffa doces" (arquivos em public/marca, em webp com png de reserva). */
export default function LogoMarca({ variante = 'positiva', largura = 160, className = '', alt = 'La Truffa Doces', alvoIntro = false }: LogoMarcaProps) {
  if (variante === 'auto') {
    return (
      <>
        <LogoMarca variante="positiva" largura={largura} className={`logo-tema-claro ${className}`} alt={alt} alvoIntro={alvoIntro} />
        <LogoMarca variante="negativa" largura={largura} className={`logo-tema-escuro ${className}`} alt={alt} alvoIntro={alvoIntro} />
      </>
    );
  }
  const base = ARQUIVOS[variante];
  return (
    <picture>
      <source srcSet={`${base}.webp`} type="image/webp" />
      <img src={`${base}.png`} alt={alt} width={largura} className={`h-auto ${className}`} style={{ width: largura }} {...(alvoIntro ? { 'data-logo-alvo': '' } : {})} />
    </picture>
  );
}
