'use strict';
/**
 * Regras puras de produtos (B6), sem banco: validação de entrada, consulta, a trava de margem
 * nos dois lados do limite, a regra de publicação e a faixa de preço com opções de bolo.
 * Os números são resolvidos à mão no próprio teste, com centavos exatos.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const servico = require('./servico');

// Receita da Trufa (mesmo exemplo do módulo receitas): insumos 2450, MO 2250, indiretos 10%,
// total 5170, rendimento 25: custo unitário exato = 206,8 (exibido 207); markup 100% -> sugerido 414.
const TRUFA = {
  id: 1,
  nome: 'Trufa de Maracujá',
  ativo: true,
  rendimento_unidades: '25.000',
  horas: 1,
  minutos: 30,
  valor_hora_centavos: 1500,
  indiretos_percentual: '10.00',
  markup_percentual: '100.00',
  embalagem_por_unidade_centavos: 0,
  custo_unitario_ultimo_centavos: '207',
};
const ITENS_TRUFA = [
  {
    recipe_id: 1, quantidade: '400.000', unidade: 'g', perda_percentual: '0.00',
    nome: 'Chocolate', unidade_base: 'g', preco_embalagem_centavos: 5000, tamanho_embalagem_base: '1000.000',
  },
  {
    recipe_id: 1, quantidade: '150.000', unidade: 'g', perda_percentual: '0.00',
    nome: 'Creme', unidade_base: 'g', preco_embalagem_centavos: 900, tamanho_embalagem_base: '300.000',
  },
];

/** Estado de produto no formato que o serviço usa (números; margem como texto). */
function estado(extra = {}) {
  return {
    id: 10,
    nome: 'Produto',
    descricao: null,
    receita_id: null,
    custo_manual_centavos: null,
    preco_centavos: 0,
    margem_minima_percentual: '0',
    tipo_venda: null,
    antecedencia_horas: 0,
    publicado_loja: false,
    publicado_pdv: false,
    publicado_delivery: false,
    ativo: true,
    ...extra,
  };
}

function ctxVazio() {
  return { receitas: new Map(), itens: new Map() };
}

function ctxTrufa() {
  return { receitas: new Map([[1, TRUFA]]), itens: new Map([[1, ITENS_TRUFA]]) };
}

function erroDe(fn) {
  try {
    fn();
  } catch (erro) {
    return erro;
  }
  return null;
}

describe('produtos: validação de entrada (servico.validarCampos)', () => {
  it('criação: preço em texto vira centavos; omitidos recebem o padrão', () => {
    const c = servico.validarCampos({ nome: '  Bolo de cenoura ', preco: '1.234,50' }, { criacao: true });
    assert.equal(c.nome, 'Bolo de cenoura');
    assert.equal(c.preco_centavos, 123450);
    assert.equal(c.margem_minima_percentual, '0');
    assert.equal(c.receita_id, null);
    assert.equal(c.custo_manual_centavos, null);
    assert.equal(c.publicado_loja, false);
    assert.equal(c.antecedencia_horas, 0);
  });

  it('preço como número JSON é 400 (dinheiro em texto)', () => {
    const erro = erroDe(() => servico.validarCampos({ nome: 'X', preco: 15 }, { criacao: true }));
    assert.equal(erro.status, 400);
  });

  it('custo manual como número JSON é 400', () => {
    const erro = erroDe(() => servico.validarCampos({ nome: 'X', custo_manual: 4.5 }, { criacao: true }));
    assert.equal(erro.status, 400);
  });

  it('custo manual null limpa o custo; texto vira centavos', () => {
    assert.equal(servico.validarCampos({ custo_manual: null }, { criacao: false }).custo_manual_centavos, null);
    assert.equal(servico.validarCampos({ custo_manual: '4,50' }, { criacao: false }).custo_manual_centavos, 450);
  });

  it('margem mínima aceita até 99,99 e recusa 100 ou mais', () => {
    assert.equal(servico.validarCampos({ margem_minima_percentual: '99,99' }, { criacao: false })
      .margem_minima_percentual, '99.99');
    assert.equal(erroDe(() => servico.validarCampos({ margem_minima_percentual: '100' }, { criacao: false })).status, 400);
    assert.equal(erroDe(() => servico.validarCampos({ margem_minima_percentual: '-1' }, { criacao: false })).status, 400);
  });

  it('descrição com mais de 1000 caracteres é 400; vazia vira null', () => {
    assert.equal(erroDe(() => servico.validarCampos({ nome: 'X', descricao: 'a'.repeat(1001) }, { criacao: true })).status, 400);
    assert.equal(servico.validarCampos({ nome: 'X', descricao: '   ' }, { criacao: true }).descricao, null);
  });

  it('tipo de venda fora da lista e antecedência fora do intervalo são 400', () => {
    assert.equal(erroDe(() => servico.validarCampos({ nome: 'X', tipo_venda: 'leilao' }, { criacao: true })).status, 400);
    assert.equal(erroDe(() => servico.validarCampos({ nome: 'X', antecedencia_horas: -1 }, { criacao: true })).status, 400);
    assert.equal(servico.validarCampos({ nome: 'X', antecedencia_horas: '48', tipo_venda: 'encomenda' }, { criacao: true })
      .antecedencia_horas, 48);
  });

  it('flag de publicação precisa ser booleano de verdade', () => {
    assert.equal(erroDe(() => servico.validarCampos({ publicado_loja: 'true' }, { criacao: true })).status, 400);
  });

  it('receita_id inválido é 400 genérico; campo desconhecido é ignorado', () => {
    const erro = erroDe(() => servico.validarCampos({ receita_id: '1 OR 1=1' }, { criacao: true }));
    assert.equal(erro.status, 400);
    const c = servico.validarCampos({ nome: 'X', dono_loja: 99, organization_id: 7 }, { criacao: true });
    assert.equal(c.organization_id, undefined);
    assert.equal(c.dono_loja, undefined);
  });

  it('edição: só o que foi enviado entra (sem nome, sem preço)', () => {
    const c = servico.validarCampos({ publicado_pdv: true }, { criacao: false });
    assert.deepEqual(c, { publicado_pdv: true });
  });

  it('estoque_minimo: padrão 0 na criação, aceita 0..100000 e recusa negativo, decimal ou acima do teto', () => {
    assert.equal(servico.validarCampos({ nome: 'Dindin' }, { criacao: true }).estoque_minimo, 0);
    assert.equal(servico.validarCampos({ nome: 'Dindin', estoque_minimo: 15 }, { criacao: true }).estoque_minimo, 15);
    assert.equal(servico.validarCampos({ estoque_minimo: '100000' }, { criacao: false }).estoque_minimo, 100000);
    assert.equal(erroDe(() => servico.validarCampos({ estoque_minimo: -1 }, { criacao: false })).status, 400);
    assert.equal(erroDe(() => servico.validarCampos({ estoque_minimo: 2.5 }, { criacao: false })).status, 400);
    assert.equal(erroDe(() => servico.validarCampos({ estoque_minimo: 100001 }, { criacao: false })).status, 400);
  });
});

describe('produtos: consulta da listagem (servico.validarConsulta)', () => {
  it('padrões: página 1, limite 20, ordem por nome, só ativos', () => {
    const c = servico.validarConsulta({});
    assert.deepEqual(c, { q: null, page: 1, limit: 20, ordem: 'nome', direcao: 'asc', ativo: 'true', publicado: null });
  });

  it('limite acima de 100 vira 100 (teto)', () => {
    assert.equal(servico.validarConsulta({ limit: '500' }).limit, 100);
  });

  it('ordem fora da lista fixa é 400 (nunca chega ao SQL)', () => {
    const erro = erroDe(() => servico.validarConsulta({ ordem: 'nome; DROP TABLE products' }));
    assert.equal(erro.status, 400);
  });

  it('página zero, direção, filtro de ativo e de publicado inválidos são 400', () => {
    assert.equal(erroDe(() => servico.validarConsulta({ page: '0' })).status, 400);
    assert.equal(erroDe(() => servico.validarConsulta({ direcao: 'ASC' })).status, 400);
    assert.equal(erroDe(() => servico.validarConsulta({ ativo: 'sim' })).status, 400);
    assert.equal(erroDe(() => servico.validarConsulta({ publicado: 'ifood' })).status, 400);
  });

  it('busca longa demais é 400; busca com % e _ é preservada (escape fica no SQL)', () => {
    assert.equal(erroDe(() => servico.validarConsulta({ q: 'a'.repeat(101) })).status, 400);
    assert.equal(servico.validarConsulta({ q: ' 100% ' }).q, '100%');
  });
});

describe('produtos: trava de margem mínima nos dois lados do limite', () => {
  // Custo manual de R$ 10,00 e margem mínima de 50%: preço mínimo exato = 20,00.
  it('preço exatamente no limite (2000) passa', () => {
    const av = servico.avaliarProduto(estado({ custo_manual_centavos: 1000, preco_centavos: 2000, margem_minima_percentual: '50.00' }), ctxVazio());
    assert.equal(av.abaixo, false);
    assert.equal(av.precoMinimo, 2000);
    assert.equal(av.margem, 50);
  });

  it('1 centavo abaixo do limite (1999) falha e informa o preço mínimo 2000', () => {
    const av = servico.avaliarProduto(estado({ custo_manual_centavos: 1000, preco_centavos: 1999, margem_minima_percentual: '50.00' }), ctxVazio());
    assert.equal(av.abaixo, true);
    assert.equal(av.precoMinimo, 2000);
  });

  it('margem mínima 0: preço igual ao custo passa; 1 centavo abaixo do custo falha', () => {
    const igual = servico.avaliarProduto(estado({ custo_manual_centavos: 1000, preco_centavos: 1000 }), ctxVazio());
    const abaixo = servico.avaliarProduto(estado({ custo_manual_centavos: 1000, preco_centavos: 999 }), ctxVazio());
    assert.equal(igual.abaixo, false);
    assert.equal(abaixo.abaixo, true);
    assert.equal(abaixo.precoMinimo, 1000);
  });

  it('receita exata: custo 206,8 exige preço 413,6 -> teto 414 (413 falha, 414 passa)', () => {
    const base = { receita_id: 1, margem_minima_percentual: '50.00' };
    const falha = servico.avaliarProduto(estado({ ...base, preco_centavos: 413 }), ctxTrufa());
    const passa = servico.avaliarProduto(estado({ ...base, preco_centavos: 414 }), ctxTrufa());
    assert.equal(falha.abaixo, true);
    assert.equal(falha.precoMinimo, 414);
    assert.equal(passa.abaixo, false);
    assert.equal(passa.custoCentavos, 207);
    assert.equal(passa.sugerido, 414);
    assert.equal(passa.margem, 50.05);
  });

  it('custo unitário mostrado é o arredondado (207); a trava usa o exato (206,8)', () => {
    const av = servico.avaliarProduto(estado({ receita_id: 1, preco_centavos: 414, margem_minima_percentual: '0' }), ctxTrufa());
    assert.equal(av.custoCentavos, 207);
    assert.equal(av.abaixo, false);
  });

  it('custo mudou: snapshot 207 contra custo atual 224 marca custoMudou', () => {
    const insumoMaisCaro = [
      { ...ITENS_TRUFA[0], preco_embalagem_centavos: 6000 },
      ITENS_TRUFA[1],
    ];
    const ctx = { receitas: new Map([[1, TRUFA]]), itens: new Map([[1, insumoMaisCaro]]) };
    const av = servico.avaliarProduto(estado({ receita_id: 1, preco_centavos: 414 }), ctx);
    // Chocolate 2400 + creme 450 = 2850; MO 2250; indiretos 510; total 5610; /25 = 224,4.
    assert.equal(av.custoCentavos, 224);
    assert.equal(av.sugerido, 449);
    assert.equal(av.custoMudou, true);
  });

  it('sem custo conhecido: abaixo fica null e margem fica null', () => {
    const av = servico.avaliarProduto(estado({ preco_centavos: 500, margem_minima_percentual: '30' }), ctxVazio());
    assert.equal(av.origem, null);
    assert.equal(av.abaixo, null);
    assert.equal(av.margem, null);
    assert.equal(av.precoMinimo, null);
  });

  it('preço zero com custo conhecido: margem null, e a trava reprova', () => {
    const av = servico.avaliarProduto(estado({ custo_manual_centavos: 500, preco_centavos: 0 }), ctxVazio());
    assert.equal(av.margem, null);
    assert.equal(av.abaixo, true);
  });
});

describe('produtos: regra de publicação (servico.exigirPublicavel)', () => {
  it('preço zero nunca é publicável, mesmo sem custo', () => {
    const erro = erroDe(() => servico.exigirPublicavel(estado({ preco_centavos: 0 }), { cu: null }));
    assert.equal(erro.status, 422);
    assert.equal(erro.message, servico.MSG_PRECO_ZERO);
  });

  it('sem custo e margem mínima maior que zero: 422 explicando o motivo', () => {
    const erro = erroDe(() => servico.exigirPublicavel(
      estado({ preco_centavos: 500, margem_minima_percentual: '10.00' }),
      { cu: null }
    ));
    assert.equal(erro.status, 422);
    assert.equal(erro.message, servico.MSG_SEM_CUSTO);
  });

  it('sem custo e margem mínima zero: pode publicar (preço acima de zero)', () => {
    assert.doesNotThrow(() => servico.exigirPublicavel(estado({ preco_centavos: 500 }), { cu: null }));
  });

  it('abaixo da margem: 422 com o corpo de preço mínimo', () => {
    const av = { cu: {}, abaixo: true, precoMinimo: 2000 };
    const erro = erroDe(() => servico.exigirPublicavel(estado({ preco_centavos: 1999, margem_minima_percentual: '50.00' }), av));
    assert.equal(erro.status, 422);
    assert.deepEqual(erro.corpo, { error: 'Preço abaixo da margem mínima', preco_minimo_centavos: 2000 });
  });

  it('preço no limite passa a publicação', () => {
    const av = { cu: {}, abaixo: false, precoMinimo: 2000 };
    assert.doesNotThrow(() => servico.exigirPublicavel(estado({ preco_centavos: 2000, margem_minima_percentual: '50.00' }), av));
  });
});

describe('produtos: faixa de preço com opções de bolo (R-048)', () => {
  it('sem opções, a faixa é o próprio preço', () => {
    assert.deepEqual(servico.faixaComOpcoes(4000, []), {
      minimo_centavos: 4000, maximo_centavos: 4000, regra: 'uma opção por grupo',
    });
  });

  it('uma opção por grupo: soma o menor e o maior adicional de cada grupo', () => {
    const opcoes = [
      { grupo: 'tamanho', preco_adicional_centavos: 0 },
      { grupo: 'tamanho', preco_adicional_centavos: 1500 },
      { grupo: 'cobertura', preco_adicional_centavos: 300 },
      { grupo: 'cobertura', preco_adicional_centavos: 800 },
      { grupo: 'recheio', preco_adicional_centavos: 500 },
    ];
    const faixa = servico.faixaComOpcoes(4000, opcoes);
    assert.equal(faixa.minimo_centavos, 4000 + 0 + 300 + 500);
    assert.equal(faixa.maximo_centavos, 4000 + 1500 + 800 + 500);
  });
});
