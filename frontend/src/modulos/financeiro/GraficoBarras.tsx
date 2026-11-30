import React from 'react';
import { reais } from '../custos/moeda';
import type { MesFinanceiro } from '../relatorios/api';
import { mesCurto } from '../relatorios/periodo';

// Gráfico de barras em SVG puro (sem biblioteca): faturamento (vinho) e custos (coral) por mês,
// com o lucro escrito embaixo de cada mês. Cores só por tokens do tema (fill-vinho, fill-coral...).

const LARGURA = 360;
const ALTURA_BARRAS = 140;
const TOPO = 12;
const BASE = TOPO + ALTURA_BARRAS;
const LARGURA_BARRA = 14;

const GraficoBarras: React.FC<{ serie: MesFinanceiro[]; mesAtual: string }> = ({ serie, mesAtual }) => {
  const maximo = Math.max(1, ...serie.flatMap((m) => [m.faturamento_centavos, m.custos_centavos]));
  const faixa = LARGURA / Math.max(1, serie.length);
  const altura = (valor: number) => Math.round((valor / maximo) * ALTURA_BARRAS);
  const resumo = serie
    .map((m) => `${mesCurto(m.mes)}: faturamento ${reais(m.faturamento_centavos)}, custos ${reais(m.custos_centavos)}, lucro ${reais(m.lucro_centavos)}`)
    .join('; ');

  return (
    <figure className="space-y-2">
      <svg viewBox={`0 0 ${LARGURA} ${BASE + 40}`} role="img" aria-label={`Faturamento e custos por mês. ${resumo}`} className="h-auto w-full">
        <line x1="0" x2={LARGURA} y1={BASE} y2={BASE} strokeWidth="1" className="stroke-border-subtle" />
        {serie.map((m, i) => {
          const centro = faixa * i + faixa / 2;
          const fat = altura(m.faturamento_centavos);
          const cus = altura(m.custos_centavos);
          const atual = m.mes === mesAtual;
          return (
            <g key={m.mes}>
              {atual && <rect x={faixa * i + 2} y={0} width={faixa - 4} height={BASE + 38} rx="10" className="fill-coral-claro" opacity="0.35" />}
              <rect x={centro - LARGURA_BARRA - 1} y={BASE - fat} width={LARGURA_BARRA} height={fat} rx="3" className="fill-vinho">
                <title>{`${mesCurto(m.mes)}: faturamento ${reais(m.faturamento_centavos)}`}</title>
              </rect>
              <rect x={centro + 1} y={BASE - cus} width={LARGURA_BARRA} height={cus} rx="3" className="fill-coral">
                <title>{`${mesCurto(m.mes)}: custos ${reais(m.custos_centavos)}`}</title>
              </rect>
              <text x={centro} y={BASE + 16} textAnchor="middle" fontSize="12" fontWeight="700" className="fill-text-main">
                {mesCurto(m.mes)}
              </text>
              <text
                x={centro}
                y={BASE + 32}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="700"
                className={m.lucro_centavos < 0 ? 'fill-danger' : 'fill-text-muted'}
              >
                {reais(m.lucro_centavos)}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="flex flex-wrap items-center justify-center gap-4 text-xs text-text-muted">
        <span className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block h-3 w-3 rounded-sm bg-vinho" />Faturamento</span>
        <span className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block h-3 w-3 rounded-sm bg-coral" />Custos</span>
        <span>Embaixo de cada mês: o lucro</span>
      </figcaption>
    </figure>
  );
};

export default GraficoBarras;
