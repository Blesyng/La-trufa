import { describe, expect, it } from 'vitest';
import { centavosDaSugestao, dentroDaLista, soSeVazio } from './preenchimento';

describe('preenchimento da IA', () => {
  it('centavos: arredonda e só aceita positivo', () => {
    expect(centavosDaSugestao(45.9)).toBe(46);
    expect(centavosDaSugestao(0.2)).toBeNull();
    expect(centavosDaSugestao(-5)).toBeNull();
    expect(centavosDaSugestao(null)).toBeNull();
    expect(centavosDaSugestao(Number.NaN)).toBeNull();
  });
  it('lista permitida', () => {
    expect(dentroDaLista('kg', ['g', 'kg'])).toBe('kg');
    expect(dentroDaLista('litro', ['g', 'kg'])).toBeNull();
  });
  it('não sobrescreve o que já foi digitado', () => {
    expect(soSeVazio('Brigadeiro', 'Outro')).toBe('Brigadeiro');
    expect(soSeVazio('  ', 'Outro')).toBe('Outro');
    expect(soSeVazio('', null)).toBe('');
  });
});
