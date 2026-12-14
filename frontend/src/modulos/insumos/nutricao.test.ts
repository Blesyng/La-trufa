import { describe, expect, it } from 'vitest';
import { CAMPOS_NUTRICAO, nutricaoDosTextos, textosDaNutricao } from './nutricao';

const cheio = (valor: string) => ({ ...textosDaNutricao(null), ...Object.fromEntries(CAMPOS_NUTRICAO.map(([c]) => [c, valor])) });

describe('informação nutricional do ingrediente', () => {
  it('vazio usa a referência; só o peso é aceito', () => {
    expect(nutricaoDosTextos(textosDaNutricao(null))).toEqual({ valor: null, erro: null });
    expect(nutricaoDosTextos({ ...textosDaNutricao(null), peso_unidade_g: '12,5' }).valor).toEqual({ por_100: null, peso_unidade_g: 12.5 });
  });

  it('lê vírgula, aceita lactose em branco e volta igual para a tela', () => {
    const { valor } = nutricaoDosTextos({ ...cheio('4,5'), lactose_g: '' });
    expect(valor?.por_100).toMatchObject({ kcal: 4.5, lactose_g: null });
    expect(textosDaNutricao(valor).kcal).toBe('4,5');
  });

  it('aponta o campo que falta ou está errado', () => {
    expect(nutricaoDosTextos({ ...cheio('1'), fibra_g: '' }).erro).toContain('Fibras');
    expect(nutricaoDosTextos({ ...cheio('1'), kcal: 'abc' }).erro).toContain('energético');
  });
});
