'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const racional = require('./racional');
const canais = require('./canais');
const motor = require('./index');
const { custoReceita } = require('./custo');

const cu = (n, d = 1) => racional.criar(BigInt(n), BigInt(d));
// margem 30% sobre o preço, pagamento 2%, 99 com comissão 23% (exemplo de teste).
const CONFIG = { margemDesejadaBp: 3000, taxaPagamentoBp: 200, comissao99Bp: 2300 };

describe('preço sugerido no WhatsApp', () => {
  test('CU 100, margem 30%, pagamento 2%: 100 / 0,68 = 147,06 -> 148 (sempre para cima)', () => {
    assert.equal(canais.precoSugeridoWhatsapp(cu(100), CONFIG), 148);
  });
  test('entrega própria de R$ 5,00 por pedido de 10 unidades soma 50 centavos por unidade ao custo', () => {
    // (100 + 50) / 0,68 = 220,59 -> 221
    assert.equal(canais.precoSugeridoWhatsapp(cu(100), { ...CONFIG, entregaPropriaCentavos: 500, unidadesPorPedido: 10 }), 221);
  });
  test('valor exato em centavos não sobe um centavo à toa: CU 68 / 0,68 = 100', () => {
    assert.equal(canais.precoSugeridoWhatsapp(cu(68), CONFIG), 100);
  });
  test('pagamento + margem >= 100% é erro, nunca preço absurdo', () => {
    assert.throws(() => canais.precoSugeridoWhatsapp(cu(100), { margemDesejadaBp: 9800, taxaPagamentoBp: 200 }), RangeError);
  });
});

describe('lucro e margem no WhatsApp', () => {
  test('preço 148, CU 100: 148 x 0,98 - 100 = 45,04 -> lucro 45 e margem 30,43%', () => {
    const r = canais.precificarCanais({ custoUnitario: cu(100), config: CONFIG, precoWhatsapp: 148 });
    assert.equal(r.whatsapp.lucroCentavos, 45);
    assert.equal(r.whatsapp.margemPercentual, 30.43);
    assert.equal(r.whatsapp.aviso, null);
  });
  test('o preço sugerido sempre entrega pelo menos a margem desejada', () => {
    for (const custo of [37, 100, 206, 333, 1234]) {
      const r = canais.precificarCanais({ custoUnitario: cu(custo), config: CONFIG });
      assert.ok(r.whatsapp.margemPercentual >= 30, `margem ${r.whatsapp.margemPercentual} para CU ${custo}`);
    }
  });
  test('preço abaixo do custo: lucro negativo e aviso de prejuízo', () => {
    const r = canais.precificarCanais({ custoUnitario: cu(100), config: CONFIG, precoWhatsapp: 90 });
    assert.equal(r.whatsapp.lucroCentavos, -12); // 90 x 0,98 = 88,2 - 100 = -11,8
    assert.equal(r.whatsapp.aviso, 'prejuizo');
  });
});

describe('preço sugerido na 99 (mesmo lucro por unidade do WhatsApp)', () => {
  test('CU 100: lucro alvo 45,04; (45,04 + 100) / 0,77 = 188,36 -> 189', () => {
    assert.equal(canais.precoSugerido99(cu(100), CONFIG), 189);
  });
  test('o lucro na 99 no preço sugerido nunca fica abaixo do lucro do WhatsApp', () => {
    for (const custo of [37, 100, 206, 333, 1234]) {
      const sw = canais.precoSugeridoWhatsapp(cu(custo), CONFIG);
      const s99 = canais.precoSugerido99(cu(custo), CONFIG);
      const lw = canais.lucroWhatsappExato(sw, cu(custo), CONFIG);
      const l99 = canais.lucro99Exato(s99, cu(custo), CONFIG);
      assert.ok(racional.compara(l99, lw) >= 0, `CU ${custo}`);
      // e a folga é menor que um centavo de preço (x 0,77 de retenção)
      assert.ok(racional.compara(racional.subtrai(l99, lw), cu(1)) < 0);
    }
  });
  test('taxa fixa por pedido (R$ 1,00 em pedido de 1 unidade) soma 100 centavos ao preço necessário', () => {
    const base = canais.precoSugerido99(cu(100), CONFIG);
    const comFixa = canais.precoSugerido99(cu(100), { ...CONFIG, taxaFixa99Centavos: 100 });
    // (45,04 + 100 + 100) / 0,77 = 318,23 -> 319
    assert.equal(comFixa, 319);
    assert.ok(comFixa > base);
  });
  test('comissão e pagamento online incidem depois do cupom: 0,95 x (1 - 26,5%) = 69,825% fica com a loja', () => {
    // (45,04 + 100) / 0,69825 = 207,72 -> 208
    const config = { ...CONFIG, taxaPagamentoOnline99Bp: 350, cupom99Bp: 500 };
    assert.equal(canais.precoSugerido99(cu(100), config), 208);
  });
  test('sem taxas da 99 o preço sugerido na 99 é igual ao do WhatsApp', () => {
    const config = { margemDesejadaBp: 3000, taxaPagamentoBp: 0 };
    assert.equal(canais.precoSugerido99(cu(100), config), canais.precoSugeridoWhatsapp(cu(100), config));
  });
  test('taxas da 99 de 100% ou mais é erro', () => {
    assert.throws(() => canais.precoSugerido99(cu(100), { comissao99Bp: 6000, cupom99Bp: 4000 }), RangeError);
  });
});

describe('lucro e margem na 99, com aviso', () => {
  test('mesmo preço do WhatsApp (R$ 1,48) na 99: 148 x 0,77 - 100 = 13,96 -> lucro 14, margem 9,43%, aviso de margem baixa', () => {
    const r = canais.precificarCanais({ custoUnitario: cu(100), config: CONFIG, precoWhatsapp: 148, preco99: 148 });
    assert.equal(r.food99.lucroCentavos, 14);
    assert.equal(r.food99.margemPercentual, 9.43);
    assert.equal(r.food99.aviso, 'margem_baixa');
  });
  test('preço na 99 que deixa lucro zero ou negativo: aviso de prejuízo', () => {
    const r = canais.precificarCanais({ custoUnitario: cu(100), config: CONFIG, preco99: 129 });
    assert.ok(r.food99.lucroCentavos <= 0);
    assert.equal(r.food99.aviso, 'prejuizo');
  });
  test('sem preço praticado usa o sugerido (189) e a margem fica acima de 10%', () => {
    const r = canais.precificarCanais({ custoUnitario: cu(100), config: CONFIG });
    assert.equal(r.food99.precoCentavos, 189);
    assert.equal(r.food99.precoSugeridoCentavos, 189);
    assert.equal(r.food99.aviso, null);
  });
  test('taxa fixa pesa na conta: com R$ 1,00 fixo e preço 189, o lucro cai 100 centavos', () => {
    const sem = canais.precificarCanais({ custoUnitario: cu(100), config: CONFIG, preco99: 189 });
    const com = canais.precificarCanais({ custoUnitario: cu(100), config: { ...CONFIG, taxaFixa99Centavos: 100 }, preco99: 189 });
    assert.equal(sem.food99.lucroCentavos - com.food99.lucroCentavos, 100);
  });
  test('preço zero: margem null (não existe) e lucro igual a menos o custo', () => {
    const r = canais.precificarCanais({ custoUnitario: cu(100), config: CONFIG, preco99: 0 });
    assert.equal(r.food99.margemPercentual, null);
    assert.equal(r.food99.lucroCentavos, -100);
  });
});

describe('custo por unidade com embalagem por unidade e indireto (cadeia completa)', () => {
  // Dindin de Ninho rende 20. Leite condensado 395 g a R$ 6,00 (usa tudo = 600), Ninho 400 g a R$ 24,00
  // (usa 100 g = 600), saquinho R$ 0,10 e palito R$ 0,05 POR UNIDADE produzida.
  const itens = [
    { nome: 'Leite condensado', precoEmbalagemCentavos: 600, tamanhoEmbalagemBase: 395, quantidadeUsada: 395, unidadeUsada: 'g', unidadeBase: 'g' },
    { nome: 'Leite Ninho', precoEmbalagemCentavos: 2400, tamanhoEmbalagemBase: 400, quantidadeUsada: 100, unidadeUsada: 'g', unidadeBase: 'g' },
    { nome: 'Saquinho', precoEmbalagemCentavos: 1000, tamanhoEmbalagemBase: 100, quantidadeUsada: 1, unidadeUsada: 'un', unidadeBase: 'un', porUnidade: true },
    { nome: 'Palito', precoEmbalagemCentavos: 500, tamanhoEmbalagemBase: 100, quantidadeUsada: 1, unidadeUsada: 'un', unidadeBase: 'un', porUnidade: true },
  ];
  test('embalagem por unidade vezes o rendimento: (10 + 5) x 20 = 300 centavos no lote', () => {
    const r = custoReceita(itens, { rendimento: 20 });
    assert.equal(racional.fracao(r.embalagem), '300/1');
    assert.equal(r.itens.length, 2);
    assert.equal(r.itensEmbalagem.length, 2);
    assert.equal(racional.fracao(r.totalInsumos), '1500/1'); // 600 + 600 + 300
  });
  test('MO 30 min a R$ 20/h = 1000, indireto 10% sobre (1500 + 1000): total 2750, CU 137,5 centavos', () => {
    const { cu: custo } = motor.custoExatoReceita({
      insumos: itens, rendimento: 20, horas: 0, minutos: 30, valorHoraCentavos: 2000, indiretosPercentual: 10,
    });
    assert.equal(racional.fracao(custo), '275/2');
  });
  test('encadeia com os canais: CU 137,5, margem 30%, pagamento 2% -> 137,5 / 0,68 = 202,2 -> 203', () => {
    const { cu: custo } = motor.custoExatoReceita({
      insumos: itens, rendimento: 20, minutos: 30, valorHoraCentavos: 2000, indiretosPercentual: 10,
    });
    assert.equal(motor.precoSugeridoWhatsapp(custo, CONFIG), 203);
  });
});

describe('sugerido na 99 iguala o lucro do preço PRATICADO no WhatsApp', () => {
  test('CU 262, WhatsApp praticado 600, pagamento 2%, entrega 500/10 un, comissão 23%: lucro 99 == lucro WhatsApp (±1 centavo)', () => {
    const config = { margemDesejadaBp: 3000, taxaPagamentoBp: 200, entregaPropriaCentavos: 500, unidadesPorPedido: 10, comissao99Bp: 2300 };
    const custo = cu(262);
    const lw = canais.lucroWhatsappExato(600, custo, config); // 588 - 50 - 262 = 276
    assert.equal(racional.fracao(lw), '276/1');
    const s99 = canais.precoSugerido99(custo, config, 600);
    assert.equal(s99, 699); // (276 + 262) / 0,77 = 698,70 -> 699
    const l99 = canais.lucro99Exato(s99, custo, config);
    assert.ok(racional.compara(l99, lw) >= 0 && racional.compara(racional.subtrai(l99, lw), cu(1)) < 0);
    const r = canais.precificarCanais({ custoUnitario: custo, config, precoWhatsapp: 600, preco99: 800 });
    assert.equal(r.food99.precoSugeridoCentavos, 699);
  });
});
