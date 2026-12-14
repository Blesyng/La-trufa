// Etiqueta do código rasterizada (preto e branco) para impressoras térmicas ESC/POS:
// logo + código grande + QR com logo, na largura da cabeça de impressão (384 pontos em 50/58 mm, 576 em 80 mm).
import { calcularGeometria } from '../qr/geometria';
import { encurtarUrlCartao, formatarValidadeImpressao, type DadosImpressaoCodigo } from './impressoraTermica';
import { PONTOS_POR_MM, larguraPontosPapel, lerOpcoesEtiqueta, medidasEtiqueta } from './opcoesEtiqueta';

const LIMIAR_PRETO = 140;
const LINHAS_POR_FAIXA = 128;

/** Converte pixels RGBA em bits (1 = ponto preto), 8 pontos por byte, linhas alinhadas ao byte. */
export function rgbaParaBits(rgba: Uint8ClampedArray | Uint8Array, largura: number, altura: number): Uint8Array {
  const bytesPorLinha = Math.ceil(largura / 8);
  const bits = new Uint8Array(bytesPorLinha * altura);
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      const i = (y * largura + x) * 4;
      const alfa = rgba[i + 3] / 255;
      // Compõe sobre o branco e usa a luminância.
      const lum = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) * alfa + 255 * (1 - alfa);
      if (lum < LIMIAR_PRETO) bits[y * bytesPorLinha + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return bits;
}

/** Comandos GS v 0 (imagem raster), em faixas de 128 linhas para não estourar o buffer de impressoras simples. */
export function bitsParaEscPos(bits: Uint8Array, largura: number, altura: number): Uint8Array {
  const bytesPorLinha = Math.ceil(largura / 8);
  const partes: number[] = [];
  for (let y = 0; y < altura; y += LINHAS_POR_FAIXA) {
    const linhas = Math.min(LINHAS_POR_FAIXA, altura - y);
    partes.push(0x1d, 0x76, 0x30, 0x00, bytesPorLinha & 0xff, bytesPorLinha >> 8, linhas & 0xff, linhas >> 8);
    const faixa = bits.subarray(y * bytesPorLinha, (y + linhas) * bytesPorLinha);
    for (let i = 0; i < faixa.length; i++) partes.push(faixa[i]);
  }
  return new Uint8Array(partes);
}

export function carregarImagem(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const limite = setTimeout(() => reject(new Error('Logo demorou demais para carregar.')), 4000);
    img.onload = () => {
      clearTimeout(limite);
      resolve(img);
    };
    img.onerror = () => reject(new Error('Não foi possível carregar o logo.'));
    img.src = src;
  });
}

/** Desenha a etiqueta e devolve os comandos ESC/POS (ou lança erro se o aparelho não puder desenhar). */
export async function rasterizarEtiquetaCodigo({ loja, codigo, expiraEm, urlCartao, opcoes }: DadosImpressaoCodigo): Promise<Uint8Array> {
  const op = opcoes ?? lerOpcoesEtiqueta();
  const texto = codigo.trim().toUpperCase();
  const m = medidasEtiqueta(op, texto.length);
  const largura = larguraPontosPapel(op.papelMm);
  const util = Math.min(m.utilMm * PONTOS_POR_MM, largura - 16);
  const mm = (v: number) => Math.round(v * PONTOS_POR_MM);

  if (typeof document === 'undefined') throw new Error('Sem canvas.');
  const canvas = document.createElement('canvas');
  canvas.width = largura;
  canvas.height = 2000;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Sem canvas.');
  if (document.fonts?.load) await document.fonts.load('800 40px Montserrat');
  const logo = await carregarImagem('/marca/logo-mono.png');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  const cx = largura / 2;
  const fonteBase = "Montserrat, 'Segoe UI', Arial, sans-serif";
  let y = mm(2);

  const lw = mm(m.logoMm);
  const lh = Math.round((lw * logo.naturalHeight) / logo.naturalWidth);
  ctx.drawImage(logo, cx - lw / 2, y, lw, lh);
  y += lh + mm(1.5);

  const tracejado = () => {
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - util / 2, y);
    ctx.lineTo(cx + util / 2, y);
    ctx.stroke();
    ctx.restore();
    y += mm(1.5);
  };
  tracejado();

  // Código: letra por letra, com espaçamento, centralizado.
  const tam = mm(m.fonteCodigoMm);
  ctx.font = `800 ${tam}px ${fonteBase}`;
  const espaco = tam * 0.12;
  const larguras = texto.split('').map((c) => ctx.measureText(c).width);
  const total = larguras.reduce((a, b) => a + b, 0) + espaco * Math.max(0, texto.length - 1);
  ctx.textAlign = 'left';
  let x = cx - total / 2;
  texto.split('').forEach((c, i) => {
    ctx.fillText(c, x, y);
    x += larguras[i] + espaco;
  });
  ctx.textAlign = 'center';
  y += Math.round(tam * 1.05) + mm(1.5);
  tracejado();

  const validade = formatarValidadeImpressao(expiraEm);
  if (validade) {
    ctx.font = `600 ${mm(3)}px ${fonteBase}`;
    ctx.fillText(`Válido até ${validade}`, cx, y);
    y += mm(3.8);
  }
  ctx.font = `600 ${mm(2.8)}px ${fonteBase}`;
  ctx.fillText('Escaneie e veja seu cartão:', cx, y);
  y += mm(3.6);

  // QR (mesma geometria do SVG), preto, com placa branca e logo no centro.
  const qrPx = mm(m.qrMm);
  const geo = calcularGeometria(urlCartao);
  const escala = qrPx / geo.total;
  ctx.save();
  ctx.translate(cx - qrPx / 2, y);
  ctx.scale(escala, escala);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, geo.total, geo.total);
  ctx.fillStyle = '#000';
  ctx.fill(new Path2D(geo.caminhoPontos));
  ctx.fill(new Path2D(geo.caminhoOlhos), 'evenodd');
  const { placa } = geo;
  ctx.beginPath();
  ctx.arc(placa.cx, placa.cy, placa.r, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.lineWidth = placa.larguraAnel;
  ctx.stroke();
  const lado = placa.raioLogo * 2 * 0.96;
  ctx.beginPath();
  ctx.arc(placa.cx, placa.cy, lado / 2, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(logo, placa.cx - lado / 2, placa.cy - lado / 2, lado, lado);
  ctx.restore();
  y += qrPx + mm(1);

  const urlCurta = encurtarUrlCartao(urlCartao);
  if (urlCurta) {
    ctx.fillStyle = '#000';
    ctx.font = `500 ${mm(2.4)}px ${fonteBase}`;
    ctx.fillText(urlCurta, cx, y, util);
    y += mm(3);
  }
  y += mm(2);

  const altura = Math.min(canvas.height, y);
  const dados = ctx.getImageData(0, 0, largura, altura);
  void loja;
  return bitsParaEscPos(rgbaParaBits(dados.data, largura, altura), largura, altura);
}
