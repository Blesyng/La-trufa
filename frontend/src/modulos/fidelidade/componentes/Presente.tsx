interface PresenteProps {
  tamanho?: number;
  className?: string;
}

// Confete: [x, y, tipo, cor, giro]. Só tokens (classes de fill do Tailwind).
const CONFETES: [number, number, 'ret' | 'bola' | 'tira', string, number][] = [
  [18, 46, 'ret', 'fill-vinho', 20],
  [34, 22, 'tira', 'fill-dourado', -30],
  [52, 60, 'bola', 'fill-coral', 0],
  [14, 82, 'bola', 'fill-dourado', 0],
  [44, 8, 'ret', 'fill-coral', 40],
  [150, 14, 'tira', 'fill-vinho', 25],
  [176, 36, 'ret', 'fill-dourado', -15],
  [196, 62, 'bola', 'fill-vinho', 0],
  [164, 80, 'tira', 'fill-coral', 50],
  [128, 4, 'bola', 'fill-dourado', 0],
  [206, 20, 'bola', 'fill-coral', 0],
  [8, 64, 'tira', 'fill-dourado', 70],
];

/** Presente vinho com laço dourado e confete (tela "Parabéns!"). Decorativo. */
export default function Presente({ tamanho = 132, className = '' }: PresenteProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 216 130"
      width={tamanho * (216 / 130)}
      height={tamanho}
      className={`inline-block ${className}`}
    >
      {CONFETES.map(([x, y, tipo, cor, giro], i) => (
        <g key={i} transform={`rotate(${giro} ${x} ${y})`} className={cor}>
          {tipo === 'ret' && <rect x={x - 4} y={y - 2.5} width="8" height="5" rx="1" />}
          {tipo === 'bola' && <circle cx={x} cy={y} r="3.2" />}
          {tipo === 'tira' && <rect x={x - 7} y={y - 1.5} width="14" height="3" rx="1.5" />}
        </g>
      ))}
      {/* laço */}
      <path d="M108 40 C92 12 66 20 78 36 C84 44 100 42 108 40 Z" className="fill-dourado" />
      <path d="M108 40 C124 12 150 20 138 36 C132 44 116 42 108 40 Z" className="fill-dourado" />
      <path d="M108 40 C98 34 84 30 80 33" className="stroke-chocolate/30" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <path d="M108 40 C118 34 132 30 136 33" className="stroke-chocolate/30" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      {/* tampa e caixa */}
      <rect x="60" y="40" width="96" height="24" rx="5" className="fill-vinho" />
      <rect x="66" y="64" width="84" height="62" rx="6" className="fill-vinho" />
      <rect x="66" y="64" width="84" height="8" className="fill-vinho-escuro" opacity="0.55" />
      {/* fita vertical */}
      <rect x="98" y="40" width="20" height="86" className="fill-dourado" />
      <circle cx="108" cy="42" r="8" className="fill-dourado" />
      <circle cx="108" cy="42" r="4" className="fill-vinho-escuro" opacity="0.4" />
    </svg>
  );
}
