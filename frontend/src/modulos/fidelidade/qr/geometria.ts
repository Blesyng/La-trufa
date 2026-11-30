import QRCode from 'qrcode';

/**
 * Geometria do QR estilizado da La Truffa (mesmo desenho do PNG aprovado pelo dono):
 * módulos em bolinha, olhos arredondados, placa creme com anel dourado no centro e correção
 * de erro nível H. Unidades em "módulos"; a origem inclui a zona de silêncio (borda).
 * O componente SVG e a exportação em PNG usam a MESMA geometria.
 */
export interface Geometria {
  /** Módulos por lado (sem a borda). */
  n: number;
  /** Zona de silêncio em módulos. */
  borda: number;
  /** Lado total do desenho (n + 2 × borda). */
  total: number;
  raioPonto: number;
  pontos: { x: number; y: number }[];
  /** Canto superior esquerdo de cada olho (7×7 módulos). */
  olhos: { x: number; y: number }[];
  placa: { cx: number; cy: number; r: number; raioLogo: number; larguraAnel: number };
  /** Caminho SVG com todas as bolinhas. */
  caminhoPontos: string;
  /** Caminho SVG dos olhos (use fill-rule evenodd): anel vazado + miolo. */
  caminhoOlhos: string;
}

export const BORDA_PADRAO = 4;

export function retanguloArredondado(x: number, y: number, lado: number, raio: number): string {
  const r = Math.min(raio, lado / 2);
  const x2 = x + lado;
  const y2 = y + lado;
  return (
    `M${x + r},${y} H${x2 - r} A${r},${r} 0 0 1 ${x2},${y + r} V${y2 - r} A${r},${r} 0 0 1 ${x2 - r},${y2} ` +
    `H${x + r} A${r},${r} 0 0 1 ${x},${y2 - r} V${y + r} A${r},${r} 0 0 1 ${x + r},${y} Z`
  );
}

function circulo(cx: number, cy: number, r: number): string {
  return `M${cx - r},${cy} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0`;
}

const arred = (v: number) => Math.round(v * 100) / 100;

export function calcularGeometria(texto: string, borda = BORDA_PADRAO, fracaoLogo = 0.23): Geometria {
  const qr = QRCode.create(texto, { errorCorrectionLevel: 'H' });
  const n = qr.modules.size;
  const total = n + 2 * borda;
  const centro = total / 2;
  const raioLogo = (n * fracaoLogo) / 2;
  const raioPonto = 0.43;
  const olhos = [
    { x: borda, y: borda },
    { x: borda + n - 7, y: borda },
    { x: borda, y: borda + n - 7 },
  ];
  const emOlho = (r: number, c: number) => (r < 7 && (c < 7 || c >= n - 7)) || (r >= n - 7 && c < 7);

  const pontos: { x: number; y: number }[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.modules.get(r, c) || emOlho(r, c)) continue;
      const x = borda + c + 0.5;
      const y = borda + r + 0.5;
      if ((x - centro) ** 2 + (y - centro) ** 2 < (raioLogo + 0.9) ** 2) continue;
      pontos.push({ x, y });
    }
  }

  const caminhoPontos = pontos.map((p) => circulo(arred(p.x), arred(p.y), raioPonto)).join(' ');
  const caminhoOlhos = olhos
    .map(({ x, y }) => [retanguloArredondado(x, y, 7, 2.2), retanguloArredondado(x + 1, y + 1, 5, 1.5), retanguloArredondado(x + 2, y + 2, 3, 1)].join(' '))
    .join(' ');

  return {
    n,
    borda,
    total,
    raioPonto,
    pontos,
    olhos,
    placa: { cx: centro, cy: centro, r: raioLogo + 0.5, raioLogo, larguraAnel: 0.35 },
    caminhoPontos,
    caminhoOlhos,
  };
}
