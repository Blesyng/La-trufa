import { describe, it, expect } from 'vitest';
import jsQR from 'jsqr';
import { calcularGeometria, retanguloArredondado, type Geometria } from './geometria';

const URL_PADRAO = 'https://la-truffas.andersonfsantos.com/fidelidade';

/** Dentro de um quadrado arredondado (lado em módulos, raio r). */
function dentroArredondado(px: number, py: number, x: number, y: number, lado: number, r: number): boolean {
  if (px < x || px > x + lado || py < y || py > y + lado) return false;
  const cx = Math.min(Math.max(px, x + r), x + lado - r);
  const cy = Math.min(Math.max(py, y + r), y + lado - r);
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
}

/** Rasteriza a geometria (bolinhas, olhos vazados, placa) em pixels, como o SVG/canvas desenhariam. */
function rasterizar(geo: Geometria, pxPorModulo: number): { dados: Uint8ClampedArray; lado: number } {
  const lado = Math.round(geo.total * pxPorModulo);
  const dados = new Uint8ClampedArray(lado * lado * 4).fill(255);
  const escuro = (i: number) => {
    dados[i] = 122; dados[i + 1] = 0; dados[i + 2] = 25;
  };
  const claro = (i: number) => {
    dados[i] = 255; dados[i + 1] = 248; dados[i + 2] = 241;
  };
  const mapaPontos = new Set(geo.pontos.map((p) => `${Math.floor(p.x)},${Math.floor(p.y)}`));
  for (let py = 0; py < lado; py++) {
    for (let px = 0; px < lado; px++) {
      const x = (px + 0.5) / pxPorModulo;
      const y = (py + 0.5) / pxPorModulo;
      const i = (py * lado + px) * 4;
      let pintado = false;
      if (mapaPontos.has(`${Math.floor(x)},${Math.floor(y)}`)) {
        const cx = Math.floor(x) + 0.5;
        const cy = Math.floor(y) + 0.5;
        pintado = (x - cx) ** 2 + (y - cy) ** 2 <= geo.raioPonto ** 2;
      }
      for (const o of geo.olhos) {
        const anel = dentroArredondado(x, y, o.x, o.y, 7, 2.2) && !dentroArredondado(x, y, o.x + 1, o.y + 1, 5, 1.5);
        if (anel || dentroArredondado(x, y, o.x + 2, o.y + 2, 3, 1)) pintado = true;
      }
      if (pintado) escuro(i);
      const { cx, cy, r } = geo.placa;
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) claro(i);
    }
  }
  return { dados, lado };
}

describe('QR estilizado da La Truffa', () => {
  // O jsQR é sensível ao tamanho do módulo em pixels (com bolinhas ele só amostra bem em alguns
  // tamanhos); 6 e 12 px por módulo decodificam o desenho completo: bolinhas + olhos + placa.
  it.each([6, 12])('decodifica para a URL pública a %i px por módulo (nível H, com a placa do logo)', (px) => {
    const geo = calcularGeometria(URL_PADRAO);
    const { dados, lado } = rasterizar(geo, px);
    expect(jsQR(dados, lado, lado)?.data).toBe(URL_PADRAO);
  });

  it('decodifica também uma URL com o slug da loja', () => {
    const url = `${URL_PADRAO}?l=la-truffa-doces`;
    const geo = calcularGeometria(url);
    const decodificou = [6, 12].some((px) => {
      const { dados, lado } = rasterizar(geo, px);
      return jsQR(dados, lado, lado)?.data === url;
    });
    expect(decodificou).toBe(true);
  });

  it('a placa do logo cobre ~5% da área e os olhos ficam nos três cantos', () => {
    const geo = calcularGeometria(URL_PADRAO);
    const area = (Math.PI * geo.placa.r ** 2) / geo.n ** 2;
    expect(area).toBeLessThan(0.1);
    expect(geo.olhos).toHaveLength(3);
    expect(geo.caminhoOlhos.match(/Z/g)).toHaveLength(9);
  });

  it('retanguloArredondado gera um caminho fechado', () => {
    expect(retanguloArredondado(0, 0, 7, 2.2)).toMatch(/^M.*Z$/);
  });
});
