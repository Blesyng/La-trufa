'use strict';
/**
 * Testes HTTP de POST /api/pedidos/:id/pagamentos (B8b) contra o Postgres descartável (npm test).
 * Cobrem: sinal, saldo e reembolso (papel e limite), excesso, pedido cancelado, valor só como texto
 * e maior que zero, chave de idempotência (repetir, dados diferentes, outra loja), concorrência
 * (chave igual em paralelo e pagamentos que juntos passam do total), sinal_pago automático e
 * isolamento entre lojas.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, nomeUnico } = require('./ambiente-b8b');

const MSG_SALDO = 'Valor maior que o saldo';
const MSG_PAGO = 'Valor maior que o pago';
const MSG_CANCELADO = 'Pedido cancelado só aceita reembolso.';
const MSG_CONFLITO = 'Chave de idempotência já usada com outros dados.';
const MSG_PERMISSAO = 'Permissão insuficiente';
const MSG_VALOR = 'Valor inválido: informe em reais, como texto e maior que zero (ex.: "12,50").';
const MSG_CHAVE = 'Chave de idempotência obrigatória: texto de 8 a 80 caracteres.';
const MSG_CAMPO = 'Campo não permitido neste pedido.';

const CHAVE = 'chave-pagamento-0001';

let amb;
let manual; // produto manual de R$ 20,00 (sem receita): total 2000 centavos por unidade

before(async () => {
  amb = await criarAmbiente('pagto');
  manual = await amb.produto(amb.cookies.dona, { nome: nomeUnico('Pagto manual'), custo_manual: '10,00', preco: '20,00' });
});

after(async () => {
  if (amb) await amb.fechar();
});

/** Pedido de R$ 20,00 (total 2000 centavos), opcionalmente com sinal percentual. */
async function novoPedido(extra = {}) {
  return amb.pedidoSimples(amb.cookies.dona, manual, 1, extra);
}

function pagar(id, corpo, cookie = amb.cookies.dona) {
  return amb.pagar(cookie, id, corpo);
}

function pagamento(tipo, valor, chave, forma = 'pix') {
  return { tipo, forma, valor, chave_idempotencia: chave };
}

describe('pagamentos: valores e formas', () => {
  it('sinal de R$ 5,00 entra como 500 centavos e aparece no pedido e no saldo', async () => {
    const p = await novoPedido();
    const r = await pagar(p.id, pagamento('sinal', '5,00', nomeUnico('chave-sinal')));
    assert.equal(r.status, 201, r.texto);
    assert.equal(r.json.repetido, false);
    assert.equal(r.json.pagamento.valor_centavos, 500);
    assert.equal(r.json.pagamento.tipo, 'sinal');
    assert.equal(r.json.pedido.pago_centavos, 500);
    assert.equal(r.json.pedido.saldo_centavos, 1500);
  });

  it('saldo completa o total e o pago fica igual ao total', async () => {
    const p = await novoPedido();
    assert.equal((await pagar(p.id, pagamento('saldo', '20,00', nomeUnico('chave-saldo')))).status, 201);
    assert.equal(await amb.pagoNoBanco(p.id), 2000);
  });

  it('valor com separador de milhar é lido como texto de reais (1.234,56)', async () => {
    const p = await amb.pedidoSimples(amb.cookies.dona, manual, 100);
    const r = await pagar(p.id, pagamento('sinal', '1.234,56', nomeUnico('chave-milhar')));
    assert.equal(r.status, 201, r.texto);
    assert.equal(r.json.pagamento.valor_centavos, 123456);
  });

  it('forma de pagamento fora da lista é 400', async () => {
    const p = await novoPedido();
    const r = await pagar(p.id, { tipo: 'sinal', forma: 'boleto', valor: '5,00', chave_idempotencia: nomeUnico('chave-forma') });
    assert.equal(r.status, 400);
    assert.match(r.json.error, /Forma de pagamento inválida/);
    assert.equal(await amb.pagamentosNoBanco(p.id), 0);
  });

  it('tipo de pagamento fora da lista é 400', async () => {
    const p = await novoPedido();
    const r = await pagar(p.id, { tipo: 'gorjeta', forma: 'pix', valor: '5,00', chave_idempotencia: nomeUnico('chave-tipo') });
    assert.equal(r.status, 400);
    assert.match(r.json.error, /Tipo de pagamento inválido/);
  });

  it('valor como número JSON é 400 (dinheiro só em texto)', async () => {
    const p = await novoPedido();
    const r = await pagar(p.id, { tipo: 'sinal', forma: 'pix', valor: 5, chave_idempotencia: nomeUnico('chave-numero') });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, MSG_VALOR);
    assert.equal(await amb.pagamentosNoBanco(p.id), 0);
  });

  for (const valor of ['0,00', '0', '-5,00', 'abc', '', '  ']) {
    it(`valor "${valor}" (zero, negativo ou inválido) é 400 e nada é gravado`, async () => {
      const p = await novoPedido();
      const r = await pagar(p.id, pagamento('sinal', valor, nomeUnico('chave-valor')));
      assert.equal(r.status, 400, r.texto);
      assert.equal(r.json.error, MSG_VALOR);
      assert.equal(await amb.pagamentosNoBanco(p.id), 0);
    });
  }

  it('valor ausente é 400', async () => {
    const p = await novoPedido();
    const r = await pagar(p.id, { tipo: 'sinal', forma: 'pix', chave_idempotencia: nomeUnico('chave-sem-valor') });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, MSG_VALOR);
  });

  it('campos de valor e de status vindos do cliente (pago_centavos, status) são 400', async () => {
    const p = await novoPedido();
    for (const campo of ['pago_centavos', 'status', 'pago']) {
      const r = await pagar(p.id, { ...pagamento('sinal', '5,00', nomeUnico('chave-campo')), [campo]: 9999 });
      assert.equal(r.status, 400, campo);
      assert.equal(r.json.error, MSG_CAMPO, campo);
    }
    assert.equal(await amb.pagoNoBanco(p.id), 0);
  });

  it('chave de idempotência ausente, com 7 ou 81 caracteres, ou número, é 400', async () => {
    const p = await novoPedido();
    const corpos = [
      { tipo: 'sinal', forma: 'pix', valor: '5,00' },
      pagamento('sinal', '5,00', 'sete ch'),
      pagamento('sinal', '5,00', 'x'.repeat(81)),
      pagamento('sinal', '5,00', 12345678),
    ];
    for (const corpo of corpos) {
      const r = await pagar(p.id, corpo);
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_CHAVE);
    }
    assert.equal(await amb.pagamentosNoBanco(p.id), 0);
  });

  it('corpo que não é objeto é 400 genérico', async () => {
    const p = await novoPedido();
    const r = await pagar(p.id, ['sinal']);
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'Dados inválidos');
  });
});

describe('pagamentos: limites e estados', () => {
  it('pagamento além do saldo é 409 "Valor maior que o saldo" e nada muda', async () => {
    const p = await novoPedido();
    assert.equal((await pagar(p.id, pagamento('sinal', '15,00', nomeUnico('chave-excesso-1')))).status, 201);
    const r = await pagar(p.id, pagamento('saldo', '5,01', nomeUnico('chave-excesso-2')));
    assert.equal(r.status, 409);
    assert.equal(r.json.error, MSG_SALDO);
    assert.equal(await amb.pagoNoBanco(p.id), 1500);
    assert.equal(await amb.pagamentosNoBanco(p.id), 1);
  });

  it('pagamento que fecha exatamente o total é aceito (2000 centavos)', async () => {
    const p = await novoPedido();
    assert.equal((await pagar(p.id, pagamento('sinal', '19,99', nomeUnico('chave-quase')))).status, 201);
    assert.equal((await pagar(p.id, pagamento('saldo', '0,01', nomeUnico('chave-fecha')))).status, 201);
    assert.equal(await amb.pagoNoBanco(p.id), 2000);
  });

  it('reembolso é só de owner e manager: staff recebe 403 e nada muda', async () => {
    const p = await novoPedido();
    assert.equal((await pagar(p.id, pagamento('sinal', '10,00', nomeUnico('chave-est-sinal')), amb.cookies.atendente)).status, 201);
    const r = await pagar(p.id, pagamento('reembolso', '5,00', nomeUnico('chave-est-reemb')), amb.cookies.atendente);
    assert.equal(r.status, 403);
    assert.equal(r.json.error, MSG_PERMISSAO);
    assert.equal(await amb.pagoNoBanco(p.id), 1000);
  });

  it('staff registra sinal e saldo normalmente', async () => {
    const p = await novoPedido();
    const r = await pagar(p.id, pagamento('sinal', '4,00', nomeUnico('chave-staff-sinal')), amb.cookies.atendente);
    assert.equal(r.status, 201, r.texto);
    assert.equal(r.json.pedido.pago_centavos, 400);
  });

  it('gerente pode reembolsar, dentro do pago', async () => {
    const p = await novoPedido();
    await pagar(p.id, pagamento('sinal', '10,00', nomeUnico('chave-ger-sinal')));
    const r = await pagar(p.id, pagamento('reembolso', '4,00', nomeUnico('chave-ger-reemb')), amb.cookies.gerente);
    assert.equal(r.status, 201, r.texto);
    assert.equal(r.json.pedido.pago_centavos, 600);
  });

  it('owner reembolsa até o pago líquido; acima disso é 409 "Valor maior que o pago"', async () => {
    const p = await novoPedido();
    await pagar(p.id, pagamento('sinal', '10,00', nomeUnico('chave-lim-sinal')));
    const acima = await pagar(p.id, pagamento('reembolso', '10,01', nomeUnico('chave-lim-acima')));
    assert.equal(acima.status, 409);
    assert.equal(acima.json.error, MSG_PAGO);
    const exato = await pagar(p.id, pagamento('reembolso', '10,00', nomeUnico('chave-lim-exato')));
    assert.equal(exato.status, 201, exato.texto);
    assert.equal(await amb.pagoNoBanco(p.id), 0);
  });

  it('reembolso não cria saldo: depois de reembolsar, pode pagar de novo até o total', async () => {
    const p = await novoPedido();
    await pagar(p.id, pagamento('sinal', '20,00', nomeUnico('chave-reabre-1')));
    await pagar(p.id, pagamento('reembolso', '20,00', nomeUnico('chave-reabre-2')));
    const r = await pagar(p.id, pagamento('saldo', '20,01', nomeUnico('chave-reabre-3')));
    assert.equal(r.status, 409);
    assert.equal(r.json.error, MSG_SALDO);
    assert.equal((await pagar(p.id, pagamento('saldo', '20,00', nomeUnico('chave-reabre-4')))).status, 201);
  });

  it('pedido cancelado só aceita reembolso: sinal e saldo são 409', async () => {
    const p = await novoPedido();
    await pagar(p.id, pagamento('sinal', '5,00', nomeUnico('chave-canc-sinal')));
    await amb.forcarStatus(p.id, 'cancelado');
    const sinal = await pagar(p.id, pagamento('sinal', '1,00', nomeUnico('chave-canc-novo')));
    assert.equal(sinal.status, 409);
    assert.equal(sinal.json.error, MSG_CANCELADO);
    const saldo = await pagar(p.id, pagamento('saldo', '1,00', nomeUnico('chave-canc-saldo')));
    assert.equal(saldo.status, 409);
    assert.equal(saldo.json.error, MSG_CANCELADO);
  });

  it('pedido cancelado aceita reembolso do que foi pago', async () => {
    const p = await novoPedido();
    await pagar(p.id, pagamento('sinal', '5,00', nomeUnico('chave-canc-r-sinal')));
    await amb.forcarStatus(p.id, 'cancelado');
    const r = await pagar(p.id, pagamento('reembolso', '5,00', nomeUnico('chave-canc-r')));
    assert.equal(r.status, 201, r.texto);
    assert.equal(await amb.pagoNoBanco(p.id), 0);
  });

  it('pedido inexistente é 404 e id inválido é 400', async () => {
    assert.equal((await pagar(999999999, pagamento('sinal', '5,00', nomeUnico('chave-404')))).status, 404);
    assert.equal((await pagar('abc', pagamento('sinal', '5,00', nomeUnico('chave-400')))).status, 400);
  });
});

describe('pagamentos: idempotência', () => {
  it('repetir a mesma chave com os mesmos dados devolve 200 repetido sem gravar de novo', async () => {
    const p = await novoPedido();
    const corpo = pagamento('sinal', '5,00', nomeUnico('chave-idem-mesma'));
    const primeiro = await pagar(p.id, corpo);
    assert.equal(primeiro.status, 201);
    const segundo = await pagar(p.id, corpo);
    assert.equal(segundo.status, 200, segundo.texto);
    assert.equal(segundo.json.repetido, true);
    assert.equal(segundo.json.pagamento.id, primeiro.json.pagamento.id);
    assert.equal(await amb.pagamentosNoBanco(p.id), 1);
    assert.equal(await amb.pagoNoBanco(p.id), 500);
  });

  it('mesma chave com valor diferente é 409 e nada é gravado', async () => {
    const p = await novoPedido();
    const chave = nomeUnico('chave-idem-valor');
    await pagar(p.id, pagamento('sinal', '5,00', chave));
    const r = await pagar(p.id, pagamento('sinal', '6,00', chave));
    assert.equal(r.status, 409);
    assert.equal(r.json.error, MSG_CONFLITO);
    assert.equal(await amb.pagamentosNoBanco(p.id), 1);
    assert.equal(await amb.pagoNoBanco(p.id), 500);
  });

  it('mesma chave com forma ou tipo diferente é 409', async () => {
    const p = await novoPedido();
    const chave = nomeUnico('chave-idem-forma');
    await pagar(p.id, pagamento('sinal', '5,00', chave, 'pix'));
    const forma = await pagar(p.id, pagamento('sinal', '5,00', chave, 'dinheiro'));
    assert.equal(forma.status, 409);
    const tipo = await pagar(p.id, pagamento('saldo', '5,00', chave, 'pix'));
    assert.equal(tipo.status, 409);
    assert.equal(await amb.pagamentosNoBanco(p.id), 1);
  });

  it('mesma chave usada em outro pedido da mesma loja é 409 (a chave é única por loja)', async () => {
    const p1 = await novoPedido();
    const p2 = await novoPedido();
    const chave = nomeUnico('chave-idem-outro');
    assert.equal((await pagar(p1.id, pagamento('sinal', '5,00', chave))).status, 201);
    const r = await pagar(p2.id, pagamento('sinal', '5,00', chave));
    assert.equal(r.status, 409);
    assert.equal(r.json.error, MSG_CONFLITO);
    assert.equal(await amb.pagamentosNoBanco(p2.id), 0);
  });

  it('a mesma chave em OUTRA loja não conflita (chave é única por loja)', async () => {
    const pA = await novoPedido();
    const chave = nomeUnico('chave-idem-entre-lojas');
    assert.equal((await pagar(pA.id, pagamento('sinal', '5,00', chave))).status, 201);
    const produtoB = await amb.produto(amb.cookies.donoB, { nome: nomeUnico('Pagto B'), custo_manual: '1,00', preco: '9,00' });
    const pB = await amb.pedidoSimples(amb.cookies.donoB, produtoB, 1);
    const r = await pagar(pB.id, pagamento('sinal', '5,00', chave), amb.cookies.donoB);
    assert.equal(r.status, 201, r.texto);
  });

  it('repetido não reabre pedido cancelado: a resposta original continua valendo', async () => {
    const p = await novoPedido();
    const corpo = pagamento('sinal', '5,00', nomeUnico('chave-idem-canc'));
    await pagar(p.id, corpo);
    await amb.forcarStatus(p.id, 'cancelado');
    const r = await pagar(p.id, corpo);
    assert.equal(r.status, 200);
    assert.equal(r.json.repetido, true);
  });
});

describe('pagamentos: concorrência', () => {
  it('5 pagamentos simultâneos com a mesma chave gravam UM só (um 201 e quatro 200 repetido)', async () => {
    const p = await novoPedido();
    const corpo = pagamento('sinal', '5,00', nomeUnico('chave-paralela-mesma'));
    const respostas = await Promise.all([1, 2, 3, 4, 5].map(() => pagar(p.id, corpo)));
    const codigos = respostas.map((r) => r.status).sort();
    assert.deepEqual(codigos, [200, 200, 200, 200, 201]);
    assert.equal(await amb.pagamentosNoBanco(p.id), 1);
    assert.equal(await amb.pagoNoBanco(p.id), 500);
  });

  it('dois pagamentos diferentes que juntos passam do total: só um passa e o outro leva 409', async () => {
    const p = await novoPedido();
    const a = pagamento('sinal', '15,00', nomeUnico('chave-corrida-a'));
    const b = pagamento('saldo', '6,00', nomeUnico('chave-corrida-b'));
    const respostas = await Promise.all([pagar(p.id, a), pagar(p.id, b)]);
    const codigos = respostas.map((r) => r.status).sort();
    assert.deepEqual(codigos, [201, 409]);
    const perdedora = respostas.find((r) => r.status === 409);
    assert.equal(perdedora.json.error, MSG_SALDO);
    assert.equal(await amb.pagamentosNoBanco(p.id), 1);
    assert.equal(await amb.pagoNoBanco(p.id), 1500);
  });

  it('pago líquido é a soma dos pagamentos, e não um incremento cego, depois de reembolso concorrente', async () => {
    const p = await novoPedido();
    await pagar(p.id, pagamento('sinal', '20,00', nomeUnico('chave-soma-sinal')));
    const respostas = await Promise.all([
      pagar(p.id, pagamento('reembolso', '12,00', nomeUnico('chave-soma-r1'))),
      pagar(p.id, pagamento('reembolso', '12,00', nomeUnico('chave-soma-r2'))),
    ]);
    const codigos = respostas.map((r) => r.status).sort();
    assert.deepEqual(codigos, [201, 409]);
    assert.equal(await amb.pagoNoBanco(p.id), 800);
  });
});

describe('pagamentos: sinal_pago automático', () => {
  it('pedido recebido com sinal de 30% passa sozinho para sinal_pago ao atingir o sinal', async () => {
    const p = await novoPedido({ sinal_percentual: '30' });
    assert.equal(p.sinal_exigido_centavos, 600);
    assert.equal((await pagar(p.id, pagamento('sinal', '5,99', nomeUnico('chave-auto-antes')))).status, 201);
    assert.equal(await amb.statusNoBanco(p.id), 'recebido', 'abaixo do sinal continua recebido');
    const r = await pagar(p.id, pagamento('sinal', '0,01', nomeUnico('chave-auto-atinge')));
    assert.equal(r.status, 201);
    assert.equal(r.json.pedido.status, 'sinal_pago');
    assert.equal(await amb.statusNoBanco(p.id), 'sinal_pago');
    const hist = await amb.historicoNoBanco(p.id);
    assert.equal(hist.length, 2);
    assert.equal(hist[1].de, 'recebido');
    assert.equal(hist[1].para, 'sinal_pago');
    assert.equal(hist[1].por, amb.ids.dona, 'quem registrou o pagamento fica no histórico');
  });

  it('sinal exigido 0: pagar não move o pedido para sinal_pago', async () => {
    const p = await novoPedido();
    await pagar(p.id, pagamento('sinal', '5,00', nomeUnico('chave-sem-sinal')));
    assert.equal(await amb.statusNoBanco(p.id), 'recebido');
    assert.equal((await amb.historicoNoBanco(p.id)).length, 1);
  });

  it('pedido já em em_producao não volta nem anda por causa de pagamento', async () => {
    const p = await novoPedido({ sinal_percentual: '30' });
    await amb.forcarStatus(p.id, 'em_producao');
    await pagar(p.id, pagamento('sinal', '6,00', nomeUnico('chave-prod-sinal')));
    assert.equal(await amb.statusNoBanco(p.id), 'em_producao');
  });

  it('o pagamento que atinge o sinal grava a transição na mesma transação (histórico e pago)', async () => {
    const p = await novoPedido({ sinal_percentual: '50' });
    await pagar(p.id, pagamento('sinal', '10,00', nomeUnico('chave-mesma-tx')));
    const detalhe = await amb.verPedido(amb.cookies.dona, p.id);
    assert.equal(detalhe.json.status, 'sinal_pago');
    assert.equal(detalhe.json.pago_centavos, 1000);
    assert.equal(detalhe.json.historico.length, 2);
    assert.equal(detalhe.json.historico[1].motivo, 'Sinal atingido pelo pagamento');
  });
});

describe('pagamentos: leitura e isolamento', () => {
  it('GET do pedido lista os pagamentos e o saldo', async () => {
    const p = await novoPedido();
    await pagar(p.id, pagamento('sinal', '5,00', nomeUnico('chave-leit-1')));
    await pagar(p.id, pagamento('saldo', '3,00', nomeUnico('chave-leit-2'), 'cartao'));
    const r = await amb.verPedido(amb.cookies.dona, p.id);
    assert.equal(r.status, 200);
    assert.equal(r.json.pagamentos.length, 2);
    assert.deepEqual(r.json.pagamentos.map((x) => [x.tipo, x.forma, x.valor_centavos]), [
      ['sinal', 'pix', 500],
      ['saldo', 'cartao', 300],
    ]);
    assert.equal(r.json.pago_centavos, 800);
    assert.equal(r.json.saldo_centavos, 1200);
    assert.equal(r.json.pagamentos[0].chave_idempotencia, undefined, 'a chave nunca sai na resposta');
  });

  it('outra loja não consegue pagar pedido alheio: 404 e nada gravado', async () => {
    const p = await novoPedido();
    const r = await pagar(p.id, pagamento('sinal', '5,00', nomeUnico('chave-alheia')), amb.cookies.donoB);
    assert.equal(r.status, 404);
    assert.equal(r.json.error, 'Pedido não encontrado');
    assert.equal(await amb.pagamentosNoBanco(p.id), 0);
  });

  it('outra loja não consegue reembolsar pedido alheio, mesmo sendo owner', async () => {
    const p = await novoPedido();
    await pagar(p.id, pagamento('sinal', '5,00', nomeUnico('chave-alheia-sinal')));
    const r = await pagar(p.id, pagamento('reembolso', '5,00', nomeUnico('chave-alheia-reemb')), amb.cookies.donoB);
    assert.equal(r.status, 404);
    assert.equal(await amb.pagoNoBanco(p.id), 500);
  });
});
