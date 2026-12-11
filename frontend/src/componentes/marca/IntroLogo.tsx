import { useEffect, useId, useRef, useState } from 'react';

/** Chave do sessionStorage: a introdução roda uma vez por sessão do navegador. */
export const CHAVE_INTRO = 'lt:intro-logo-feita';

/** Tempos (ms): giro do anel expandido, depois o assentamento na posição da logo. */
const GIRO_MS = 500;
const ASSENTO_MS = 600;
const TOTAL_MS = GIRO_MS + ASSENTO_MS;
const FIM_GIRO = GIRO_MS / TOTAL_MS;
const SUAVE = 'cubic-bezier(0.22, 1, 0.36, 1)';

// Proporção do arquivo da logo (890 x 796): o conjunto SVG usa a mesma caixa.
const LARGURA = 890;
const ALTURA = 796;
const CENTRO_X = LARGURA / 2;
const CENTRO_Y = ALTURA / 2;

type Tipo = 'vinho' | 'dourado' | 'coral';
// Posição aproximada dos bombons na logo real.
const BOMBONS: Array<[number, number, Tipo]> = [
  [298, 95, 'vinho'], [433, 68, 'dourado'], [577, 95, 'vinho'], [700, 185, 'dourado'], [770, 300, 'vinho'],
  [755, 520, 'dourado'], [700, 630, 'dourado'], [580, 705, 'vinho'], [440, 715, 'dourado'], [305, 705, 'vinho'],
  [190, 640, 'dourado'], [125, 520, 'vinho'], [105, 305, 'dourado'], [175, 190, 'coral'],
];
const RAIO = 64;
const COR_TRACO: Record<Tipo, string> = { vinho: '#f4a300', dourado: '#f4a300', coral: '#ff8a76' };

function Bombom({ x, y, tipo, i, idBase }: { x: number; y: number; tipo: Tipo; i: number; idBase: string }) {
  const clip = `${idBase}-${i}`;
  const traco = COR_TRACO[tipo];
  const angulo = (i * 37) % 180;
  return (
    <g transform={`translate(${x} ${y})`}>
      <clipPath id={clip}><circle r={RAIO} /></clipPath>
      <circle r={RAIO} fill={tipo === 'vinho' ? '#7a0019' : 'none'} stroke={tipo === 'vinho' ? '#7a0019' : traco} strokeWidth={5} />
      <g clipPath={`url(#${clip})`} transform={`rotate(${angulo})`} fill="none" stroke={traco} strokeWidth={4} strokeLinecap="round">
        {[-36, -18, 0, 18, 36].map((dy) => (
          <path key={dy} d={`M -70 ${dy} Q -35 ${dy - 14} 0 ${dy} T 70 ${dy}`} />
        ))}
      </g>
    </g>
  );
}

function jaRodou(): boolean {
  try {
    return window.sessionStorage.getItem(CHAVE_INTRO) === '1';
  } catch {
    return false;
  }
}

function reduzirMovimento(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function alvosVisiveis(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-logo-alvo]'));
}

interface IntroLogoProps {
  /** Chamado quando a introdução termina (ou é pulada: movimento reduzido, já exibida, sem suporte). */
  onFim?: () => void;
}

/**
 * Introdução da marca: a logo aparece no meio da tela com o anel de bombons expandido e girando
 * (~0,5 s); depois o anel volta ao tamanho original e o conjunto sobe até a logo da página (FLIP:
 * mede o elemento marcado com `alvoIntro` em LogoMarca) e faz crossfade para a logo real.
 * Só transform e opacity (Web Animations API). Roda uma vez por sessão, respeita
 * prefers-reduced-motion e não bloqueia a página: o conteúdo carrega por trás.
 */
export default function IntroLogo({ onFim }: IntroLogoProps) {
  const [ativo, setAtivo] = useState(() => !jaRodou() && !reduzirMovimento());
  const refFim = useRef(onFim);
  const refConjunto = useRef<HTMLDivElement>(null);
  const refFundo = useRef<HTMLDivElement>(null);
  const refAnel = useRef<SVGGElement>(null);
  const idBase = useId().replace(/:/g, '');

  useEffect(() => {
    refFim.current = onFim;
  });

  useEffect(() => {
    if (!ativo) {
      refFim.current?.();
      return;
    }
    const conjunto = refConjunto.current;
    const fundo = refFundo.current;
    const anel = refAnel.current;
    if (!conjunto || !fundo || !anel || typeof conjunto.animate !== 'function') {
      setAtivo(false);
      return;
    }

    const alvos = alvosVisiveis().filter((el) => el.getBoundingClientRect().width > 0);
    const alvo = alvos[0];
    const rect = alvo?.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Sem logo de destino na tela: o conjunto assenta no centro com o tamanho padrão e some.
    const largura = rect?.width ?? Math.min(vw * 0.5, 200);
    const altura = largura * (ALTURA / LARGURA);
    const esq = rect?.left ?? (vw - largura) / 2;
    const topo = rect?.top ?? (vh - altura) / 2;
    conjunto.style.width = `${largura}px`;
    conjunto.style.height = `${altura}px`;
    conjunto.style.left = `${esq}px`;
    conjunto.style.top = `${topo}px`;

    const larguraInicial = Math.min(vw * 0.62, 280);
    const escala = larguraInicial / largura;
    const dx = vw / 2 - (esq + largura / 2);
    const dy = vh / 2 - (topo + altura / 2);
    const inicio = `translate3d(${dx}px, ${dy}px, 0) scale(${escala})`;
    const fim = 'translate3d(0, 0, 0) scale(1)';

    // O destino fica invisível durante a animação e aparece no crossfade final.
    alvos.forEach((el) => { el.style.opacity = '0'; });

    const opcoes: KeyframeAnimationOptions = { duration: TOTAL_MS, fill: 'forwards' };
    const animacoes = [
      conjunto.animate(
        [
          { transform: inicio, easing: 'linear' },
          { transform: inicio, offset: FIM_GIRO, easing: SUAVE },
          { transform: fim },
        ],
        opcoes,
      ),
      // Anel expandido girando; depois encolhe até o tamanho da logo terminando de girar.
      anel.animate(
        [
          { transform: 'rotate(0deg) scale(1.35)', easing: 'linear' },
          { transform: 'rotate(250deg) scale(1.35)', offset: FIM_GIRO, easing: 'cubic-bezier(0.25, 0.6, 0.3, 1)' },
          { transform: 'rotate(360deg) scale(1)' },
        ],
        opcoes,
      ),
      // Fundo some enquanto a logo assenta; o conjunto some no fim, revelando a logo real.
      fundo.animate([{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], opcoes),
      conjunto.animate([{ opacity: 1 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }], opcoes),
      ...alvos.map((el) => el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.88 }, { opacity: 1 }], opcoes)),
    ];

    let cancelado = false;
    const limpar = () => alvos.forEach((el) => { el.style.opacity = ''; });
    Promise.all(animacoes.map((a) => a.finished)).then(
      () => {
        if (cancelado) return;
        limpar();
        try {
          window.sessionStorage.setItem(CHAVE_INTRO, '1');
        } catch {
          /* armazenamento indisponível: só roda de novo na próxima abertura */
        }
        setAtivo(false);
        refFim.current?.();
      },
      () => { /* cancelada (desmontou) */ },
    );

    return () => {
      cancelado = true;
      animacoes.forEach((a) => a.cancel());
      limpar();
    };
  }, [ativo]);

  if (!ativo) return null;

  return (
    <div aria-hidden="true" data-testid="intro-logo" className="pointer-events-none fixed inset-0 z-[1000] overflow-hidden">
      <div ref={refFundo} className="absolute inset-0 bg-background" style={{ willChange: 'opacity' }} />
      <div ref={refConjunto} className="absolute" style={{ willChange: 'transform, opacity' }}>
        <svg viewBox={`0 0 ${LARGURA} ${ALTURA}`} width="100%" height="100%" style={{ overflow: 'visible', display: 'block' }}>
          <g ref={refAnel} style={{ transformOrigin: `${CENTRO_X}px ${CENTRO_Y}px`, willChange: 'transform' }}>
            {BOMBONS.map(([x, y, tipo], i) => (
              <Bombom key={i} x={x} y={y} tipo={tipo} i={i} idBase={idBase} />
            ))}
          </g>
          <g textAnchor="middle" style={{ fontFamily: "var(--font-marca, 'Pacifico', cursive)" }}>
            <text x={CENTRO_X} y={455} fontSize={190} fill="var(--text-title, #7a0019)">la truffa</text>
            <text x={CENTRO_X} y={590} fontSize={125} fill="#ff8a76">doces</text>
          </g>
        </svg>
      </div>
    </div>
  );
}
