const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const m = require('../../utils/money.js');

describe('paraCentavos', () => {
  test('aceita texto em formato brasileiro e decimal com ponto', () => {
    assert.equal(m.paraCentavos('R$ 12,34'), 1234);
    assert.equal(m.paraCentavos('12.34'), 1234);
    assert.equal(m.paraCentavos('12,34'), 1234);
    assert.equal(m.paraCentavos('R$12,34'), 1234);
  });

  test('aceita número e não acumula erro de ponto flutuante', () => {
    assert.equal(m.paraCentavos(12.34), 1234);
    assert.equal(m.paraCentavos(0.1 + 0.2), 30);
    assert.equal(m.paraCentavos(0.1), 10);
  });

  test('separa milhar e decimal nos dois sentidos', () => {
    assert.equal(m.paraCentavos('1.234,56'), 123456);
    assert.equal(m.paraCentavos('1,234.56'), 123456);
    assert.equal(m.paraCentavos('1.234.567'), 123456700);
    assert.equal(m.paraCentavos('R$ 1.000,00'), 100000);
  });

  test('aceita valor sem parte inteira e zero', () => {
    assert.equal(m.paraCentavos(',50'), 50);
    assert.equal(m.paraCentavos('0'), 0);
    assert.equal(m.paraCentavos('0,00'), 0);
  });

  test('valores negativos em sinal, traço unicode e parênteses', () => {
    assert.equal(m.paraCentavos('-R$ 12,34'), -1234);
    assert.equal(m.paraCentavos('R$ -12,34'), -1234);
    assert.equal(m.paraCentavos('−12,34'), -1234);
    assert.equal(m.paraCentavos('(12,34)'), -1234);
    assert.equal(m.paraCentavos(-12.34), -1234);
  });

  test('arredonda meio centavo para cima em módulo (1,005 vira 1,01)', () => {
    assert.equal(m.paraCentavos(1.005), 101);
    assert.equal(m.paraCentavos('1,005'), 101);
    assert.equal(m.paraCentavos('0,005'), 1);
    assert.equal(m.paraCentavos('0,125'), 13);
    assert.equal(m.paraCentavos('0,135'), 14);
    assert.equal(m.paraCentavos(-0.005), -1);
  });

  test('entrada inválida lança TypeError', () => {
    for (const ruim of ['abc', '', 'R$', '1.2.3', '1,2,3', '1,234.5.6', NaN, Infinity, null, undefined, {}, []]) {
      assert.throws(() => m.paraCentavos(ruim), TypeError, `deveria recusar ${String(ruim)}`);
    }
  });
});

describe('formatarCentavos', () => {
  test('formata no padrão brasileiro', () => {
    assert.equal(m.formatarCentavos(1234), 'R$ 12,34');
    assert.equal(m.formatarCentavos(0), 'R$ 0,00');
    assert.equal(m.formatarCentavos(5), 'R$ 0,05');
    assert.equal(m.formatarCentavos(100000), 'R$ 1.000,00');
    assert.equal(m.formatarCentavos(123456789), 'R$ 1.234.567,89');
  });

  test('negativo com sinal antes do R$', () => {
    assert.equal(m.formatarCentavos(-1234), '-R$ 12,34');
  });

  test('recusa valor que não é centavo inteiro', () => {
    assert.throws(() => m.formatarCentavos(12.5), TypeError);
    assert.throws(() => m.formatarCentavos('1234'), TypeError);
  });
});

describe('somarCentavos', () => {
  test('soma exata de centavos', () => {
    assert.equal(m.somarCentavos(10, 20), 30);
    assert.equal(m.somarCentavos(), 0);
    assert.equal(m.somarCentavos(1, 2, -3), 0);
  });

  test('recusa valor fracionado', () => {
    assert.throws(() => m.somarCentavos(0.5, 10), TypeError);
  });
});

describe('multiplicarCentavos', () => {
  test('preço unitário vezes quantidade inteira', () => {
    assert.equal(m.multiplicarCentavos(1999, 3), 5997);
  });

  test('quantidade fracionada com arredondamento único (499,5 vira 500)', () => {
    assert.equal(m.multiplicarCentavos(333, 1.5), 500);
    assert.equal(m.multiplicarCentavos(333, '1,5'), 500);
    assert.equal(m.multiplicarCentavos(1000, 0.333), 333);
  });

  test('negativo arredonda meio para longe de zero', () => {
    assert.equal(m.multiplicarCentavos(-333, 1.5), -500);
  });

  test('zero e entrada inválida', () => {
    assert.equal(m.multiplicarCentavos(999, 0), 0);
    assert.throws(() => m.multiplicarCentavos(9.99, 2), TypeError);
    assert.throws(() => m.multiplicarCentavos(999, 'x'), TypeError);
  });
});

describe('aplicarPercentual', () => {
  test('calcula a parcela do percentual sobre centavos', () => {
    assert.equal(m.aplicarPercentual(1000, 10), 100);
    assert.equal(m.aplicarPercentual(0, 10), 0);
    assert.equal(m.aplicarPercentual(1000, '7,5'), 75);
  });

  test('arredondamento único: 999 a 10% vira 100 e 1 a 50% vira 1', () => {
    assert.equal(m.aplicarPercentual(999, 10), 100);
    assert.equal(m.aplicarPercentual(1, 50), 1);
    assert.equal(m.aplicarPercentual(-1, 50), -1);
  });

  test('recusa centavos fracionados e percentual inválido', () => {
    assert.throws(() => m.aplicarPercentual(10.5, 10), TypeError);
    assert.throws(() => m.aplicarPercentual(1000, 'dez'), TypeError);
  });
});

describe('arredondarPrecoRedondo', () => {
  test('múltiplo de 50 centavos por padrão, meio para cima', () => {
    assert.equal(m.arredondarPrecoRedondo(1234), 1250);
    assert.equal(m.arredondarPrecoRedondo(1224), 1200);
    assert.equal(m.arredondarPrecoRedondo(1225), 1250);
    assert.equal(m.arredondarPrecoRedondo(1250), 1250);
    assert.equal(m.arredondarPrecoRedondo(-1225), -1250);
  });

  test('aceita outro passo', () => {
    assert.equal(m.arredondarPrecoRedondo(1234, 100), 1200);
  });

  test('recusa passo não positivo e entrada inválida', () => {
    assert.throws(() => m.arredondarPrecoRedondo(1234, 0), RangeError);
    assert.throws(() => m.arredondarPrecoRedondo(12.34), TypeError);
  });
});

describe('ratearEmCentavos', () => {
  test('rateio igual de 10 reais em 3 partes fecha em 10 reais, sobra vai para o primeiro', () => {
    const partes = m.ratearEmCentavos([10, 10, 10], 10);
    assert.deepEqual(partes, [3.34, 3.33, 3.33]);
    assert.equal(m.somarCentavos(...partes.map(m.paraCentavos)), m.paraCentavos(10));
  });

  test('rateio proporcional com resultado exato', () => {
    assert.deepEqual(m.ratearEmCentavos([30, 70], 50), [15, 35]);
  });

  test('empate de resto vai para o item de menor índice', () => {
    assert.deepEqual(m.ratearEmCentavos([0.01, 0.01], 0.01), [0.01, 0]);
  });

  test('base toda zerada distribui sem dividir por zero', () => {
    assert.deepEqual(m.ratearEmCentavos([0, 0, 0], 0.01), [0.01, 0, 0]);
  });

  test('total negativo mantém o sinal', () => {
    assert.deepEqual(m.ratearEmCentavos([10, 10], -1), [-0.5, -0.5]);
  });

  test('lista vazia só aceita total zero', () => {
    assert.deepEqual(m.ratearEmCentavos([], 0), []);
    assert.throws(() => m.ratearEmCentavos([], 1), RangeError);
  });

  test('recusa base negativa e valor inválido', () => {
    assert.throws(() => m.ratearEmCentavos([10, -5], 5), RangeError);
    assert.throws(() => m.ratearEmCentavos([10, 'x'], 5), TypeError);
  });
});

describe('compatibilidade com a API antiga (reais, nunca lança)', () => {
  test('round2 fecha em centavos e devolve reais', () => {
    assert.equal(m.round2('1.005'), 1.01);
    assert.equal(m.round2('12,345'), 12.35);
    assert.equal(m.round2('abc'), 0);
  });

  test('floor2 arredonda para baixo, inclusive negativo', () => {
    assert.equal(m.floor2('12,349'), 12.34);
    assert.equal(m.floor2(0.29999999999999993), 0.3);
    assert.equal(m.floor2(-12.341), -12.35);
    assert.equal(m.floor2(null), 0);
  });

  test('num devolve número de dinheiro ou 0', () => {
    assert.equal(m.num('12,5'), 12.5);
    assert.equal(m.num('50.00'), 50);
    assert.equal(m.num('x'), 0);
  });

  test('paraReais converte centavos em reais', () => {
    assert.equal(m.paraReais(1234), 12.34);
    assert.equal(m.paraReais(0), 0);
  });
});
