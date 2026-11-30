interface CoracaoProps {
  /** Tamanho em px. */
  tamanho?: number;
  className?: string;
}

/** Coração vazado (só contorno), na cor do texto atual (vinho por padrão). Decorativo. */
export default function Coracao({ tamanho = 24, className = '' }: CoracaoProps) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width={tamanho} height={tamanho} className={`inline-block ${/(^| )text-/.test(className) ? '' : 'text-vinho'} ${className}`}>
      <path
        d="M12 20.5C5 15.5 3 12 3 9c0-2.5 2-4.2 4.2-4.2 2.100 0 3.800 1.200 4.800 3.200 1-2 2.700-3.200 4.800-3.200C19 4.800 21 6.500 21 9c0 3-2 6.500-9 11.500z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
