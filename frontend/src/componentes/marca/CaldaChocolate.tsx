import { useId } from 'react';

interface CaldaChocolateProps {
  /** Altura em px da calda (o desenho escala junto; a largura é sempre total e o desenho se repete). */
  altura?: number;
  className?: string;
}

const LARGURA_TELHA = 390;
const BASE = 22;

// Pingos: posição do centro (x), largura e comprimento. Irregulares de propósito, como calda de verdade.
const PINGOS = [
  { x: 28, w: 26, l: 50 },
  { x: 74, w: 16, l: 22 },
  { x: 118, w: 30, l: 62 },
  { x: 168, w: 18, l: 30 },
  { x: 214, w: 24, l: 40 },
  { x: 262, w: 16, l: 20 },
  { x: 304, w: 32, l: 56 },
  { x: 356, w: 20, l: 34 },
];

function montarContorno(): string {
  let d = `M0,0 V${BASE}`;
  for (const { x, w, l } of PINGOS) {
    const r = w / 2;
    d += ` H${x - r - 9} C${x - r - 2},${BASE} ${x - r},${BASE + 5} ${x - r},${BASE + 12}`;
    d += ` V${BASE + l - r} A${r},${r} 0 0 0 ${x + r},${BASE + l - r}`;
    d += ` V${BASE + 12} C${x + r},${BASE + 5} ${x + r + 2},${BASE} ${x + r + 9},${BASE}`;
  }
  return `${d} H${LARGURA_TELHA} V0 Z`;
}

const CONTORNO = montarContorno();
const ALTURA_TELHA = BASE + 64;

/**
 * Calda de chocolate escorrendo, de ponta a ponta da largura. Decorativa (aria-hidden).
 * Usa os tokens chocolate/creme-claro, então muda junto com a paleta.
 */
export default function CaldaChocolate({ altura = 64, className = '' }: CaldaChocolateProps) {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="100%"
      height={altura}
      className={`block ${className}`}
      data-testid="calda-chocolate"
    >
      <defs>
        <pattern id={id} width={LARGURA_TELHA} height={ALTURA_TELHA} patternUnits="userSpaceOnUse" patternTransform={`scale(${altura / ALTURA_TELHA})`}>
          <path d={CONTORNO} className="fill-chocolate" />
          {/* brilho: faixa na borda e risco de luz em cada pingo */}
          {PINGOS.map(({ x, w, l }) => (
            <path
              key={x}
              d={`M${x - w / 4},${BASE + 8} V${BASE + l - w / 2 - 4}`}
              className="stroke-creme-claro/35"
              strokeWidth={Math.max(3, w / 6)}
              strokeLinecap="round"
              fill="none"
            />
          ))}
        </pattern>
      </defs>
      <rect width="100%" height={altura} fill={`url(#${id})`} />
    </svg>
  );
}
