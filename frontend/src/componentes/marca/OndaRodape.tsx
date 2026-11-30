interface OndaRodapeProps {
  /** Altura em px (padrão 56). */
  altura?: number;
  className?: string;
}

/** Faixa vinho ondulada com fio dourado, para o pé das telas (rodapé dos mockups 03 e 04). Decorativa. */
export default function OndaRodape({ altura = 56, className = '' }: OndaRodapeProps) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 390 56" preserveAspectRatio="none" width="100%" height={altura} className={`block ${className}`}>
      <path d="M0,18 C60,0 110,6 170,16 C240,28 300,26 390,6 V56 H0 Z" className="fill-vinho" />
      <path d="M0,14 C60,-4 110,2 170,12 C240,24 300,22 390,2" className="stroke-dourado" strokeWidth="2.5" fill="none" />
    </svg>
  );
}
