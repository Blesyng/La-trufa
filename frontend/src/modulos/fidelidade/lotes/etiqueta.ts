// Etiqueta do lote: desenho único em preto e branco (prévia, navegador e impressora usam a mesma imagem).
import QRCode from 'qrcode';
import { rotuloAlergeno } from '../../insumos/dominio';
import { bitsParaEscPos, carregarImagem, rgbaParaBits } from '../impressao/rasterEtiqueta';
import { pontosDoPapel, type PapelLote } from './papel';
import type { LoteProducao } from './api';

const FONTE = "Montserrat, 'Segoe UI', Arial, sans-serif";
/** Margem branca do QR, em módulos. O papel em volta também é branco. */
const BORDA_QR = 2;

const diaCurto = (iso: string) => {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a.slice(2)}`;
};

/** Frase do aviso, ou vazio quando o lote não tem alérgeno cadastrado (a tela cobra a conferência). */
export function fraseAlergenos(alergenos: string[]): string {
  if (alergenos.length === 0) return '';
  const nomes = alergenos.map((a) => (a === 'outros' ? 'outros (veja o QR)' : rotuloAlergeno(a)));
  const ultimo = nomes.pop() as string;
  return `ALÉRGICOS: CONTÉM ${nomes.length ? `${nomes.join(', ')} E ` : ''}${ultimo}`.toUpperCase();
}

/** Endereço do QR: página do lote, já com o código da unidade (se houver) para o cartão fidelidade. */
export function urlDaEtiqueta(urlFidelidade: string, token: string, codigo: string): string {
  return `${new URL(urlFidelidade).origin}/lote/${token}${codigo ? `?c=${codigo}` : ''}`;
}

/** Quebra por palavras no limite de largura. */
export function quebrarTexto(texto: string, larguraMax: number, medir: (t: string) => number): string[] {
  const linhas: string[] = [];
  for (const palavra of texto.split(/\s+/).filter(Boolean)) {
    const atual = linhas[linhas.length - 1];
    if (atual !== undefined && medir(`${atual} ${palavra}`) <= larguraMax) linhas[linhas.length - 1] = `${atual} ${palavra}`;
    else linhas.push(palavra);
  }
  return linhas;
}

/** Escreve no maior tamanho (entre max e min) que cabe na caixa; devolve a altura usada. */
function escreverNaCaixa(
  ctx: CanvasRenderingContext2D,
  texto: string,
  caixa: { x: number; y: number; largura: number; altura: number },
  { max, min, peso, centro = false }: { max: number; min: number; peso: number; centro?: boolean }
): number {
  let tam = max;
  let linhas: string[] = [];
  for (; tam >= min; tam--) {
    ctx.font = `${peso} ${tam}px ${FONTE}`;
    linhas = quebrarTexto(texto, caixa.largura, (t) => ctx.measureText(t).width);
    if (linhas.length * tam * 1.12 <= caixa.altura && linhas.every((l) => ctx.measureText(l).width <= caixa.largura)) break;
  }
  tam = Math.max(tam, min);
  ctx.textAlign = centro ? 'center' : 'left';
  linhas.forEach((l, i) => {
    ctx.fillText(l, centro ? caixa.x + caixa.largura / 2 : caixa.x, caixa.y + i * tam * 1.12, caixa.largura);
  });
  return Math.ceil(linhas.length * tam * 1.12);
}

/**
 * Esquerda: símbolo, sabor, fabricação, validade, lote e código. Direita: QR e aviso de alérgenos.
 * Sem código (loja com código por venda), saem quatro caixas vazias para escrever à mão.
 * O QR usa módulos de pontos inteiros (sem cinza), o que o mantém legível em 203 dpi.
 */
export async function desenharEtiqueta(
  lote: Pick<LoteProducao, 'sabor_nome' | 'codigo_lote' | 'token' | 'fabricado_em' | 'validade_em' | 'alergenos'>,
  codigo: string,
  papel: PapelLote,
  urlFidelidade: string
): Promise<HTMLCanvasElement> {
  const { largura, altura } = pontosDoPapel(papel);
  const canvas = document.createElement('canvas');
  canvas.width = largura;
  canvas.height = altura;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Este aparelho não conseguiu desenhar a etiqueta.');
  if (document.fonts?.load) await Promise.all([document.fonts.load('800 40px Montserrat'), document.fonts.load('600 20px Montserrat')]);
  const simbolo = await carregarImagem('/marca/simbolo-mono.png');

  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, largura, altura);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'top';

  const s = Math.min(largura / 384, altura / 240);
  const p = (v: number) => Math.round(v * s);
  const margem = p(8);
  const util = altura - 2 * margem;

  // Coluna do QR.
  const qr = QRCode.create(urlDaEtiqueta(urlFidelidade, lote.token, codigo), { errorCorrectionLevel: 'L' }).modules;
  const modulos = qr.size + 2 * BORDA_QR;
  const modulo = Math.max(3, Math.floor(Math.min(largura * 0.42, util * 0.68) / modulos));
  const ladoQr = modulo * modulos;
  const xQr = largura - ladoQr - p(2);
  const alturaTitulo = escreverNaCaixa(ctx, 'APONTE A CÂMERA', { x: xQr, y: margem, largura: ladoQr, altura: p(16) }, { max: p(15), min: 10, peso: 800, centro: true });
  const yQr = margem + alturaTitulo;
  for (let l = 0; l < qr.size; l++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.get(l, c)) ctx.fillRect(xQr + (c + BORDA_QR) * modulo, yQr + (l + BORDA_QR) * modulo, modulo, modulo);
    }
  }
  const yAviso = yQr + ladoQr;
  escreverNaCaixa(ctx, fraseAlergenos(lote.alergenos), { x: xQr, y: yAviso, largura: ladoQr, altura: altura - margem - yAviso }, { max: p(18), min: 12, peso: 800, centro: true });

  // Coluna dos dados.
  const larguraEsq = xQr - margem - p(6);
  const logo = p(60);
  ctx.drawImage(simbolo, margem, margem, logo, logo);
  escreverNaCaixa(ctx, lote.sabor_nome, { x: margem + logo + p(8), y: margem, largura: larguraEsq - logo - p(8), altura: p(64) }, { max: p(34), min: 13, peso: 800 });
  let y = margem + p(72);
  for (const [rotulo, valor] of [['Fab.', diaCurto(lote.fabricado_em)], ['Val.', diaCurto(lote.validade_em)], ['Lote', lote.codigo_lote]]) {
    ctx.textAlign = 'left';
    ctx.font = `600 ${p(20)}px ${FONTE}`;
    ctx.fillText(rotulo, margem, y);
    ctx.font = `800 ${p(20)}px ${FONTE}`;
    ctx.fillText(valor, margem + p(50), y, larguraEsq - p(50));
    y += p(24);
  }
  ctx.font = `600 ${p(15)}px ${FONTE}`;
  ctx.fillText('Código do cartão fidelidade', margem, y + p(4), larguraEsq);
  y += p(22);
  if (codigo) {
    ctx.font = `800 ${p(52)}px ${FONTE}`;
    ctx.fillText(codigo.split('').join(' '), margem, y, larguraEsq);
  } else {
    const vao = p(6);
    const lado = Math.floor((larguraEsq - 3 * vao) / 4);
    const alto = Math.min(p(52), altura - y - p(4));
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) ctx.strokeRect(margem + i * (lado + vao) + 1, y + 1, lado - 2, alto - 2);
  }
  return canvas;
}

const ascii = (texto: string) => new TextEncoder().encode(texto);

function juntar(...partes: (Uint8Array | number[])[]): Uint8Array {
  const saida = new Uint8Array(partes.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of partes) {
    saida.set(x, i);
    i += x.length;
  }
  return saida;
}

/** Comandos de UMA etiqueta, a partir dos bits (1 = preto). */
export function comandosDaEtiqueta(bits: Uint8Array, papel: PapelLote): Uint8Array {
  const { largura, altura } = pontosDoPapel(papel);
  if (papel.linguagem === 'tspl') {
    // No BITMAP do TSPL o bit 0 é o ponto preto, ao contrário do ESC/POS.
    const cabecalho = `SIZE ${papel.larguraMm} mm,${papel.alturaMm} mm\r\nGAP 2 mm,0 mm\r\nDIRECTION 1\r\nCLS\r\nBITMAP 0,0,${largura / 8},${altura},0,`;
    return juntar(ascii(cabecalho), bits.map((b) => ~b & 0xff), ascii('\r\nPRINT 1,1\r\n'));
  }
  // ESC @, imagem e GS FF (avança até a próxima etiqueta; rolo contínuo ignora).
  return juntar([0x1b, 0x40], bitsParaEscPos(bits, largura, altura), [0x1d, 0x0c]);
}

export function comandosDoCanvas(canvas: HTMLCanvasElement, papel: PapelLote): Uint8Array {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Este aparelho não conseguiu desenhar a etiqueta.');
  return comandosDaEtiqueta(rgbaParaBits(ctx.getImageData(0, 0, width, height).data, width, height), papel);
}

const ID_IMPRESSAO = 'impressao-lote';

/** Uma folha do tamanho da etiqueta por imagem. No celular, "Salvar como PDF" também sai no tamanho certo. */
export async function imprimirPeloNavegador(canvases: HTMLCanvasElement[], papel: PapelLote): Promise<void> {
  document.getElementById(ID_IMPRESSAO)?.remove();
  const { largura } = pontosDoPapel(papel);
  const caixa = document.createElement('div');
  caixa.id = ID_IMPRESSAO;
  caixa.style.display = 'none';
  const estilo = document.createElement('style');
  estilo.textContent = `@media print {
    @page { size: ${papel.larguraMm}mm ${papel.alturaMm}mm; margin: 0; }
    body > *:not(#${ID_IMPRESSAO}) { display: none !important; }
    body > #${ID_IMPRESSAO} { display: block !important; margin: 0; }
    #${ID_IMPRESSAO} > div { width: ${papel.larguraMm}mm; height: ${papel.alturaMm}mm; overflow: hidden; break-inside: avoid; }
    #${ID_IMPRESSAO} > div + div { break-before: page; }
    #${ID_IMPRESSAO} img { display: block; margin: 0 auto; width: ${largura / 8}mm; height: ${papel.alturaMm}mm; image-rendering: pixelated; }
  }`;
  caixa.appendChild(estilo);
  const imagens = canvases.map((c) => {
    const folha = document.createElement('div');
    const img = document.createElement('img');
    img.src = c.toDataURL('image/png');
    img.alt = '';
    folha.appendChild(img);
    caixa.appendChild(folha);
    return img;
  });
  document.body.appendChild(caixa);
  await Promise.all(imagens.map((i) => i.decode?.()));
  // No Android o print() volta antes de o papel sair: a limpeza espera o aviso do navegador.
  window.addEventListener('afterprint', () => caixa.remove(), { once: true });
  window.print();
}
