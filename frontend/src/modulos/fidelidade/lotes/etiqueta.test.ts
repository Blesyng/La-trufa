import { beforeEach, describe, expect, it } from 'vitest';
import { CODIGO_TESTE, avisoDaEtiqueta, comandosDaEtiqueta, fraseAlergenos, quebrarTexto, urlDaEtiqueta } from './etiqueta';
import { CHAVE_PAPEL_LOTE, PAPEL_PADRAO, lerPapelLote, pontosDoPapel, salvarPapelLote } from './papel';

describe('papel da etiqueta', () => {
  beforeEach(() => localStorage.clear());

  it('padrão 50 × 30 mm; lembra o ajuste e ignora medida fora do limite', () => {
    expect(lerPapelLote()).toEqual({ larguraMm: 50, alturaMm: 30, linguagem: 'escpos' });
    salvarPapelLote({ larguraMm: 60, alturaMm: 45, linguagem: 'tspl' });
    expect(lerPapelLote()).toEqual({ larguraMm: 60, alturaMm: 45, linguagem: 'tspl' });
    localStorage.setItem(CHAVE_PAPEL_LOTE, '{"larguraMm":900,"alturaMm":1}');
    expect(lerPapelLote()).toEqual(PAPEL_PADRAO);
  });

  it('a imagem nunca passa da cabeça de impressão', () => {
    expect(pontosDoPapel(PAPEL_PADRAO)).toEqual({ largura: 384, altura: 240 });
    expect(pontosDoPapel({ ...PAPEL_PADRAO, larguraMm: 40 }).largura).toBe(320);
    expect(pontosDoPapel({ ...PAPEL_PADRAO, larguraMm: 80 }).largura).toBe(576);
  });
});

describe('etiqueta', () => {
  it('aviso de alérgenos em caixa alta e vazio quando não há cadastro', () => {
    expect(fraseAlergenos(['leite'])).toBe('ALÉRGICOS: CONTÉM LEITE');
    expect(fraseAlergenos(['gluten', 'leite', 'soja'])).toBe('ALÉRGICOS: CONTÉM GLÚTEN, LEITE E SOJA');
    expect(fraseAlergenos([])).toBe('');
  });

  it('só declara lactose quando o cálculo confirma', () => {
    const nutricao = (contem_lactose: boolean | null) => ({ completo: true, faltando: [], contem_lactose });
    expect(avisoDaEtiqueta({ alergenos: ['leite'], nutricao: nutricao(true) })).toBe('ALÉRGICOS: CONTÉM LEITE. CONTÉM LACTOSE');
    expect(avisoDaEtiqueta({ alergenos: ['leite'], nutricao: nutricao(null) })).toBe('ALÉRGICOS: CONTÉM LEITE');
    expect(avisoDaEtiqueta({ alergenos: [], nutricao: null })).toBe('');
    // Zero lactose não tira o alérgeno leite, e só é afirmado quando o cálculo confirma.
    expect(avisoDaEtiqueta({ alergenos: ['leite'], nutricao: nutricao(false), zero_lactose: true })).toBe('ALÉRGICOS: CONTÉM LEITE. ZERO LACTOSE');
    expect(avisoDaEtiqueta({ alergenos: ['leite'], nutricao: nutricao(false) })).toBe('ALÉRGICOS: CONTÉM LEITE');
    expect(avisoDaEtiqueta({ alergenos: [], nutricao: nutricao(true), zero_lactose: true })).toBe('CONTÉM LACTOSE');
    expect(avisoDaEtiqueta({ alergenos: [], nutricao: nutricao(null), zero_lactose: true })).toBe('');
  });

  it('QR aponta para o lote no domínio da loja, com o código da unidade', () => {
    expect(urlDaEtiqueta('https://loja.com/fidelidade?l=x', 'ABCDEFGHJK', 'A7K9')).toBe('https://loja.com/lote/ABCDEFGHJK?c=A7K9');
    expect(urlDaEtiqueta('https://loja.com/fidelidade', 'ABCDEFGHJK', CODIGO_TESTE)).toBe('https://loja.com/lote/ABCDEFGHJK');
  });

  it('quebra o sabor por palavras', () => {
    expect(quebrarTexto('Ninho com  Nutella', 10, (t) => t.length)).toEqual(['Ninho com', 'Nutella']);
  });

  it('ESC/POS: 48 bytes por linha, preto = 1, e avança para a próxima etiqueta', () => {
    const bits = new Uint8Array(48 * 240).fill(0xff);
    const b = comandosDaEtiqueta(bits, PAPEL_PADRAO);
    expect([...b.slice(0, 8)]).toEqual([0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 48, 0]);
    expect(b[10]).toBe(0xff);
    expect([...b.slice(-2)]).toEqual([0x1d, 0x0c]);
  });

  it('TSPL: medidas do papel e preto = 0', () => {
    const b = comandosDaEtiqueta(new Uint8Array(48 * 240).fill(0xff), { ...PAPEL_PADRAO, linguagem: 'tspl' });
    const texto = String.fromCharCode(...b.slice(0, 120));
    expect(texto).toContain('SIZE 50 mm,30 mm\r\nGAP 2 mm,0 mm\r\n');
    const inicio = texto.indexOf('BITMAP 0,0,48,240,0,') + 'BITMAP 0,0,48,240,0,'.length;
    expect(b.slice(inicio, inicio + 48 * 240).every((x) => x === 0)).toBe(true);
    expect(String.fromCharCode(...b.slice(inicio + 48 * 240))).toBe('\r\nPRINT 1,1\r\n');
  });
});
