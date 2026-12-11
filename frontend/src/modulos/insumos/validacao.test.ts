import { describe, it, expect } from 'vitest';
import { validarInsumo, type CamposInsumo } from './validacao';

const VALIDOS: CamposInsumo = {
  nome: '  Farinha de trigo  ',
  tipo: 'ingrediente',
  quantidadeAtual: '',
  quantidadeEmbalagem: '1,5',
  unidadeEmbalagem: 'kg',
  precoDigitos: '1250',
  alergenos: ['gluten', 'leite', 'leite'],
  quantidadeEstoque: '500',
  unidadeEstoque: 'g',
};

describe('validarInsumo: regras iguais às do servidor', () => {
  it('campos válidos geram o corpo com nome aparado, preço em texto e alérgenos na ordem da lista', () => {
    const { erros, corpo } = validarInsumo(VALIDOS, { edicao: false });
    expect(erros).toEqual({});
    expect(corpo).toEqual({
      nome: 'Farinha de trigo',
      tipo: 'ingrediente',
      embalagem: { quantidade: '1.5', unidade: 'kg' },
      preco: '12,50',
      alergenos: ['leite', 'gluten'],
      estoque_minimo: { quantidade: '500', unidade: 'g' },
    });
  });

  it('nome só com espaços é recusado', () => {
    const { erros, corpo } = validarInsumo({ ...VALIDOS, nome: '   ' }, { edicao: false });
    expect(erros.nome).toBeDefined();
    expect(corpo).toBeNull();
  });

  it('nome de exatamente 120 caracteres passa; 121 não', () => {
    expect(validarInsumo({ ...VALIDOS, nome: 'a'.repeat(120) }, { edicao: false }).erros.nome).toBeUndefined();
    expect(validarInsumo({ ...VALIDOS, nome: 'a'.repeat(121) }, { edicao: false }).erros.nome).toBeDefined();
  });

  it('quantidade acima do limite numeric(14,3) na base é recusada (11 dígitos em kg)', () => {
    const { erros } = validarInsumo({ ...VALIDOS, quantidadeEmbalagem: '99999999999' }, { edicao: false });
    expect(erros.quantidade).toBeDefined();
  });

  it('estoque mínimo de zero é válido na criação (equivale a não definir)', () => {
    const { erros, corpo } = validarInsumo({ ...VALIDOS, quantidadeEstoque: '0' }, { edicao: false });
    expect(erros.estoque).toBeUndefined();
    expect(corpo?.estoque_minimo).toEqual({ quantidade: '0', unidade: 'g' });
  });

  it('estoque vazio na criação não entra no corpo', () => {
    const { corpo } = validarInsumo({ ...VALIDOS, quantidadeEstoque: '' }, { edicao: false });
    expect(corpo).not.toHaveProperty('estoque_minimo');
  });

  it('estoque vazio na edição vira 0 (limpa o mínimo)', () => {
    const { corpo } = validarInsumo({ ...VALIDOS, quantidadeEstoque: '' }, { edicao: true });
    expect(corpo?.estoque_minimo).toEqual({ quantidade: '0', unidade: 'g' });
  });

  it('estoque com unidade de outra família é recusado (defesa; a tela não oferece)', () => {
    const { erros, corpo } = validarInsumo({ ...VALIDOS, unidadeEstoque: 'ml' }, { edicao: false });
    expect(erros.estoque).toBeDefined();
    expect(corpo).toBeNull();
  });

  it('erros de vários campos voltam juntos, na mesma passada', () => {
    const { erros, corpo } = validarInsumo(
      { ...VALIDOS, nome: '', quantidadeEmbalagem: '', precoDigitos: '' },
      { edicao: false }
    );
    expect(Object.keys(erros).sort()).toEqual(['nome', 'preco', 'quantidade']);
    expect(corpo).toBeNull();
  });

  it('alérgeno fora da lista não entra no corpo (a tela só oferece a lista fechada)', () => {
    const { corpo } = validarInsumo({ ...VALIDOS, alergenos: ['peixe', 'ovos'] }, { edicao: false });
    expect(corpo?.alergenos).toEqual(['ovos']);
  });

  it('o corpo nunca leva preço ou quantidade como número', () => {
    const { corpo } = validarInsumo(VALIDOS, { edicao: false });
    expect(typeof corpo?.preco).toBe('string');
    expect(typeof corpo?.embalagem.quantidade).toBe('string');
    expect(typeof corpo?.estoque_minimo?.quantidade).toBe('string');
  });

  it('utensílio com lançamento financeiro envia registrar_financeiro, data_compra e valor_compra_centavos (e zera alérgenos)', () => {
    const { erros, corpo } = validarInsumo(
      {
        ...VALIDOS,
        tipo: 'utensilio',
        quantidadeEmbalagem: '1',
        unidadeEmbalagem: 'un',
        unidadeEstoque: 'un',
        quantidadeEstoque: '',
        precoDigitos: '2800',
        registrarFinanceiro: true,
        dataCompra: '2026-11-10',
        valorCompraCentavos: 5600,
      },
      { edicao: false }
    );
    expect(erros).toEqual({});
    expect(corpo).toEqual({
      nome: 'Farinha de trigo',
      tipo: 'utensilio',
      embalagem: { quantidade: '1', unidade: 'un' },
      preco: '28,00',
      alergenos: [],
      registrar_financeiro: true,
      data_compra: '2026-11-10',
      valor_compra_centavos: 5600,
    });
  });

  it('lançamento financeiro exige data válida e valor maior que zero', () => {
    const { erros, corpo } = validarInsumo(
      {
        ...VALIDOS,
        registrarFinanceiro: true,
        dataCompra: '',
        valorCompraCentavos: 0,
      },
      { edicao: false }
    );
    expect(erros.dataCompra).toBeDefined();
    expect(erros.valorCompra).toBeDefined();
    expect(corpo).toBeNull();
  });
});

import { validarInsumo as validar } from './validacao';
import { pareceMilharAmbiguo, MSG_MILHAR_AMBIGUO } from '../../utils/entradaNumerica';

describe('ambiguidade de milhar (R-016)', () => {
  it('"1.500" e "12.000" são ambíguos; decimais comuns não são', () => {
    expect(pareceMilharAmbiguo('1.500')).toBe(true);
    expect(pareceMilharAmbiguo('12.000')).toBe(true);
    expect(pareceMilharAmbiguo('1,500')).toBe(false);
    expect(pareceMilharAmbiguo('1.5')).toBe(false);
    expect(pareceMilharAmbiguo('1500')).toBe(false);
    expect(pareceMilharAmbiguo('0.25')).toBe(false);
  });

  it('a quantidade da embalagem ambígua é recusada com a mensagem clara', () => {
    const r = validar(
      { nome: 'Chocolate', tipo: 'ingrediente', quantidadeAtual: '', quantidadeEmbalagem: '1.500', unidadeEmbalagem: 'g', precoDigitos: '1250', alergenos: [], quantidadeEstoque: '', unidadeEstoque: 'g' },
      { edicao: false },
    );
    expect(r.erros.quantidade).toBe(MSG_MILHAR_AMBIGUO);
    expect(r.corpo).toBeNull();
  });

  it('o estoque mínimo ambíguo também é recusado', () => {
    const r = validar(
      { nome: 'Chocolate', tipo: 'ingrediente', quantidadeAtual: '', quantidadeEmbalagem: '1', unidadeEmbalagem: 'kg', precoDigitos: '1250', alergenos: [], quantidadeEstoque: '2.000', unidadeEstoque: 'g' },
      { edicao: false },
    );
    expect(r.erros.estoque).toBe(MSG_MILHAR_AMBIGUO);
  });
});
