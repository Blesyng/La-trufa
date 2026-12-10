import { describe, it, expect } from 'vitest';
import {
  SABORES_POPULARES,
  filtrarSugestoesSabor,
  nomeLimpoDeSabor,
  normalizarTextoSabor,
  sugerirNomePorIngredientes,
} from './sugestoesSabor';

describe('sugestoesSabor', () => {
  it('tira o sufixo "(receita base)" do nome sugerido, sem mexer no resto', () => {
    expect(nomeLimpoDeSabor('Dindin de maracujá (receita base)')).toBe('Dindin de maracujá');
    expect(nomeLimpoDeSabor('Trufa (Receita Base) ')).toBe('Trufa');
    expect(nomeLimpoDeSabor('Torta (limão)')).toBe('Torta (limão)');
    expect(filtrarSugestoesSabor('', ['Dindin de Ninho (receita base)'], 3)[0]).toBe('Dindin de Ninho');
  });

  it('normaliza removendo acentos, espaços extras e maiúsculas', () => {
    expect(normalizarTextoSabor('  Maracujá   Cremoso  ')).toBe('maracuja cremoso');
    expect(normalizarTextoSabor('PAÇOCA')).toBe('pacoca');
  });

  it('filtra sugestões sem diferenciar acentos nem maiúsculas', () => {
    expect(filtrarSugestoesSabor('maracuja')).toContain('Maracujá');
    expect(filtrarSugestoesSabor('PACOCA')).toContain('Paçoca');
    expect(filtrarSugestoesSabor('prestigio')).toContain('Prestígio');
    expect(filtrarSugestoesSabor('limao')).toEqual(expect.arrayContaining(['Limão Siciliano', 'Torta de Limão']));
  });

  it('encontra sabor quando a pessoa digita palavras-chave sem preposição', () => {
    const resultado = filtrarSugestoesSabor('ninho nutella');
    expect(resultado[0]).toBe('Ninho com Nutella');
  });

  it('combina extras e catálogo curado sem duplicatas (ignorando caixa e acento)', () => {
    const lista = filtrarSugestoesSabor('', ['Dindin de Ninho', 'maracuja', 'OREO', '  '], 30);
    expect(lista[0]).toBe('Dindin de Ninho');
    expect(lista.filter((item) => normalizarTextoSabor(item) === 'maracuja')).toHaveLength(1);
    expect(lista.filter((item) => normalizarTextoSabor(item) === 'oreo')).toHaveLength(1);
    expect(lista.length).toBe(SABORES_POPULARES.length + 1);
  });

  it('respeita o limite informado', () => {
    expect(filtrarSugestoesSabor('', [], 4)).toHaveLength(4);
    expect(filtrarSugestoesSabor('a', [], 0)).toEqual([]);
  });

  it('sugerirNomePorIngredientes monta nome natural ignorando ingredientes base', () => {
    expect(
      sugerirNomePorIngredientes(
        ['Leite integral', 'Leite condensado', 'Leite em pó Ninho', 'Nutella'],
        'Dindins — Especiais',
      ),
    ).toBe('Dindin de Ninho com Nutella');
  });

  it('sugerirNomePorIngredientes ignora todos os ingredientes base e embalagens', () => {
    expect(
      sugerirNomePorIngredientes(
        [
          'Leite',
          'Leite condensado',
          'Creme de leite',
          'Açúcar refinado',
          'Água filtrada',
          'Liga neutra',
          'Emulsificante',
          'Saquinho para dindin',
          'Palito',
          'Adesivo',
          'Etiqueta',
          'Embalagem plástica',
          'Caixa para 6 unidades',
        ],
        'Dindins — Tradicionais',
      ),
    ).toBe('');
  });

  it('sugerirNomePorIngredientes limpa prefixos/sufixos, deduplica e limita a 2 sabores', () => {
    expect(
      sugerirNomePorIngredientes(
        ['Leite UHT', 'Polpa de maracujá', 'Saquinho para dindin'],
        'Dindins — Tradicionais',
      ),
    ).toBe('Dindin de Maracujá');

    expect(
      sugerirNomePorIngredientes(['Morango fresco', 'Geleia de morango', 'Creme de leite'], 'Trufas e bombons'),
    ).toBe('Trufa de Morango');

    expect(
      sugerirNomePorIngredientes(['Biscoito Oreo 90g', 'Pasta de pistache', 'Paçoca rolha'], 'Dindin'),
    ).toBe('Dindin de Oreo com Pistache');
  });

  it('sugerirNomePorIngredientes funciona sem categoria e evita prefixo repetido', () => {
    expect(sugerirNomePorIngredientes(['Leite Ninho', 'Morango'])).toBe('Ninho com Morango');
    expect(sugerirNomePorIngredientes(['Leite condensado', 'Coco ralado'], 'Outros')).toBe('Coco');
    expect(sugerirNomePorIngredientes(['Brigadeiro'], 'Brigadeiro')).toBe('Brigadeiro');
  });
});
