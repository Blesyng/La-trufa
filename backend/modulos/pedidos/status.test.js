'use strict';
/**
 * Testes HTTP da máquina de estados (B8b): POST /api/pedidos/:id/status e POST /api/pedidos/:id/cancelar.
 * Cobrem: a tabela inteira de transições (6 × 6), estados finais, duplo clique, 'Sinal pendente',
 * 'Pagamento pendente', cancelamento (papel e motivo), histórico completo e na ordem, visibilidade
 * de custo (R-085) e isolamento entre lojas.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbiente, nomeUnico } = require('./ambiente-b8b');

const STATUS = ['recebido', 'sinal_pago', 'em_producao', 'pronto', 'entregue', 'cancelado'];
const ROTULO = {
  recebido: 'recebido',
  sinal_pago: 'sinal pago',
  em_producao: 'em produção',
  pronto: 'pronto',
  entregue: 'entregue',
  cancelado: 'cancelado',
};
const PERMITIDAS = new Set([
  'recebido>sinal_pago',
  'recebido>em_producao',
  'sinal_pago>em_producao',
  'em_producao>pronto',
  'pronto>entregue',
]);
const MSG_USE_CANCELAMENTO = 'Para cancelar o pedido, use a opção de cancelamento.';
const MSG_FINAL = 'Pedido finalizado não pode mudar de status.';
const MSG_SINAL = 'Sinal pendente';
const MSG_PAGAMENTO = 'Pagamento pendente';
const MSG_PERMISSAO = 'Permissão insuficiente';
const MSG_MOTIVO_CANCEL = 'Motivo do cancelamento: texto de 3 a 300 caracteres.';
const MSG_NAO_ENCONTRADO = 'Pedido não encontrado';

const CAMPOS_CUSTO = ['custo_total_centavos', 'lucro_centavos', 'custo_conhecido'];
const CAMPOS_CUSTO_ITEM = ['custo_unitario_centavos', 'custo_total_centavos', 'custo_conhecido'];

let amb;
let manual; // produto sem receita, R$ 20,00: total 2000 centavos

before(async () => {
  amb = await criarAmbiente('status');
  manual = await amb.produto(amb.cookies.dona, { nome: nomeUnico('Status manual'), custo_manual: '10,00', preco: '20,00' });
});

after(async () => {
  if (amb) await amb.fechar();
});

/**
 * Pedido de R$ 20,00 no estado pedido. Estados além de 'recebido' são preparados direto no banco
 * (o teste da transição é que usa a API). 'pronto' e 'entregue' recebem o pagamento integral.
 */
async function pedidoNoEstado(estado, extra = {}) {
  const p = await amb.pedidoSimples(amb.cookies.dona, manual, 1, extra);
  if (estado !== 'recebido') await amb.forcarStatus(p.id, estado);
  if (estado === 'pronto' || estado === 'entregue') await amb.pagamentoDireto(p.id, 'saldo', 2000);
  return p.id;
}

function esperadoPara(de, para) {
  if (de === para) return { codigo: 200, repetido: true };
  if (para === 'cancelado') return { codigo: 409, erro: MSG_USE_CANCELAMENTO };
  if (de === 'entregue' || de === 'cancelado') return { codigo: 409, erro: MSG_FINAL };
  if (PERMITIDAS.has(`${de}>${para}`)) return { codigo: 200, repetido: false };
  return { codigo: 409, erro: `Não é possível mudar de "${ROTULO[de]}" para "${ROTULO[para]}".` };
}

describe('máquina de estados: tabela completa de transições (6 x 6)', () => {
  for (const de of STATUS) {
    for (const para of STATUS) {
      it(`${de} -> ${para}`, async () => {
        const id = await pedidoNoEstado(de);
        const historicoAntes = (await amb.historicoNoBanco(id)).length;
        const r = await amb.mudarStatus(amb.cookies.dona, id, para);
        const esperado = esperadoPara(de, para);

        assert.equal(r.status, esperado.codigo, `${de} -> ${para}: ${r.texto}`);
        if (esperado.codigo === 409) {
          assert.equal(r.json.error, esperado.erro);
          assert.equal(await amb.statusNoBanco(id), de, 'status não muda quando recusado');
          assert.equal((await amb.historicoNoBanco(id)).length, historicoAntes, 'histórico não cresce');
        } else if (esperado.repetido) {
          assert.equal(r.json.repetido, true);
          assert.equal(await amb.statusNoBanco(id), de);
          assert.equal((await amb.historicoNoBanco(id)).length, historicoAntes, 'repetido não grava nada');
        } else {
          assert.equal(r.json.repetido, false);
          assert.equal(r.json.pedido.status, para);
          assert.equal(await amb.statusNoBanco(id), para);
          const hist = await amb.historicoNoBanco(id);
          assert.equal(hist.length, historicoAntes + 1);
          assert.equal(hist[hist.length - 1].de, de);
          assert.equal(hist[hist.length - 1].para, para);
        }
      });
    }
  }
});

describe('máquina de estados: regras de pagamento', () => {
  it("'Sinal pendente': em_producao e sinal_pago recusados enquanto o sinal não foi pago", async () => {
    const id = (await amb.pedidoSimples(amb.cookies.dona, manual, 1, { sinal_percentual: '30' })).id;
    const porProducao = await amb.mudarStatus(amb.cookies.dona, id, 'em_producao');
    assert.equal(porProducao.status, 409);
    assert.equal(porProducao.json.error, MSG_SINAL);
    const porSinal = await amb.mudarStatus(amb.cookies.dona, id, 'sinal_pago');
    assert.equal(porSinal.status, 409);
    assert.equal(porSinal.json.error, MSG_SINAL);
    assert.equal(await amb.statusNoBanco(id), 'recebido');
  });

  it("'Sinal pendente' some quando o sinal é pago; em_producao passa", async () => {
    const id = (await amb.pedidoSimples(amb.cookies.dona, manual, 1, { sinal_percentual: '30' })).id;
    await amb.pagar(amb.cookies.dona, id, { tipo: 'sinal', forma: 'pix', valor: '6,00', chave_idempotencia: nomeUnico('chave-sinal-status') });
    assert.equal(await amb.statusNoBanco(id), 'sinal_pago', 'o pagamento já levou a sinal_pago');
    const r = await amb.mudarStatus(amb.cookies.dona, id, 'em_producao');
    assert.equal(r.status, 200, r.texto);
    assert.equal(r.json.pedido.status, 'em_producao');
  });

  it('sem sinal exigido, entrar em produção não depende de pagamento', async () => {
    const id = await pedidoNoEstado('recebido');
    const r = await amb.mudarStatus(amb.cookies.dona, id, 'em_producao');
    assert.equal(r.status, 200, r.texto);
  });

  it("'Pagamento pendente': pronto -> entregue recusado até o pago líquido cobrir o total", async () => {
    const id = (await amb.pedidoSimples(amb.cookies.dona, manual, 1)).id;
    await amb.forcarStatus(id, 'pronto');
    const r = await amb.mudarStatus(amb.cookies.dona, id, 'entregue');
    assert.equal(r.status, 409);
    assert.equal(r.json.error, MSG_PAGAMENTO);
    await amb.pagar(amb.cookies.dona, id, { tipo: 'saldo', forma: 'dinheiro', valor: '19,99', chave_idempotencia: nomeUnico('chave-pag-pend') });
    assert.equal((await amb.mudarStatus(amb.cookies.dona, id, 'entregue')).status, 409, 'faltam 0,01');
    await amb.pagar(amb.cookies.dona, id, { tipo: 'saldo', forma: 'dinheiro', valor: '0,01', chave_idempotencia: nomeUnico('chave-pag-fecha') });
    const ok = await amb.mudarStatus(amb.cookies.dona, id, 'entregue');
    assert.equal(ok.status, 200, ok.texto);
    assert.equal(ok.json.pedido.status, 'entregue');
  });

  it('entregue e cancelado são finais: nenhuma saída, nem para recebido', async () => {
    const entregue = await pedidoNoEstado('entregue');
    const cancelado = await pedidoNoEstado('cancelado');
    for (const id of [entregue, cancelado]) {
      for (const para of ['recebido', 'sinal_pago', 'em_producao', 'pronto']) {
        const r = await amb.mudarStatus(amb.cookies.dona, id, para);
        assert.equal(r.status, 409, `${para} a partir do final`);
        assert.equal(r.json.error, MSG_FINAL);
      }
    }
  });
});

describe('máquina de estados: duplo clique e repetição', () => {
  it('pedir o status em que o pedido já está devolve 200 repetido e não grava histórico', async () => {
    const id = await pedidoNoEstado('recebido');
    assert.equal((await amb.mudarStatus(amb.cookies.dona, id, 'em_producao')).status, 200);
    const antes = (await amb.historicoNoBanco(id)).length;
    const r = await amb.mudarStatus(amb.cookies.dona, id, 'em_producao');
    assert.equal(r.status, 200);
    assert.equal(r.json.repetido, true);
    assert.equal((await amb.historicoNoBanco(id)).length, antes);
  });

  it('duplo clique simultâneo em em_producao grava UMA transição (um repetido false, um true)', async () => {
    const id = await pedidoNoEstado('recebido');
    const respostas = await Promise.all([
      amb.mudarStatus(amb.cookies.dona, id, 'em_producao'),
      amb.mudarStatus(amb.cookies.gerente, id, 'em_producao'),
    ]);
    assert.deepEqual(respostas.map((r) => r.status), [200, 200]);
    assert.deepEqual(respostas.map((r) => r.json.repetido).sort(), [false, true]);
    const emProducao = (await amb.historicoNoBanco(id)).filter((h) => h.para === 'em_producao');
    assert.equal(emProducao.length, 1);
  });

  it('status inválido ou fora da lista é 400', async () => {
    const id = await pedidoNoEstado('recebido');
    for (const para of ['finalizado', '', 7, null]) {
      const r = await amb.mudarStatus(amb.cookies.dona, id, para);
      assert.equal(r.status, 400, String(para));
      assert.equal(r.json.error, 'Status inválido.');
    }
    assert.equal(await amb.statusNoBanco(id), 'recebido');
  });

  it('campo de status ou de valor vindo do cliente é 400', async () => {
    const id = await pedidoNoEstado('recebido');
    const r = await amb.http('POST', `/api/pedidos/${id}/status`, amb.cookies.dona, { para: 'em_producao', pago_centavos: 0 });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'Campo não permitido neste pedido.');
    assert.equal(await amb.statusNoBanco(id), 'recebido');
  });

  it('motivo opcional de mudança de status entra no histórico; motivo longo demais é 400', async () => {
    const id = await pedidoNoEstado('recebido');
    const longo = await amb.mudarStatus(amb.cookies.dona, id, 'em_producao', 'x'.repeat(301));
    assert.equal(longo.status, 400);
    const ok = await amb.mudarStatus(amb.cookies.dona, id, 'em_producao', 'Encomenda da tarde');
    assert.equal(ok.status, 200);
    const hist = await amb.historicoNoBanco(id);
    assert.equal(hist[hist.length - 1].motivo, 'Encomenda da tarde');
  });
});

describe('cancelamento', () => {
  it('staff não cancela: 403 e status não muda', async () => {
    const id = await pedidoNoEstado('recebido');
    const r = await amb.cancelar(amb.cookies.atendente, id, 'Cliente desistiu');
    assert.equal(r.status, 403);
    assert.equal(r.json.error, MSG_PERMISSAO);
    assert.equal(await amb.statusNoBanco(id), 'recebido');
  });

  it('owner e manager cancelam de recebido, sinal_pago, em_producao e pronto', async () => {
    for (const de of ['recebido', 'sinal_pago', 'em_producao', 'pronto']) {
      for (const cookie of [amb.cookies.dona, amb.cookies.gerente]) {
        const id = await pedidoNoEstado(de);
        const r = await amb.cancelar(cookie, id, 'Cliente desistiu da encomenda');
        assert.equal(r.status, 200, `${de}: ${r.texto}`);
        assert.equal(r.json.repetido, false);
        assert.equal(r.json.pedido.status, 'cancelado');
        assert.equal(await amb.statusNoBanco(id), 'cancelado');
      }
    }
  });

  it('venda já entregue pode ser cancelada pela gestão (registrada errada); atendente não', async () => {
    const id = await pedidoNoEstado('entregue');
    assert.equal((await amb.cancelar(amb.cookies.atendente, id, 'Registrei errado')).status, 403);
    assert.equal(await amb.statusNoBanco(id), 'entregue');
    const r = await amb.cancelar(amb.cookies.dona, id, 'Registrei errado');
    assert.equal(r.status, 200, r.texto);
    assert.equal(await amb.statusNoBanco(id), 'cancelado');
  });

  it('motivo obrigatório: ausente, com 2 caracteres, com 301 ou não-texto é 400', async () => {
    const id = await pedidoNoEstado('recebido');
    for (const motivo of [undefined, 'ab', '   ', 'x'.repeat(301), 123]) {
      const r = await amb.cancelar(amb.cookies.dona, id, motivo);
      assert.equal(r.status, 400, String(motivo));
      assert.equal(r.json.error, MSG_MOTIVO_CANCEL);
    }
    assert.equal(await amb.statusNoBanco(id), 'recebido');
  });

  it('cancelar devolve o pago líquido como reembolso_pendente_centavos e NÃO reembolsa sozinho', async () => {
    const id = (await amb.pedidoSimples(amb.cookies.dona, manual, 1, { sinal_percentual: '50' })).id;
    await amb.pagar(amb.cookies.dona, id, { tipo: 'sinal', forma: 'pix', valor: '12,00', chave_idempotencia: nomeUnico('chave-cancel-pago') });
    const r = await amb.cancelar(amb.cookies.dona, id, 'Cliente desistiu');
    assert.equal(r.status, 200);
    assert.equal(r.json.reembolso_pendente_centavos, 1200);
    assert.equal(await amb.pagoNoBanco(id), 1200, 'o pago continua registrado até o reembolso ser lançado');
    assert.equal(await amb.pagamentosNoBanco(id), 1, 'nenhum reembolso foi criado sozinho');
  });

  it('cancelar de novo devolve 200 repetido, sem nova transição nem novo histórico', async () => {
    const id = await pedidoNoEstado('recebido');
    await amb.cancelar(amb.cookies.dona, id, 'Cliente desistiu');
    const antes = (await amb.historicoNoBanco(id)).length;
    const r = await amb.cancelar(amb.cookies.dona, id, 'Outro motivo');
    assert.equal(r.status, 200);
    assert.equal(r.json.repetido, true);
    assert.equal((await amb.historicoNoBanco(id)).length, antes);
  });

  it('por /status, cancelado é recusado com a mensagem de cancelamento', async () => {
    const id = await pedidoNoEstado('recebido');
    const r = await amb.mudarStatus(amb.cookies.dona, id, 'cancelado');
    assert.equal(r.status, 409);
    assert.equal(r.json.error, MSG_USE_CANCELAMENTO);
    assert.equal(await amb.statusNoBanco(id), 'recebido');
  });

  it('pedido cancelado grava o motivo no pedido e no histórico, e o log de atividade', async () => {
    const id = await pedidoNoEstado('recebido');
    await amb.cancelar(amb.cookies.dona, id, 'Pedido duplicado no sistema');
    const detalhe = await amb.verPedido(amb.cookies.dona, id);
    assert.equal(detalhe.json.cancelado_motivo, 'Pedido duplicado no sistema');
    const hist = await amb.historicoNoBanco(id);
    assert.equal(hist[hist.length - 1].para, 'cancelado');
    assert.equal(hist[hist.length - 1].motivo, 'Pedido duplicado no sistema');
    const { rows } = await amb.pool.query(
      "SELECT count(*)::int AS n FROM activity_logs WHERE organization_id = $1 AND acao = 'pedido_cancelado' AND detalhes->>'pedido_id' = $2::text",
      [amb.ids.orgA, id]
    );
    assert.equal(rows[0].n, 1);
  });
});

describe('histórico e atividade', () => {
  it('fluxo completo grava o histórico na ordem, com quem fez e o motivo', async () => {
    const p = await amb.pedidoSimples(amb.cookies.dona, manual, 1, { sinal_percentual: '50' });
    const id = p.id;
    await amb.pagar(amb.cookies.dona, id, { tipo: 'sinal', forma: 'pix', valor: '10,00', chave_idempotencia: nomeUnico('chave-fluxo-sinal') });
    assert.equal((await amb.mudarStatus(amb.cookies.atendente, id, 'em_producao')).status, 200);
    assert.equal((await amb.mudarStatus(amb.cookies.atendente, id, 'pronto')).status, 200);
    await amb.pagar(amb.cookies.dona, id, { tipo: 'saldo', forma: 'cartao', valor: '10,00', chave_idempotencia: nomeUnico('chave-fluxo-saldo') });
    assert.equal((await amb.mudarStatus(amb.cookies.atendente, id, 'entregue')).status, 200);

    const hist = await amb.historicoNoBanco(id);
    assert.deepEqual(hist.map((h) => [h.de, h.para]), [
      [null, 'recebido'],
      ['recebido', 'sinal_pago'],
      ['sinal_pago', 'em_producao'],
      ['em_producao', 'pronto'],
      ['pronto', 'entregue'],
    ]);
    assert.equal(hist[1].por, amb.ids.dona, 'o sinal automático é atribuído a quem pagou');
    assert.equal(hist[2].por, amb.ids.atendente, 'quem avançou fica registrado');
    const detalhe = await amb.verPedido(amb.cookies.dona, id);
    assert.deepEqual(detalhe.json.historico.map((h) => h.para), hist.map((h) => h.para));
  });

  it('cada transição grava activity_logs com o pedido, sem dado pessoal', async () => {
    const id = await pedidoNoEstado('recebido');
    await amb.mudarStatus(amb.cookies.dona, id, 'em_producao');
    const { rows } = await amb.pool.query(
      "SELECT detalhes FROM activity_logs WHERE organization_id = $1 AND acao = 'pedido_status' AND detalhes->>'pedido_id' = $2::text",
      [amb.ids.orgA, id]
    );
    assert.equal(rows.length, 1);
    assert.deepEqual(Object.keys(rows[0].detalhes).sort(), ['de', 'para', 'pedido_id']);
  });
});

describe('visibilidade de custo (R-085)', () => {
  it('staff não recebe nenhum campo de custo no detalhe, na lista nem nas respostas de escrita', async () => {
    const p = await amb.pedidoSimples(amb.cookies.dona, manual, 2);
    const detalhe = await amb.verPedido(amb.cookies.atendente, p.id);
    assert.equal(detalhe.status, 200);
    for (const campo of CAMPOS_CUSTO) assert.equal(campo in detalhe.json, false, campo);
    for (const campo of CAMPOS_CUSTO_ITEM) assert.equal(campo in detalhe.json.itens[0], false, campo);
    assert.equal(detalhe.json.itens[0].preco_unitario_centavos, 2000, 'preço continua visível para a equipe');

    const lista = await amb.listarPedidos(amb.cookies.atendente);
    assert.equal(lista.status, 200);
    for (const campo of CAMPOS_CUSTO) assert.equal(campo in lista.json.items[0], false, campo);

    const criado = await amb.criarPedido(amb.cookies.atendente, {
      tipo_entrega: 'retirada',
      itens: [{ product_id: manual, quantidade: 1 }],
    });
    assert.equal(criado.status, 201);
    for (const campo of CAMPOS_CUSTO) assert.equal(campo in criado.json, false, campo);

    const pago = await amb.pagar(amb.cookies.atendente, criado.json.id, {
      tipo: 'sinal', forma: 'pix', valor: '5,00', chave_idempotencia: nomeUnico('chave-vis-staff'),
    });
    assert.equal(pago.status, 201);
    for (const campo of CAMPOS_CUSTO) assert.equal(campo in pago.json.pedido, false, campo);

    const status = await amb.mudarStatus(amb.cookies.atendente, p.id, 'em_producao');
    assert.equal(status.status, 200);
    for (const campo of CAMPOS_CUSTO) assert.equal(campo in status.json.pedido, false, campo);
  });

  it('owner e manager veem custo, lucro e custo por item e por opção', async () => {
    const p = await amb.pedidoSimples(amb.cookies.dona, manual, 2);
    for (const cookie of [amb.cookies.dona, amb.cookies.gerente]) {
      const detalhe = await amb.verPedido(cookie, p.id);
      assert.equal(detalhe.json.custo_total_centavos, 2000);
      assert.equal(detalhe.json.lucro_centavos, 2000);
      assert.equal(detalhe.json.custo_conhecido, true);
      assert.equal(detalhe.json.itens[0].custo_unitario_centavos, 1000);
      assert.equal(detalhe.json.itens[0].custo_total_centavos, 2000);
    }
  });

  it('owner vê o custo também na resposta de cancelamento; staff não tem como cancelar', async () => {
    const p = await amb.pedidoSimples(amb.cookies.dona, manual, 1);
    const negado = await amb.cancelar(amb.cookies.atendente, p.id, 'Cliente desistiu');
    assert.equal(negado.status, 403);
    const ok = await amb.cancelar(amb.cookies.dona, p.id, 'Cliente desistiu');
    assert.equal(ok.status, 200);
    assert.equal(ok.json.pedido.custo_total_centavos, 1000);
  });
});

describe('papéis das transições', () => {
  it('staff avança os estados normalmente (recebido -> em_producao -> pronto)', async () => {
    const id = await pedidoNoEstado('recebido');
    assert.equal((await amb.mudarStatus(amb.cookies.atendente, id, 'em_producao')).status, 200);
    assert.equal((await amb.mudarStatus(amb.cookies.atendente, id, 'pronto')).status, 200);
    assert.equal(await amb.statusNoBanco(id), 'pronto');
  });
});

describe('isolamento entre lojas', () => {
  it('outra loja não muda status, não cancela e não vê pedido alheio: 404 e nada muda', async () => {
    const id = await pedidoNoEstado('recebido');
    const mudar = await amb.mudarStatus(amb.cookies.donoB, id, 'em_producao');
    assert.equal(mudar.status, 404);
    assert.equal(mudar.json.error, MSG_NAO_ENCONTRADO);
    const cancelar = await amb.cancelar(amb.cookies.donoB, id, 'Cancelamento alheio');
    assert.equal(cancelar.status, 404);
    assert.equal((await amb.verPedido(amb.cookies.donoB, id)).status, 404);
    assert.equal(await amb.statusNoBanco(id), 'recebido');
    assert.equal((await amb.historicoNoBanco(id)).length, 1);
  });

  it('id inválido é 400 nas duas rotas, e inexistente é 404', async () => {
    assert.equal((await amb.http('POST', '/api/pedidos/abc/status', amb.cookies.dona, { para: 'em_producao' })).status, 400);
    assert.equal((await amb.http('POST', '/api/pedidos/abc/cancelar', amb.cookies.dona, { motivo: 'Motivo válido' })).status, 400);
    assert.equal((await amb.mudarStatus(amb.cookies.dona, 999999999, 'em_producao')).status, 404);
    assert.equal((await amb.cancelar(amb.cookies.dona, 999999999, 'Motivo válido')).status, 404);
  });
});
