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

/** No lugar do código na etiqueta de teste: não gasta um código de verdade. */
export const CODIGO_TESTE = 'TESTE';

/**
 * Aviso impresso: alérgenos e lactose (só quando o cálculo confirma). Zero lactose muda a frase da lactose,
 * nunca o alérgeno: leite sem lactose ainda tem a proteína do leite.
 */
export function avisoDaEtiqueta(lote: Pick<LoteProducao, 'alergenos' | 'nutricao' | 'zero_lactose'>): string {
  const contem = lote.nutricao?.contem_lactose;
  const lactose = contem === true ? 'CONTÉM LACTOSE' : contem === false && lote.zero_lactose ? 'ZERO LACTOSE' : '';
  return [fraseAlergenos(lote.alergenos), lactose].filter(Boolean).join('. ');
}

/** Endereço do QR: página do lote, já com o código da unidade (se houver) para o cartão fidelidade. */
export function urlDaEtiqueta(urlFidelidade: string, token: string, codigo: string): string {
  return `${new URL(urlFidelidade).origin}/lote/${token}${codigo && codigo !== CODIGO_TESTE ? `?c=${codigo}` : ''}`;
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
 * Esquerda: logo, sabor, fabricação, validade, lote e código. Direita: QR da tabela nutricional e alérgenos.
 * Sem código (loja com código por venda), saem quatro caixas vazias para escrever à mão.
 * O QR usa módulos de pontos inteiros (sem cinza), o que o mantém legível em 203 dpi.
 */
export async function desenharEtiqueta(
  lote: Pick<LoteProducao, 'sabor_nome' | 'codigo_lote' | 'token' | 'fabricado_em' | 'validade_em' | 'alergenos' | 'nutricao' | 'zero_lactose'>,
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
  const logo = await carregarImagem('/marca/logo-etiqueta.png');

  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, largura, altura);
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'top';

  const s = Math.min(largura / 384, altura / 240);
  const p = (v: number) => Math.round(v * s);
  const margem = p(8);

  // Coluna do QR, de cima para baixo: título, QR, "aponte a câmera" e aviso de alérgenos. O QR cede
  // espaço (nunca abaixo de 3 pontos por módulo) para o aviso caber inteiro.
  const qr = QRCode.create(urlDaEtiqueta(urlFidelidade, lote.token, codigo), { errorCorrectionLevel: 'L' }).modules;
  const modulos = qr.size + 2 * BORDA_QR;
  const aviso = avisoDaEtiqueta(lote);
  const alturaTitulo = p(19);
  const alturaConvite = p(12);
  const medirAviso = (lado: number) => {
    ctx.font = `800 12px ${FONTE}`;
    return Math.ceil(quebrarTexto(aviso, lado, (t) => ctx.measureText(t).width).length * 12 * 1.12);
  };
  let modulo = Math.max(3, Math.floor((largura * 0.42) / modulos));
  while (modulo > 3 && margem + alturaTitulo + modulo * modulos + alturaConvite + medirAviso(modulo * modulos) > altura - p(4)) modulo--;
  const ladoQr = modulo * modulos;
  // A coluna tem largura própria: com QR menor, o título e o aviso continuam legíveis.
  const larguraQr = Math.max(ladoQr, p(140));
  const xCol = largura - larguraQr - p(2);
  const xQr = xCol + Math.floor((larguraQr - ladoQr) / 2);
  escreverNaCaixa(ctx, 'TABELA NUTRICIONAL', { x: xCol, y: margem, largura: larguraQr, altura: p(15) }, { max: p(15), min: 9, peso: 800, centro: true });
  const yQr = margem + alturaTitulo;
  for (let l = 0; l < qr.size; l++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.get(l, c)) ctx.fillRect(xQr + (c + BORDA_QR) * modulo, yQr + (l + BORDA_QR) * modulo, modulo, modulo);
    }
  }
  const yConvite = yQr + ladoQr;
  escreverNaCaixa(ctx, 'Aponte a câmera', { x: xCol, y: yConvite, largura: larguraQr, altura: alturaConvite }, { max: p(11), min: 9, peso: 600, centro: true });
  const yAviso = yConvite + alturaConvite + p(1);
  escreverNaCaixa(ctx, aviso, { x: xCol, y: yAviso, largura: larguraQr, altura: altura - p(3) - yAviso }, { max: p(17), min: 11, peso: 800, centro: true });

  // Coluna dos dados.
  const larguraEsq = xCol - margem - p(6);
  const larguraLogo = p(108);
  const alturaLogo = Math.round((larguraLogo * logo.naturalHeight) / logo.naturalWidth);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(logo, margem - p(4), p(4), larguraLogo, alturaLogo);
  const xSabor = margem + larguraLogo + p(2);
  escreverNaCaixa(ctx, lote.sabor_nome, { x: xSabor, y: p(12), largura: margem + larguraEsq - xSabor, altura: alturaLogo - p(12) }, { max: p(30), min: 12, peso: 800 });
  let y = p(4) + alturaLogo + p(5);
  for (const [rotulo, valor] of [['Fab.', diaCurto(lote.fabricado_em)], ['Val.', diaCurto(lote.validade_em)], ['Lote', lote.codigo_lote]]) {
    ctx.textAlign = 'left';
    ctx.font = `600 ${p(19)}px ${FONTE}`;
    ctx.fillText(rotulo, margem, y);
    ctx.font = `800 ${p(19)}px ${FONTE}`;
    ctx.fillText(valor, margem + p(48), y, larguraEsq - p(48));
    y += p(21);
  }
  ctx.font = `600 ${p(14)}px ${FONTE}`;
  ctx.fillText('Código do cartão fidelidade', margem, y + p(2), larguraEsq);
  y += p(18);
  if (codigo) {
    ctx.font = `800 ${p(46)}px ${FONTE}`;
    ctx.fillText(codigo.split('').join(' '), margem, y, larguraEsq);
  } else {
    const vao = p(6);
    const lado = Math.floor((larguraEsq - 3 * vao) / 4);
    const alto = Math.min(p(48), altura - y - p(4));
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
