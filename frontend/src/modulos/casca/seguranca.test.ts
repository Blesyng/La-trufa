import { describe, expect, it } from 'vitest';
import { caminhoInternoSeguro, lerFromDoEstado } from './seguranca';

describe('caminho de redirecionamento (from)', () => {
  it.each(['/', '/insumos', '/receitas/12?aba=custo#topo'])('aceita o caminho interno %s', (caminho) => {
    expect(caminhoInternoSeguro(caminho)).toBe(caminho);
  });

  it.each([
    ['protocolo relativo //', '//evil.exemplo'],
    ['barra e contrabarra', '/\\evil.exemplo'],
    ['URL absoluta https', 'https://evil.exemplo'],
    ['esquema javascript', 'javascript:alert(1)'],
    ['sem barra inicial', 'insumos'],
    ['contrabarra no meio', '/a\\b'],
    ['quebra de linha', '/a\nb'],
    ['valor que não é texto', 42],
    ['ausente', undefined],
  ])('recusa %s', (_rotulo, valor) => {
    expect(caminhoInternoSeguro(valor)).toBeNull();
  });

  it('lê o from do state só quando é interno', () => {
    expect(lerFromDoEstado({ from: '/equipe' })).toBe('/equipe');
    expect(lerFromDoEstado({ from: '//evil.exemplo' })).toBeNull();
    expect(lerFromDoEstado(null)).toBeNull();
    expect(lerFromDoEstado('texto')).toBeNull();
  });
});
