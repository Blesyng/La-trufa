import { calcularGeometria } from './geometria';

/** Lê as cores dos tokens da marca (variáveis CSS do tema), para desenhar no canvas. */
function corDoToken(nome: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(nome).trim();
}

function carregarImagem(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível carregar o logo.'));
    img.src = src;
  });
}

/** Desenha o QR num canvas (mesma geometria do SVG) e devolve o PNG. */
export async function gerarPngQr(url: string, opcoes: { lado?: number; logo?: string } = {}): Promise<Blob> {
  const lado = opcoes.lado ?? 1920;
  const geo = calcularGeometria(url);
  const escala = lado / geo.total;
  const canvas = document.createElement('canvas');
  canvas.width = lado;
  canvas.height = lado;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Seu navegador não conseguiu desenhar a imagem.');

  const vinho = corDoToken('--color-vinho');
  const dourado = corDoToken('--color-dourado');
  const cremeClaro = corDoToken('--color-creme-claro');

  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, lado, lado);
  ctx.scale(escala, escala);
  ctx.fillStyle = vinho;
  ctx.fill(new Path2D(geo.caminhoPontos));
  ctx.fill(new Path2D(geo.caminhoOlhos), 'evenodd');

  const { placa } = geo;
  ctx.beginPath();
  ctx.arc(placa.cx, placa.cy, placa.r, 0, Math.PI * 2);
  ctx.fillStyle = cremeClaro;
  ctx.fill();
  ctx.lineWidth = placa.larguraAnel;
  ctx.strokeStyle = dourado;
  ctx.stroke();

  const logo = await carregarImagem(opcoes.logo ?? '/marca/logo.png');
  const d = placa.raioLogo * 2 * 0.96;
  ctx.save();
  ctx.beginPath();
  ctx.arc(placa.cx, placa.cy, d / 2, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(logo, placa.cx - d / 2, placa.cy - d / 2, d, d);
  ctx.restore();

  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao gerar o PNG.'))), 'image/png');
  });
}

export async function baixarPngQr(url: string, nomeArquivo = 'qrcode-fidelidade-la-truffa.png'): Promise<void> {
  const blob = await gerarPngQr(url);
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
