interface BrilhoDouradoProps {
  /** Lado para onde os raios abrem (espelha o desenho). */
  lado?: 'esquerda' | 'direita';
  tamanho?: number;
  className?: string;
}

/** Três traços dourados de "brilho" (✦ do manual da marca). Decorativo. */
export default function BrilhoDourado({ lado = 'esquerda', tamanho = 36, className = '' }: BrilhoDouradoProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 36 36"
      width={tamanho}
      height={tamanho}
      className={`inline-block text-dourado ${lado === 'direita' ? '-scale-x-100' : ''} ${className}`}
    >
      <g stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" fill="none">
        <path d="M5 21 L14 17" />
        <path d="M11 9 L17 15" />
        <path d="M22 4 L22 13" />
      </g>
    </svg>
  );
}
