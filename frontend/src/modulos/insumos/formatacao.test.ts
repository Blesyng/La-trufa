import { describe, it, expect } from 'vitest';
import {
  custoEstimadoTexto,
  custoPorUnidadeParaExibir,
  estimarValorCompraCentavos,
  exibirQuantidadeBase,
  formatarEmbalagem,
} from './formatacao';
import {
  agruparMilhares,
  centavosDoPreco,
  decimalParaMilesimos,
  mascararPreco,
  milesimosDeNumero,
  milesimosParaTexto,
  normalizarDigitosPreco,
  precoParaEnvio,
} from '../../utils/entradaNumerica';
import { reaisDeCentavos } from '../../utils/format';
import { rotuloAlergeno, UNIDADES_POR_FAMILIA, familiaDaUnidade, unidadeBaseDe } from './dominio';

describe('quantidade: texto decimal para milésimos', () => {
  it('vírgula e ponto são o mesmo decimal: 1,5 e 1.5 valem 1500 milésimos', () => {
    expect(decimalParaMilesimos('1,5')).toBe(1500n);
    expect(decimalParaMilesimos('1.5')).toBe(1500n);
  });

  it('inteiro sem decimal e até 3 casas', () => {
    expect(decimalParaMilesimos('2')).toBe(2000n);
    expect(decimalParaMilesimos('0,001')).toBe(1n);
  });

  it('4 casas, texto vazio, letras e negativo são recusados', () => {
    expect(decimalParaMilesimos('1,2345')).toBeNull();
    expect(decimalParaMilesimos('')).toBeNull();
    expect(decimalParaMilesimos('1a')).toBeNull();
    expect(decimalParaMilesimos('-1')).toBeNull();
  });

  it('milhar não existe: 1.500 é lido como 1,5 (decimal), nunca como 1500', () => {
    expect(decimalParaMilesimos('1.500')).toBe(1500n);
  });

  it('número vindo da API (1500, 0.5) volta para milésimos sem float', () => {
    expect(milesimosDeNumero(1500)).toBe(1500000n);
    expect(milesimosDeNumero(0.5)).toBe(500n);
    expect(milesimosDeNumero(Number.NaN)).toBe(0n);
  });

  it('milésimos de volta para texto, sem zeros à direita', () => {
    expect(milesimosParaTexto(1500n, '.')).toBe('1.5');
    expect(milesimosParaTexto(1500n)).toBe('1,5');
    expect(milesimosParaTexto(2000n)).toBe('2');
    expect(milesimosParaTexto(0n)).toBe('0');
  });
});

describe('exibição da quantidade da embalagem e do estoque', () => {
  it('1500 g vira 1,5 kg (exato em kg)', () => {
    expect(exibirQuantidadeBase(1500000n, 'g')).toEqual({ valor: '1,5', unidade: 'kg' });
  });

  it('500 g continua em g', () => {
    expect(exibirQuantidadeBase(500000n, 'g')).toEqual({ valor: '500', unidade: 'g' });
  });

  it('2000 ml vira 2 L; 250 ml fica em ml', () => {
    expect(formatarEmbalagem(2000000n, 'ml')).toBe('2 L');
    expect(formatarEmbalagem(250000n, 'ml')).toBe('250 ml');
  });

  it('unidades ficam em un', () => {
    expect(formatarEmbalagem(12000n, 'un')).toBe('12 un');
  });

  it('1000,5 g não vira kg (não é exato): fica em g', () => {
    expect(exibirQuantidadeBase(1000500n, 'g')).toEqual({ valor: '1000,5', unidade: 'g' });
  });
});

describe('dinheiro: centavos para exibição', () => {
  it('centavos inteiros viram R$ com milhar e duas casas', () => {
    expect(reaisDeCentavos(123456)).toBe('R$ 1.234,56');
    expect(reaisDeCentavos(1250)).toBe('R$ 12,50');
    expect(reaisDeCentavos(0)).toBe('R$ 0,00');
  });

  it('valor inválido vira traço, sem R$ falso', () => {
    expect(reaisDeCentavos(-5)).toBe('—');
    expect(reaisDeCentavos(1.5)).toBe('—');
  });

  it('agrupa milhares só em dígitos', () => {
    expect(agruparMilhares('1234567')).toBe('1.234.567');
    expect(agruparMilhares('123')).toBe('123');
  });
});

describe('custo por unidade base: exibição em reais por unidade', () => {
  it('0.8333 centavos por g vira R$ 0,0083 por g', () => {
    expect(custoPorUnidadeParaExibir('0.8333', 'g')).toBe('R$ 0,0083 por g');
  });

  it('12.5000 centavos por g vira R$ 0,1250 por g', () => {
    expect(custoPorUnidadeParaExibir('12.5000', 'g')).toBe('R$ 0,1250 por g');
  });

  it('arredonda meio para cima na 4ª casa: 0.8350 centavos vira 0,0084', () => {
    expect(custoPorUnidadeParaExibir('0.8350', 'ml')).toBe('R$ 0,0084 por ml');
  });

  it('valor grande ganha separador de milhar: 123456.0000 centavos vira R$ 1.234,5600', () => {
    expect(custoPorUnidadeParaExibir('123456.0000', 'un')).toBe('R$ 1.234,5600 por un');
  });

  it('texto fora do formato de 4 casas vira traço', () => {
    expect(custoPorUnidadeParaExibir('1.5', 'g')).toBe('—');
    expect(custoPorUnidadeParaExibir('abc', 'g')).toBe('—');
  });
});

describe('prévia do custo (mesma fórmula do servidor, só estimativa)', () => {
  it('1250 centavos em 1,5 kg (1500 g) dá 0.8333 centavos por g, como no backend', () => {
    expect(custoEstimadoTexto(1250n, 1500000n)).toBe('0.8333');
  });

  it('2000 ml a R$ 20,00 dá 1.0000 centavo por ml, como no backend', () => {
    expect(custoEstimadoTexto(2000n, 2000000n)).toBe('1.0000');
  });
});

describe('máscara de preço', () => {
  it('digitos viram o preço: 1250 é 12,50; 5 é 0,05; 123456 é 1.234,56', () => {
    expect(mascararPreco('1250')).toBe('12,50');
    expect(mascararPreco('5')).toBe('0,05');
    expect(mascararPreco('123456')).toBe('1.234,56');
  });

  it('vazio fica vazio e zero fica 0,00', () => {
    expect(mascararPreco('')).toBe('');
    expect(mascararPreco('0')).toBe('0,00');
  });

  it('normalização tira tudo que não é dígito e zeros à esquerda', () => {
    expect(normalizarDigitosPreco('R$ 0012,5')).toBe('125');
    expect(normalizarDigitosPreco('0')).toBe('0');
  });

  it('o que vai para a API é texto sem milhar: 123456 vira "1234,56"', () => {
    expect(precoParaEnvio('123456')).toBe('1234,56');
    expect(precoParaEnvio('1250')).toBe('12,50');
    expect(precoParaEnvio('5')).toBe('0,05');
    expect(precoParaEnvio('0')).toBe('0,00');
  });

  it('centavos BigInt do preço digitado; vazio é zero', () => {
    expect(centavosDoPreco('1250')).toBe(1250n);
    expect(centavosDoPreco('')).toBe(0n);
  });
});

describe('domínio: famílias e alérgenos', () => {
  it('massa, volume e contagem não se misturam', () => {
    expect(UNIDADES_POR_FAMILIA.massa).toEqual(['g', 'kg']);
    expect(UNIDADES_POR_FAMILIA.volume).toEqual(['ml', 'L']);
    expect(UNIDADES_POR_FAMILIA.contagem).toEqual(['un']);
    expect(familiaDaUnidade('kg')).toBe('massa');
    expect(familiaDaUnidade('L')).toBe('volume');
    expect(unidadeBaseDe('kg')).toBe('g');
    expect(unidadeBaseDe('L')).toBe('ml');
  });

  it('alérgeno conhecido vira texto legível; chave desconhecida aparece como veio', () => {
    expect(rotuloAlergeno('gluten')).toBe('Glúten');
    expect(rotuloAlergeno('castanhas')).toBe('Castanhas');
    expect(rotuloAlergeno('peixe')).toBe('peixe');
  });
});

describe('estimativa de valor da compra em centavos inteiros', () => {
  it('2 embalagens de 1,5 kg a R$ 12,50 dão exatamente 2500 centavos', () => {
    expect(estimarValorCompraCentavos(1250n, 1_500_000n, 3_000_000n)).toBe(2500);
  });

  it('arredonda meio para cima sem float: 1/3 de R$ 10,00 dá 333 centavos; 2/3 dão 667 centavos', () => {
    expect(estimarValorCompraCentavos(1000n, 3000n, 1000n)).toBe(333);
    expect(estimarValorCompraCentavos(1000n, 3000n, 2000n)).toBe(667);
  });

  it('retorna 0 para preço ou quantidade não positiva', () => {
    expect(estimarValorCompraCentavos(0n, 1000n, 1000n)).toBe(0);
    expect(estimarValorCompraCentavos(1000n, 1000n, 0n)).toBe(0);
  });
});
