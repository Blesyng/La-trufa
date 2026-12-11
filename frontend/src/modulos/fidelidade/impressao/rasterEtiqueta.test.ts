import { describe, expect, it } from 'vitest';
import { bitsParaEscPos, rgbaParaBits } from './rasterEtiqueta';

describe('rasterização da etiqueta', () => {
  it('converte preto em bit 1 e branco/transparente em 0, 8 pontos por byte', () => {
    const rgba = new Uint8ClampedArray(9 * 4);
    for (let x = 0; x < 9; x++) rgba.set(x === 0 || x === 8 ? [0, 0, 0, 255] : x === 3 ? [0, 0, 0, 0] : [255, 255, 255, 255], x * 4);
    const bits = rgbaParaBits(rgba, 9, 1);
    expect(bits.length).toBe(2);
    expect(bits[0]).toBe(0b10000000);
    expect(bits[1]).toBe(0b10000000);
  });

  it('GS v 0 respeita a largura: 384 pontos = 48 bytes por linha, 576 = 72', () => {
    for (const [largura, bytes] of [[384, 48], [576, 72]] as const) {
      const altura = 300;
      const saida = bitsParaEscPos(new Uint8Array(bytes * altura), largura, altura);
      expect([...saida.slice(0, 4)]).toEqual([0x1d, 0x76, 0x30, 0x00]);
      expect(saida[4] + saida[5] * 256).toBe(bytes);
      // 300 linhas em faixas de 128: 128 + 128 + 44, cada uma com cabeçalho de 8 bytes.
      expect(saida.length).toBe(300 * bytes + 3 * 8);
      expect(saida[6] + saida[7] * 256).toBe(128);
    }
  });
});
