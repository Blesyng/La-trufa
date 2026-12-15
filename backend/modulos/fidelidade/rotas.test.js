'use strict';
/**
 * Testes HTTP de /api/fidelidade contra o Postgres descartável (npm test): token do cliente,
 * limite de tentativas erradas, uso único concorrente, validade, código por pedido (sabores),
 * resgate de prêmio, ajuste manual e isolamento entre lojas.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const { criarApp } = require('../../index');
const publico = require('./publico');
const { emitirAccess } = require('../../utils/tokens');
const {
  LIMITE_ALTO, criarBanco, subir, chamar, criarOrganizacao, criarUsuario,
} = require('../../tests/tenant/ambiente');

let banco;
let base;
let fechar;
let n = 0;
const A = {};
const B = {};

const cookieDe = (id) => ({ ladoces_access: emitirAccess({ id }) });

/** Chamada pública com token e IP simulado (trust proxy = 1 nos testes). */
async function pub(metodo, caminho, { token, headerToken = 'authorization', ip = '10.0.0.1', corpo } = {}) {
  const cab = { 'x-forwarded-for': ip };
  if (token) {
    if (headerToken === 'authorization') cab.authorization = `Bearer ${token}`;
    else cab[headerToken] = token;
  }
  if (corpo !== undefined) cab['content-type'] = 'application/json';
  const res = await fetch(base + caminho, {
    method: metodo, headers: cab, body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  const texto = await res.text();
  let json = null;
  try { json = JSON.parse(texto); } catch { json = null; }
  return { status: res.status, json, texto };
}

function ipNovo() {
  n += 1;
  return `10.${(n >> 8) & 255}.${n & 255}.9`;
}

async function cadastrar(slug, nome = 'Maria Cliente') {
  n += 1;
  const whatsapp = `1199${String(1000000 + n).slice(-7)}`;
  const r = await pub('POST', '/api/fidelidade/publico/cadastro', {
    ip: ipNovo(), corpo: { l: slug, nome, whatsapp },
  });
  assert.equal(r.status, 201, r.texto);
  return { token: r.json.token, whatsapp: `55${whatsapp}` };
}

async function gerar(cookies, corpo = { quantidade: 1 }) {
  const r = await chamar(base, 'POST', '/api/fidelidade/codigos', { cookies, corpo });
  assert.equal(r.status, 201, r.texto);
  return r.json.codigos;
}

// Por padrão é uma venda concretizada (entregue e paga), como a Venda rápida grava.
async function criarPedido(org, itens, canal = 'whatsapp', { status = 'entregue', pago = null, customerId = null } = {}) {
  n += 1;
  const total = itens.reduce((s, i) => s + i.qtd * i.preco, 0);
  const { rows } = await banco.pool.query(
    `INSERT INTO orders (organization_id, numero, customer_id, canal, tipo_entrega, subtotal_centavos, total_centavos, custo_total_centavos,
                         status, pago_centavos)
     VALUES ($1, $2, $3, $4, 'retirada', $5, $5, 250, $6, $7) RETURNING id, numero`,
    [org, n, customerId, canal, total, status, pago === null ? total : pago]
  );
  const id = Number(rows[0].id);
  for (const i of itens) {
    await banco.pool.query(
      `INSERT INTO order_items (organization_id, order_id, nome_produto, quantidade, preco_unitario_centavos,
                                custo_unitario_centavos, custo_total_centavos, total_centavos)
       VALUES ($1, $2, $3, $4, $5, 120, $6, $7)`,
      [org, id, i.nome, i.qtd, i.preco, i.qtd * 120, i.qtd * i.preco]
    );
  }
  return id;
}

async function criarProduto(org, {
  nome,
  descricao = null,
  categoria = 'Outros',
  preco = 600,
  custoManual = 200,
  preco99 = 800,
  margem = 30,
  foto = null,
  publicadoLoja = false,
  ativo = true,
  receitaId = null,
}) {
  const { rows } = await banco.pool.query(
    `INSERT INTO products
       (organization_id, nome, descricao, categoria, receita_id, custo_manual_centavos,
        preco_centavos, preco_99food_centavos, margem_minima_percentual, foto, publicado_loja, ativo)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING id`,
    [
      org, nome, descricao, categoria, receitaId, receitaId ? null : custoManual,
      preco, preco99, margem, foto, publicadoLoja, ativo,
    ]
  );
  return Number(rows[0].id);
}

async function movimentarEstoque(org, { itemTipo = 'produto', itemId, tipo = 'producao', deltaMilesimos, motivo = null }) {
  await banco.pool.query(
    `INSERT INTO stock_movements (organization_id, item_tipo, item_id, tipo, delta_milesimos, motivo)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [org, itemTipo, itemId, tipo, deltaMilesimos, motivo]
  );
}

async function leadId(cookies, whatsapp) {
  const r = await chamar(base, 'GET', '/api/fidelidade/leads', { cookies });
  return r.json.leads.find((l) => l.whatsapp === whatsapp).id;
}

describe('fidelidade: /api/fidelidade', () => {
  before(async () => {
    banco = await criarBanco('fidelidade');
    const { pool } = banco;
    A.org = await criarOrganizacao(pool, { nome: 'Loja A', slug: 'loja-a' });
    B.org = await criarOrganizacao(pool, { nome: 'Loja B', slug: 'loja-b' });
    A.cookies = cookieDe(await criarUsuario(pool, { org: A.org, email: 'a@fid.test', papel: 'owner', nome: 'A' }));
    A.managerCookies = cookieDe(await criarUsuario(pool, { org: A.org, email: 'am@fid.test', papel: 'manager', nome: 'AM' }));
    A.staffCookies = cookieDe(await criarUsuario(pool, { org: A.org, email: 'as@fid.test', papel: 'staff', nome: 'AS' }));
    B.cookies = cookieDe(await criarUsuario(pool, { org: B.org, email: 'b@fid.test', papel: 'owner', nome: 'B' }));
    ({ base, fechar } = await subir(criarApp({ pool, limites: LIMITE_ALTO, trustProxy: 1 })));
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  describe('token do cliente', () => {
    it('cadastro devolve token opaco; o banco guarda só o hash', async () => {
      const { token, whatsapp } = await cadastrar('loja-a');
      assert.ok(token.length >= 40);
      const { rows } = await banco.pool.query('SELECT token_hash FROM fidelidade_clientes WHERE whatsapp = $1', [whatsapp]);
      assert.notEqual(rows[0].token_hash, token);
      assert.match(rows[0].token_hash, /^[0-9a-f]{64}$/);
      const c = await pub('GET', '/api/fidelidade/publico/cartao', { token });
      assert.equal(c.status, 200);
      assert.equal(c.json.cliente.nome, 'Maria Cliente');
      assert.equal(c.json.cliente.selos_atuais, 0);
    });

    it('consulta sem token ou com token errado é 401 e nunca devolve nome por WhatsApp digitado', async () => {
      const { whatsapp } = await cadastrar('loja-a', 'Nome Secreto');
      const r = await pub('GET', `/api/fidelidade/publico/cartao?whatsapp=${whatsapp}`);
      assert.equal(r.status, 401);
      assert.ok(!r.texto.includes('Nome Secreto'));
      const r2 = await pub('GET', '/api/fidelidade/publico/cartao', { token: 'x'.repeat(43), ip: ipNovo() });
      assert.equal(r2.status, 401);
    });

    it('cadastrar de novo com WhatsApp existente é 409, sem token e sem dados', async () => {
      const { whatsapp } = await cadastrar('loja-a', 'Dona Original');
      const r = await pub('POST', '/api/fidelidade/publico/cadastro', {
        ip: ipNovo(), corpo: { l: 'loja-a', nome: 'Intruso', whatsapp },
      });
      assert.equal(r.status, 409);
      assert.ok(!('token' in r.json) && !r.texto.includes('Dona Original'));
    });

    it('link de acesso da painel troca o token (o antigo deixa de valer)', async () => {
      const { token, whatsapp } = await cadastrar('loja-a');
      const id = await leadId(A.cookies, whatsapp);
      const r = await chamar(base, 'POST', `/api/fidelidade/leads/${id}/link-acesso`, { cookies: A.cookies });
      assert.equal(r.status, 200);
      const novo = new URL(r.json.url).searchParams.get('acesso');
      assert.equal((await pub('GET', '/api/fidelidade/publico/cartao', { token, ip: ipNovo() })).status, 401);
      assert.equal((await pub('GET', '/api/fidelidade/publico/cartao', { token: novo })).status, 200);
    });
  });

  describe('limite de tentativas erradas', () => {
    it('5 erradas bloqueiam (429) até o código certo; só falhas contam', async () => {
      const { token } = await cadastrar('loja-a');
      const ip = ipNovo();
      const [cod] = await gerar(A.cookies);
      // Acertos não contam: validar 3 códigos bons em seguida não bloqueia.
      for (let i = 0; i < 3; i++) {
        const [c] = await gerar(A.cookies);
        assert.equal((await pub('POST', '/api/fidelidade/publico/validar', { token, ip, corpo: { codigo: c.codigo } })).status, 200);
      }
      for (let i = 0; i < 5; i++) {
        const r = await pub('POST', '/api/fidelidade/publico/validar', { token, ip, corpo: { codigo: 'ZZZZ' } });
        assert.equal(r.status, 400, `tentativa ${i + 1}`);
      }
      const bloqueada = await pub('POST', '/api/fidelidade/publico/validar', { token, ip, corpo: { codigo: cod.codigo } });
      assert.equal(bloqueada.status, 429);
    });

    it('o limite é por WhatsApp/cliente: outro IP do mesmo cliente também bloqueia; outro cliente segue livre', async () => {
      const a = await cadastrar('loja-a');
      const b = await cadastrar('loja-a');
      for (let i = 0; i < 5; i++) {
        await pub('POST', '/api/fidelidade/publico/validar', { token: a.token, ip: ipNovo(), corpo: { codigo: 'QQQQ' } });
      }
      const [c] = await gerar(A.cookies);
      const mesmoClienteOutroIp = await pub('POST', '/api/fidelidade/publico/validar', {
        token: a.token, ip: ipNovo(), corpo: { codigo: c.codigo },
      });
      assert.equal(mesmoClienteOutroIp.status, 429);
      const outro = await pub('POST', '/api/fidelidade/publico/validar', { token: b.token, ip: ipNovo(), corpo: { codigo: c.codigo } });
      assert.equal(outro.status, 200);
    });

    it('cadastro duplicado repetido pelo mesmo IP bloqueia por IP', async () => {
      const { whatsapp } = await cadastrar('loja-a');
      const ip = ipNovo();
      for (let i = 0; i < 5; i++) {
        const r = await pub('POST', '/api/fidelidade/publico/cadastro', { ip, corpo: { l: 'loja-a', nome: 'X Y', whatsapp } });
        assert.equal(r.status, 409);
      }
      const r = await pub('POST', '/api/fidelidade/publico/cadastro', { ip, corpo: { l: 'loja-a', nome: 'X Y', whatsapp } });
      assert.equal(r.status, 429);
    });
  });

  describe('código: uso único, validade, cancelamento', () => {
    it('validade de 15 dias por padrão e 4 caracteres sem ambiguidade', async () => {
      const [c] = await gerar(A.cookies);
      assert.match(c.codigo, /^[2-9A-HJKMNP-Z]{4}$/);
      const dias = (new Date(c.expira_em) - new Date(c.gerado_em)) / 86400000;
      assert.ok(Math.abs(dias - 15) < 0.01, `dias=${dias}`);
    });

    it('uso único atômico: 8 validações simultâneas do mesmo código dão exatamente 1 selo', async () => {
      const clientes = [];
      for (let i = 0; i < 4; i++) clientes.push(await cadastrar('loja-a'));
      const [c] = await gerar(A.cookies);
      const respostas = await Promise.all(
        clientes.flatMap((cl) => [0, 1].map(() =>
          pub('POST', '/api/fidelidade/publico/validar', { token: cl.token, ip: ipNovo(), corpo: { codigo: c.codigo } })))
      );
      assert.equal(respostas.filter((r) => r.status === 200).length, 1);
      const { rows } = await banco.pool.query(
        'SELECT sum(selos_atuais)::int AS s FROM fidelidade_clientes WHERE token_hash = ANY($1)',
        [clientes.map((cl) => require('node:crypto').createHash('sha256').update(cl.token).digest('hex'))]
      );
      assert.equal(rows[0].s, 1);
    });

    it('recusa e resgate não pedem uma segunda conexão segurando a primeira (travava o servidor)', async () => {
      const { token } = await cadastrar('loja-a');
      const [c] = await gerar(A.cookies);
      await banco.pool.query('UPDATE fidelidade_codigos SET cancelado_em = now() WHERE id = $1', [c.id]);
      await banco.pool.query('UPDATE fidelidade_clientes SET selos_atuais = 50 WHERE token_hash = $1',
        [require('node:crypto').createHash('sha256').update(token).digest('hex')]);
      // Uma conexão só: se o código pedir outra enquanto segura esta, estoura o tempo em vez de passar.
      const unica = new Pool({ connectionString: banco.url, max: 1, connectionTimeoutMillis: 2000 });
      try {
        await assert.rejects(publico.validarCodigo(unica, token, c.codigo, ipNovo()), /cancelado pela loja/);
        assert.ok((await publico.resgatar(unica, token, ipNovo())).resgate.codigo);
      } finally {
        await unica.end();
      }
    });

    it('expirado, já usado e cancelado têm mensagens claras', async () => {
      const { token } = await cadastrar('loja-a');
      const [exp, usado, canc] = await gerar(A.cookies, { quantidade: 3 });
      await banco.pool.query(`UPDATE fidelidade_codigos SET expira_em = now() - interval '1 hour' WHERE id = $1`, [exp.id]);
      const r1 = await pub('POST', '/api/fidelidade/publico/validar', { token, ip: ipNovo(), corpo: { codigo: exp.codigo } });
      assert.equal(r1.status, 400);
      assert.match(r1.json.error, /expirou/);

      assert.equal((await pub('POST', '/api/fidelidade/publico/validar', { token, ip: ipNovo(), corpo: { codigo: usado.codigo } })).status, 200);
      const r2 = await pub('POST', '/api/fidelidade/publico/validar', { token, ip: ipNovo(), corpo: { codigo: usado.codigo.toLowerCase() } });
      assert.match(r2.json.error, /já foi usado/);

      const cancel = await chamar(base, 'POST', `/api/fidelidade/codigos/${canc.id}/cancelar`, { cookies: A.cookies });
      assert.equal(cancel.status, 200);
      const r3 = await pub('POST', '/api/fidelidade/publico/validar', { token, ip: ipNovo(), corpo: { codigo: canc.codigo } });
      assert.match(r3.json.error, /cancelado/);
    });

    it('lista de códigos filtra por status e por dia', async () => {
      // O filtro é pelo dia de Brasília; em UTC o teste falhava das 21h à meia-noite.
      const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
      const todos = await chamar(base, 'GET', `/api/fidelidade/codigos?dia=${dia}`, { cookies: A.cookies });
      assert.equal(todos.status, 200);
      const statusVistos = new Set(todos.json.codigos.map((c) => c.status));
      assert.ok(statusVistos.has('validado') && statusVistos.has('aberto'));
      const abertos = await chamar(base, 'GET', '/api/fidelidade/codigos?status=aberto', { cookies: A.cookies });
      assert.ok(abertos.json.codigos.every((c) => c.status === 'aberto'));
      assert.equal((await chamar(base, 'GET', '/api/fidelidade/codigos?status=xx', { cookies: A.cookies })).status, 400);
    });
  });

  describe('código por pedido (contrato com Vendas)', () => {
    it('POST {pedido_id} devolve { codigos:[{codigo, expira_em}] }, é idempotente e liga o pedido ao cliente na validação', async () => {
      const pedido = await criarPedido(A.org, [
        { nome: 'Maracujá', qtd: 3, preco: 500 }, { nome: 'Ninho', qtd: 1, preco: 600 },
      ], '99food');
      const r = await chamar(base, 'POST', '/api/fidelidade/codigos', { cookies: A.cookies, corpo: { pedido_id: pedido } });
      assert.equal(r.status, 201, r.texto);
      assert.equal(r.json.codigos.length, 1);
      assert.ok(r.json.codigos[0].codigo && r.json.codigos[0].expira_em);
      const de_novo = await chamar(base, 'POST', '/api/fidelidade/codigos', { cookies: A.cookies, corpo: { pedido_id: pedido } });
      assert.equal(de_novo.json.codigos[0].codigo, r.json.codigos[0].codigo);

      const cli = await cadastrar('loja-a', 'Joana Doces');
      const v = await pub('POST', '/api/fidelidade/publico/validar', {
        token: cli.token, ip: ipNovo(), corpo: { codigo: r.json.codigos[0].codigo },
      });
      assert.equal(v.status, 200);
      assert.equal(v.json.cliente.selos_atuais, 1);

      const { rows } = await banco.pool.query(
        `SELECT c.nome, c.telefone FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = $1`, [pedido]
      );
      assert.equal(rows[0].telefone, cli.whatsapp);

      // 2º pedido do mesmo sabor favorito
      const p2 = await criarPedido(A.org, [{ nome: 'Maracujá', qtd: 2, preco: 500 }]);
      const [c2] = await gerar(A.cookies, { pedido_id: p2 });
      await pub('POST', '/api/fidelidade/publico/validar', { token: cli.token, ip: ipNovo(), corpo: { codigo: c2.codigo } });

      const id = await leadId(A.cookies, cli.whatsapp);
      const lead = await chamar(base, 'GET', `/api/fidelidade/leads/${id}`, { cookies: A.cookies });
      assert.equal(lead.json.lead.sabor_favorito, 'Maracujá');
      assert.equal(Number(lead.json.lead.total_gasto_centavos), 3 * 500 + 600 + 2 * 500);

      // Encomenda com só o sinal pago (ainda não entregue) NÃO entra no total gasto.
      const p3 = await criarPedido(A.org, [{ nome: 'Ninho', qtd: 4, preco: 600 }], 'whatsapp', { status: 'sinal_pago', pago: 1200 });
      const [c3] = await gerar(A.cookies, { pedido_id: p3 });
      await pub('POST', '/api/fidelidade/publico/validar', { token: cli.token, ip: ipNovo(), corpo: { codigo: c3.codigo } });
      const depois = await chamar(base, 'GET', `/api/fidelidade/leads/${id}`, { cookies: A.cookies });
      assert.equal(Number(depois.json.lead.total_gasto_centavos), 3 * 500 + 600 + 2 * 500);
      assert.equal(lead.json.lead.historico.length, 2);
      assert.equal(lead.json.lead.historico.find((h) => h.canal === '99food').sabores, '3x Maracujá, 1x Ninho');

      const lista = await chamar(base, 'GET', '/api/fidelidade/codigos?status=validado', { cookies: A.cookies });
      const linha = lista.json.codigos.find((c) => Number(c.pedido_id) === pedido);
      assert.equal(linha.sabores, '3x Maracujá, 1x Ninho');
      assert.equal(linha.canal, '99food');
      assert.equal(linha.usado_por_nome, 'Joana Doces');

      const ins = await chamar(base, 'GET', '/api/fidelidade/insights', { cookies: A.cookies });
      assert.equal(ins.json.sabores_geral[0].sabor, 'Maracujá');
      assert.equal(ins.json.sabores_geral[0].quantidade, 5);
      assert.equal(ins.json.sabores_por_canal['99food'][0].sabor, 'Maracujá');
    });

    it('pedido de outra loja ou inexistente é 404', async () => {
      const pedidoB = await criarPedido(B.org, [{ nome: 'X', qtd: 1, preco: 100 }]);
      const r = await chamar(base, 'POST', '/api/fidelidade/codigos', { cookies: A.cookies, corpo: { pedido_id: pedidoB } });
      assert.equal(r.status, 404);
      assert.equal((await chamar(base, 'POST', '/api/fidelidade/codigos', { cookies: A.cookies, corpo: { pedido_id: 999999 } })).status, 404);
    });
  });

  describe('ajuste manual e resgate do prêmio', () => {
    it('ajuste exige motivo, não deixa negativo e vai para o histórico', async () => {
      const { whatsapp } = await cadastrar('loja-a');
      const id = await leadId(A.cookies, whatsapp);
      const url = `/api/fidelidade/leads/${id}/ajuste`;
      assert.equal((await chamar(base, 'POST', url, { cookies: A.cookies, corpo: { delta: 2 } })).status, 400);
      assert.equal((await chamar(base, 'POST', url, { cookies: A.cookies, corpo: { delta: -1, motivo: 'erro' } })).status, 409);
      const ok = await chamar(base, 'POST', url, { cookies: A.cookies, corpo: { delta: 3, motivo: 'Bônus de aniversário' } });
      assert.equal(ok.status, 200);
      assert.equal(ok.json.cliente.selos_atuais, 3);
      const { rows } = await banco.pool.query(
        `SELECT tipo, quantidade, motivo FROM fidelidade_movimentos WHERE cliente_id = $1`, [id]
      );
      assert.deepEqual(rows[0], { tipo: 'ajuste', quantidade: 3, motivo: 'Bônus de aniversário' });
    });

    it('resgate: só com selos suficientes, gera código de uso único e a baixa é atômica', async () => {
      const { token, whatsapp } = await cadastrar('loja-a');
      const id = await leadId(A.cookies, whatsapp);
      const antes = await pub('POST', '/api/fidelidade/publico/resgatar', { token, ip: ipNovo() });
      assert.equal(antes.status, 409);

      await chamar(base, 'POST', `/api/fidelidade/leads/${id}/ajuste`, { cookies: A.cookies, corpo: { delta: 10, motivo: 'Teste do prêmio' } });
      const cartao = await pub('GET', '/api/fidelidade/publico/cartao', { token });
      assert.equal(cartao.json.cliente.premio_disponivel, true);

      const r = await pub('POST', '/api/fidelidade/publico/resgatar', { token, ip: ipNovo() });
      assert.equal(r.status, 200, r.texto);
      assert.match(r.json.resgate.codigo, /^[2-9A-HJKMNP-Z]{6}$/);
      assert.equal(r.json.cliente.selos_atuais, 0);

      const baixas = await Promise.all([0, 1, 2].map(() =>
        chamar(base, 'POST', '/api/fidelidade/resgates/validar', { cookies: A.cookies, corpo: { codigo: r.json.resgate.codigo } })));
      assert.equal(baixas.filter((b) => b.status === 200).length, 1);

      const lista = await chamar(base, 'GET', '/api/fidelidade/resgates', { cookies: A.cookies });
      assert.ok(lista.json.resgates.find((x) => x.codigo === r.json.resgate.codigo).usado_em);
    });

    it('insights: perto do prêmio (8-9) e sumidos (30+ dias) com texto de WhatsApp', async () => {
      const perto = await cadastrar('loja-a', 'Carlos Perto');
      const sumido = await cadastrar('loja-a', 'Sônia Sumida');
      const idP = await leadId(A.cookies, perto.whatsapp);
      const idS = await leadId(A.cookies, sumido.whatsapp);
      await chamar(base, 'POST', `/api/fidelidade/leads/${idP}/ajuste`, { cookies: A.cookies, corpo: { delta: 9, motivo: 'Teste perto' } });
      await chamar(base, 'POST', `/api/fidelidade/leads/${idS}/ajuste`, { cookies: A.cookies, corpo: { delta: 4, motivo: 'Teste sumido' } });
      await banco.pool.query(`UPDATE fidelidade_clientes SET created_at = now() - interval '45 days' WHERE id = $1`, [idS]);
      const r = await chamar(base, 'GET', '/api/fidelidade/insights', { cookies: A.cookies });
      assert.ok(r.json.perto_do_premio.find((c) => c.nome === 'Carlos Perto' && c.faltam === 1));
      const s = r.json.sumidos.find((c) => c.nome === 'Sônia Sumida');
      assert.equal(s.texto_whatsapp, 'Oi, Sônia! Saudade de você por aqui \u{1F36B} Você já tem 4 selos no Cartão Fidelidade La Truffa — faltam só 6 para ganhar seu dindin grátis!');
    });
  });

  describe('isolamento entre lojas e loja por slug', () => {
    it('painel da loja B não vê nem mexe em dados da loja A', async () => {
      const { whatsapp } = await cadastrar('loja-a', 'Só da Loja A');
      const id = await leadId(A.cookies, whatsapp);
      const [cod] = await gerar(A.cookies);
      const leadsB = await chamar(base, 'GET', '/api/fidelidade/leads', { cookies: B.cookies });
      assert.ok(!leadsB.texto.includes('Só da Loja A'));
      assert.equal((await chamar(base, 'GET', `/api/fidelidade/leads/${id}`, { cookies: B.cookies })).status, 404);
      assert.equal((await chamar(base, 'POST', `/api/fidelidade/leads/${id}/ajuste`, { cookies: B.cookies, corpo: { delta: 1, motivo: 'invasão' } })).status, 404);
      assert.equal((await chamar(base, 'POST', `/api/fidelidade/leads/${id}/link-acesso`, { cookies: B.cookies })).status, 404);
      assert.equal((await chamar(base, 'POST', `/api/fidelidade/codigos/${cod.id}/cancelar`, { cookies: B.cookies })).status, 409);
      const codsB = await chamar(base, 'GET', '/api/fidelidade/codigos', { cookies: B.cookies });
      assert.ok(!codsB.json.codigos.some((c) => c.codigo === cod.codigo && c.id === cod.id));
    });

    it('código da loja A não vale para cliente da loja B', async () => {
      const clienteB = await cadastrar('loja-b');
      const [cod] = await gerar(A.cookies);
      const r = await pub('POST', '/api/fidelidade/publico/validar', { token: clienteB.token, ip: ipNovo(), corpo: { codigo: cod.codigo } });
      assert.equal(r.status, 400);
    });

    it('sem slug e com duas lojas ativas: 400; com slug: config da loja; slug inexistente: 404; uma loja só: padrão', async () => {
      assert.equal((await pub('GET', '/api/fidelidade/publico/config')).status, 400);
      const ok = await pub('GET', '/api/fidelidade/publico/config?l=loja-b');
      assert.equal(ok.json.loja.nome, 'Loja B');
      assert.equal((await pub('GET', '/api/fidelidade/publico/config?l=nao-existe')).status, 404);
      await banco.pool.query('UPDATE organizations SET ativa = false WHERE id = $1', [B.org]);
      const unica = await pub('GET', '/api/fidelidade/publico/config');
      await banco.pool.query('UPDATE organizations SET ativa = true WHERE id = $1', [B.org]);
      assert.equal(unica.status, 200);
      assert.equal(unica.json.loja.slug, 'loja-a');
      assert.equal(unica.json.config.selos_necessarios, 10);
    });

    it('config: URL pública padrão e validação', async () => {
      const r = await chamar(base, 'GET', '/api/fidelidade/config', { cookies: A.cookies });
      assert.equal(r.json.config.url_publica, 'https://la-truffas.andersonfsantos.com/fidelidade');
      const ruim = await chamar(base, 'PUT', '/api/fidelidade/config', { cookies: A.cookies, corpo: { url_publica: 'javascript:alert(1)' } });
      assert.equal(ruim.status, 400);
    });

    it('rotas do painel exigem login', async () => {
      assert.equal((await chamar(base, 'GET', '/api/fidelidade/leads')).status, 401);
      assert.equal((await chamar(base, 'POST', '/api/fidelidade/codigos', { corpo: { quantidade: 1 } })).status, 401);
    });
  });

  describe('portal do cliente: dados públicos da loja no config', () => {
    it('avaliacao_google_url: aceita hosts do Google em https, normaliza vazio e rejeita o resto com 400', async () => {
      const patch = (valor) => chamar(base, 'PATCH', '/api/fidelidade/config', { cookies: A.cookies, corpo: { avaliacao_google_url: valor } });
      const ok = await patch('  https://g.page/r/CUh4RKceQHFKEAE/review ');
      assert.equal(ok.status, 200, ok.texto);
      assert.equal(ok.json.config.avaliacao_google_url, 'https://g.page/r/CUh4RKceQHFKEAE/review');
      for (const valido of ['https://maps.app.goo.gl/abc123', 'https://www.google.com/maps/place/x', 'https://search.google.com/local/writereview?placeid=abc']) {
        assert.equal((await patch(valido)).status, 200, valido);
      }
      for (const ruim of ['http://g.page/r/x/review', 'https://evil.com/g.page', 'https://g.page.evil.com/x', 'javascript:alert(1)', 'g.page/r/x', 'https://user:senha@g.page/x', 42]) {
        const r = await patch(ruim);
        assert.equal(r.status, 400, String(ruim));
        assert.match(r.json.error, /Link de avaliação inválido/);
      }
      // Aceito por último continua gravado; público e cartão devolvem o campo.
      const pubCfg = await pub('GET', '/api/fidelidade/publico/config?l=loja-a', { ip: ipNovo() });
      assert.equal(pubCfg.json.config.avaliacao_google_url, 'https://search.google.com/local/writereview?placeid=abc');
      const { token } = await cadastrar('loja-a', 'Cliente Google');
      const cartao = await pub('GET', '/api/fidelidade/publico/cartao', { token, headerToken: 'x-fidelidade-token', ip: ipNovo() });
      assert.equal(cartao.json.config.avaliacao_google_url, 'https://search.google.com/local/writereview?placeid=abc');
      const painelCfg = await chamar(base, 'GET', '/api/fidelidade/config', { cookies: A.cookies });
      assert.equal(painelCfg.json.config.avaliacao_google_url, 'https://search.google.com/local/writereview?placeid=abc');
      // Vazio limpa; Loja B nunca vê o link da A.
      assert.equal((await patch('  ')).json.config.avaliacao_google_url, null);
      const pubB = await pub('GET', '/api/fidelidade/publico/config?l=loja-b', { ip: ipNovo() });
      assert.equal(pubB.json.config.avaliacao_google_url, null);
    });

    it('validar código: mensagens específicas (tamanho errado, inexistente, validade configurada)', async () => {
      const { token } = await cadastrar('loja-a', 'Cliente Msgs');
      const curto = await pub('POST', '/api/fidelidade/publico/validar', { token, ip: ipNovo(), corpo: { codigo: 'AB' } });
      assert.equal(curto.status, 400);
      assert.match(curto.json.error, /4 letras ou números/);
      const inexistente = await pub('POST', '/api/fidelidade/publico/validar', { token, ip: ipNovo(), corpo: { codigo: 'ZZZZ' } });
      assert.equal(inexistente.status, 400);
      assert.match(inexistente.json.error, /não encontrado/);
      const [exp] = await gerar(A.cookies, { quantidade: 1 });
      await banco.pool.query(`UPDATE fidelidade_codigos SET expira_em = now() - interval '1 hour' WHERE id = $1`, [exp.id]);
      const r = await pub('POST', '/api/fidelidade/publico/validar', { token, ip: ipNovo(), corpo: { codigo: exp.codigo } });
      assert.match(r.json.error, /^Este código expirou em \d{2}\/\d{2}\/\d{4}\./);
    });

    it('PATCH /config atualiza e normaliza whatsapp_loja, instagram_loja, horario_funcionamento e mensagem_cliente', async () => {
      const r = await chamar(base, 'PATCH', '/api/fidelidade/config', {
        cookies: A.cookies,
        corpo: {
          whatsapp_loja: '(11) 98765-4321',
          instagram_loja: '@@latruffa.doces ',
          horario_funcionamento: 'Seg a Sáb, 10h às 20h',
          mensagem_cliente: 'Faça seu pedido pelo WhatsApp e acumule selos!',
        },
      });
      assert.equal(r.status, 200, r.texto);
      assert.equal(r.json.config.whatsapp_loja, '5511987654321');
      assert.equal(r.json.config.instagram_loja, 'latruffa.doces');
      assert.equal(r.json.config.horario_funcionamento, 'Seg a Sáb, 10h às 20h');
      assert.equal(r.json.config.mensagem_cliente, 'Faça seu pedido pelo WhatsApp e acumule selos!');

      // GET /config, GET /publico/config e GET /publico/cartao refletem os 4 campos.
      const painelCfg = await chamar(base, 'GET', '/api/fidelidade/config', { cookies: A.cookies });
      assert.equal(painelCfg.status, 200);
      assert.equal(painelCfg.json.config.whatsapp_loja, '5511987654321');
      assert.equal(painelCfg.json.config.instagram_loja, 'latruffa.doces');
      assert.equal(painelCfg.json.config.horario_funcionamento, 'Seg a Sáb, 10h às 20h');
      assert.equal(painelCfg.json.config.mensagem_cliente, 'Faça seu pedido pelo WhatsApp e acumule selos!');

      const pubCfg = await pub('GET', '/api/fidelidade/publico/config?l=loja-a', { ip: ipNovo() });
      assert.equal(pubCfg.status, 200);
      assert.equal(pubCfg.json.config.whatsapp_loja, '5511987654321');
      assert.equal(pubCfg.json.config.instagram_loja, 'latruffa.doces');
      assert.equal(pubCfg.json.config.horario_funcionamento, 'Seg a Sáb, 10h às 20h');
      assert.equal(pubCfg.json.config.mensagem_cliente, 'Faça seu pedido pelo WhatsApp e acumule selos!');

      const { token } = await cadastrar('loja-a', 'Cliente Portal');
      const cartao = await pub('GET', '/api/fidelidade/publico/cartao', {
        token,
        headerToken: 'x-fidelidade-token',
        ip: ipNovo(),
      });
      assert.equal(cartao.status, 200);
      assert.equal(cartao.json.config.whatsapp_loja, '5511987654321');
      assert.equal(cartao.json.config.instagram_loja, 'latruffa.doces');
      assert.equal(cartao.json.config.horario_funcionamento, 'Seg a Sáb, 10h às 20h');
      assert.equal(cartao.json.config.mensagem_cliente, 'Faça seu pedido pelo WhatsApp e acumule selos!');

      // Isolamento: Loja B continua com os campos nulos.
      const pubCfgB = await pub('GET', '/api/fidelidade/publico/config?l=loja-b', { ip: ipNovo() });
      assert.equal(pubCfgB.status, 200);
      assert.equal(pubCfgB.json.config.whatsapp_loja, null);
      assert.equal(pubCfgB.json.config.instagram_loja, null);
      assert.equal(pubCfgB.json.config.horario_funcionamento, null);
      assert.equal(pubCfgB.json.config.mensagem_cliente, null);
    });

    it('normaliza DDD 55 (11 dígitos), fixo (10 dígitos), com DDI 55 e aceita vazio/null para limpar', async () => {
      const ddd55 = await chamar(base, 'PATCH', '/api/fidelidade/config', {
        cookies: B.cookies, corpo: { whatsapp_loja: '55999887766' },
      });
      assert.equal(ddd55.status, 200, ddd55.texto);
      assert.equal(ddd55.json.config.whatsapp_loja, '5555999887766');

      const fixo = await chamar(base, 'PATCH', '/api/fidelidade/config', {
        cookies: B.cookies, corpo: { whatsapp_loja: '(11) 3333-4444' },
      });
      assert.equal(fixo.status, 200);
      assert.equal(fixo.json.config.whatsapp_loja, '551133334444');

      const comDdi = await chamar(base, 'PATCH', '/api/fidelidade/config', {
        cookies: B.cookies, corpo: { whatsapp_loja: '+55 21 98888-7777' },
      });
      assert.equal(comDdi.status, 200);
      assert.equal(comDdi.json.config.whatsapp_loja, '5521988887777');

      const limpaVazio = await chamar(base, 'PATCH', '/api/fidelidade/config', {
        cookies: B.cookies,
        corpo: { whatsapp_loja: '', instagram_loja: '   ', horario_funcionamento: '', mensagem_cliente: '' },
      });
      assert.equal(limpaVazio.status, 200);
      assert.equal(limpaVazio.json.config.whatsapp_loja, null);
      assert.equal(limpaVazio.json.config.instagram_loja, null);
      assert.equal(limpaVazio.json.config.horario_funcionamento, null);
      assert.equal(limpaVazio.json.config.mensagem_cliente, null);

      const limpaNull = await chamar(base, 'PATCH', '/api/fidelidade/config', {
        cookies: B.cookies,
        corpo: { whatsapp_loja: null, instagram_loja: null, horario_funcionamento: null, mensagem_cliente: null },
      });
      assert.equal(limpaNull.status, 200);
      assert.equal(limpaNull.json.config.whatsapp_loja, null);
    });

    it('recusa (400) valores inválidos nos campos públicos da loja', async () => {
      for (const corpo of [
        { whatsapp_loja: '12345' },
        { whatsapp_loja: '119999988889999' },
        { whatsapp_loja: 'sem-digitos' },
        { whatsapp_loja: '4411999998888' },
        { whatsapp_loja: 11999998888 },
        { instagram_loja: 'a'.repeat(61) },
        { instagram_loja: 123 },
        { horario_funcionamento: 'h'.repeat(161) },
        { horario_funcionamento: ['seg'] },
        { mensagem_cliente: 'm'.repeat(301) },
        { mensagem_cliente: { texto: 'oi' } },
      ]) {
        const r = await chamar(base, 'PATCH', '/api/fidelidade/config', { cookies: B.cookies, corpo });
        assert.equal(r.status, 400, `esperado 400 para ${JSON.stringify(corpo)}, veio ${r.status}: ${r.texto}`);
      }
    });

    it('papel: staff lê GET /config (200), mas recebe 403 em PATCH/PUT /config; manager pode salvar (200)', async () => {
      assert.equal((await chamar(base, 'GET', '/api/fidelidade/config', { cookies: A.staffCookies })).status, 200);
      assert.equal((await chamar(base, 'PATCH', '/api/fidelidade/config', {
        cookies: A.staffCookies, corpo: { horario_funcionamento: 'Tentativa staff' },
      })).status, 403);
      assert.equal((await chamar(base, 'PUT', '/api/fidelidade/config', {
        cookies: A.staffCookies, corpo: { horario_funcionamento: 'Tentativa staff' },
      })).status, 403);
      const okManager = await chamar(base, 'PATCH', '/api/fidelidade/config', {
        cookies: A.managerCookies, corpo: { horario_funcionamento: 'Ter a Dom, 11h às 21h' },
      });
      assert.equal(okManager.status, 200, okManager.texto);
      assert.equal(okManager.json.config.horario_funcionamento, 'Ter a Dom, 11h às 21h');
    });
  });

  describe('portal do cliente: GET /publico/cardapio', () => {
    it('retorna produtos ativos com preço, disponivel_agora, foto e categoria sem expor custo/margem nem outra loja', async () => {
      const { rows: [receitaA] } = await banco.pool.query(
        `INSERT INTO recipes (organization_id, nome, rendimento_unidades, categoria)
         VALUES ($1, 'Receita Ninho', 10, 'Dindins — Especiais') RETURNING id`,
        [A.org]
      );
      const fotoTeste = 'data:image/png;base64,iVBORw0KGgo=';
      const pPublicado = await criarProduto(A.org, {
        nome: 'Morango Gourmet',
        descricao: 'Com pedaços de morango',
        categoria: 'Dindins — Especiais',
        preco: 700,
        custoManual: 210,
        foto: fotoTeste,
        publicadoLoja: true,
      });
      const pComReceita = await criarProduto(A.org, {
        nome: 'Ninho com Nutella',
        descricao: 'Cremoso',
        categoria: 'Outros',
        preco: 850,
        receitaId: Number(receitaA.id),
        publicadoLoja: false,
      });
      const pSemSaldo = await criarProduto(A.org, {
        nome: 'Abacaxi com Hortelã',
        preco: 500,
        publicadoLoja: false,
      });
      // Não devem aparecer: inativo ou preço zero.
      await criarProduto(A.org, { nome: 'Sabor Desativado', preco: 600, ativo: false, publicadoLoja: false });
      await criarProduto(A.org, { nome: 'Sabor Sem Preço', preco: 0, ativo: true, publicadoLoja: false });
      // Produto da Loja B não deve vazar na Loja A.
      const pLojaB = await criarProduto(B.org, {
        nome: 'Segredo Loja B', preco: 900, publicadoLoja: true,
      });

      // Estoque de produtos (1000 milésimos = 1 unidade):
      // Morango: +15 un, -3 un => 12 un
      await movimentarEstoque(A.org, { itemTipo: 'produto', itemId: pPublicado, tipo: 'producao', deltaMilesimos: 15000 });
      await movimentarEstoque(A.org, { itemTipo: 'produto', itemId: pPublicado, tipo: 'venda', deltaMilesimos: -3000 });
      // Movimento de insumo com o mesmo item_id NÃO deve contaminar saldo_unidades do produto.
      await movimentarEstoque(A.org, { itemTipo: 'insumo', itemId: pPublicado, tipo: 'entrada', deltaMilesimos: 99000 });
      // Movimento na Loja B com o mesmo item_id NÃO deve contaminar a Loja A.
      await movimentarEstoque(B.org, { itemTipo: 'produto', itemId: pPublicado, tipo: 'producao', deltaMilesimos: 50000 });
      // Ninho: saldo negativo por ajuste => clamp para 0 (inteiro >= 0).
      await movimentarEstoque(A.org, {
        itemTipo: 'produto', itemId: pComReceita, tipo: 'ajuste', deltaMilesimos: -2000, motivo: 'acerto',
      });
      // Estoque na Loja B
      await movimentarEstoque(B.org, { itemTipo: 'produto', itemId: pLojaB, tipo: 'producao', deltaMilesimos: 7000 });

      const r = await pub('GET', '/api/fidelidade/publico/cardapio?l=loja-a', { ip: ipNovo() });
      assert.equal(r.status, 200, r.texto);
      assert.equal(r.json.loja, 'Loja A');
      assert.deepEqual(Object.keys(r.json.config).sort(), [
        'avaliacao_google_url', 'horario_funcionamento', 'instagram_loja', 'mensagem_cliente', 'nome_promocao', 'whatsapp_loja',
      ]);
      assert.equal(r.json.config.whatsapp_loja, '5511987654321');
      assert.equal(r.json.config.instagram_loja, 'latruffa.doces');

      const nomes = r.json.produtos.map((p) => p.nome);
      assert.deepEqual(nomes, ['Morango Gourmet', 'Ninho com Nutella', 'Abacaxi com Hortelã']);
      assert.ok(!nomes.includes('Sabor Desativado'));
      assert.ok(!nomes.includes('Sabor Sem Preço'));
      assert.ok(!nomes.includes('Segredo Loja B'));

      const morango = r.json.produtos[0];
      assert.deepEqual(morango, {
        id: pPublicado,
        nome: 'Morango Gourmet',
        descricao: 'Com pedaços de morango',
        categoria: 'Dindins — Especiais',
        preco_centavos: 700,
        foto: fotoTeste,
        disponivel_agora: true,
      });

      const ninho = r.json.produtos.find((p) => p.id === pComReceita);
      assert.equal(ninho.categoria, 'Dindins — Especiais');
      assert.equal(ninho.disponivel_agora, false);

      const abacaxi = r.json.produtos.find((p) => p.id === pSemSaldo);
      assert.equal(abacaxi.disponivel_agora, false);
      assert.ok(!r.texto.includes('saldo_unidades'));

      // Nenhum campo interno de custo/margem/receita/99food vaza.
      for (const prod of r.json.produtos) {
        assert.deepEqual(Object.keys(prod).sort(), [
          'categoria', 'descricao', 'disponivel_agora', 'foto', 'id', 'nome', 'preco_centavos',
        ]);
      }

      // Loja B vê apenas os seus produtos e saldos.
      const rB = await pub('GET', '/api/fidelidade/publico/cardapio?l=loja-b', { ip: ipNovo() });
      assert.equal(rB.status, 200);
      assert.equal(rB.json.loja, 'Loja B');
      assert.equal(rB.json.produtos.length, 1);
      assert.equal(rB.json.produtos[0].nome, 'Segredo Loja B');
      assert.equal(rB.json.produtos[0].disponivel_agora, true);

      // Resolução segura de loja: sem slug com 2 lojas -> 400; slug inexistente -> 404.
      assert.equal((await pub('GET', '/api/fidelidade/publico/cardapio', { ip: ipNovo() })).status, 400);
      assert.equal((await pub('GET', '/api/fidelidade/publico/cardapio?l=inexistente', { ip: ipNovo() })).status, 404);
    });

    it('aplica rate limit (429) configurado via limites em /publico/cardapio', async () => {
      const limitado = await subir(criarApp({ pool: banco.pool, limites: { publicoIpMax: 2 }, trustProxy: 1 }));
      try {
        const ip = ipNovo();
        const url = `${limitado.base}/api/fidelidade/publico/cardapio?l=loja-a`;
        const r1 = await fetch(url, { headers: { 'x-forwarded-for': ip } });
        const r2 = await fetch(url, { headers: { 'x-forwarded-for': ip } });
        const r3 = await fetch(url, { headers: { 'x-forwarded-for': ip } });
        assert.equal(r1.status, 200);
        assert.equal(r2.status, 200);
        assert.equal(r3.status, 429);
      } finally {
        await limitado.fechar();
      }
    });
  });

  describe('portal do cliente: GET /publico/pedidos', () => {
    it('exige token opaco válido (401 sem token ou inválido) e aceita x-fidelidade-token', async () => {
      const cli = await cadastrar('loja-a', 'Sem Pedidos');
      assert.equal((await pub('GET', '/api/fidelidade/publico/pedidos', { ip: ipNovo() })).status, 401);
      assert.equal((await pub('GET', `/api/fidelidade/publico/pedidos?whatsapp=${cli.whatsapp}`, { ip: ipNovo() })).status, 401);
      assert.equal((await pub('GET', '/api/fidelidade/publico/pedidos', {
        token: 'z'.repeat(43), headerToken: 'x-fidelidade-token', ip: ipNovo(),
      })).status, 401);

      const vazio = await pub('GET', '/api/fidelidade/publico/pedidos', {
        token: cli.token, headerToken: 'x-fidelidade-token', ip: ipNovo(),
      });
      assert.equal(vazio.status, 200, vazio.texto);
      assert.deepEqual(vazio.json, { pedidos: [] });
    });

    it('retorna apenas os pedidos cujo código o próprio cartão validou (customer_id sozinho não basta), sem duplicar e sem vazar outros clientes/lojas', async () => {
      const cli1 = await cadastrar('loja-a', 'Cliente Um');
      const cli2 = await cadastrar('loja-a', 'Cliente Dois');
      const cliB = await cadastrar('loja-b', 'Cliente Loja B');

      const { rows: [rowCli1] } = await banco.pool.query(
        'SELECT id, customer_id FROM fidelidade_clientes WHERE organization_id = $1 AND whatsapp = $2',
        [A.org, cli1.whatsapp]
      );
      const { rows: [rowCli2] } = await banco.pool.query(
        'SELECT id, customer_id FROM fidelidade_clientes WHERE organization_id = $1 AND whatsapp = $2',
        [A.org, cli2.whatsapp]
      );
      const { rows: [rowCliB] } = await banco.pool.query(
        'SELECT id, customer_id FROM fidelidade_clientes WHERE organization_id = $1 AND whatsapp = $2',
        [B.org, cliB.whatsapp]
      );

      // 1) Pedido ligado via código validado pelo Cliente Um (também preenche orders.customer_id: não pode duplicar!).
      const pCodigo = await criarPedido(A.org, [
        { nome: 'Maracujá', qtd: 2, preco: 600 },
        { nome: 'Pistache', qtd: 1, preco: 900 },
      ], '99food');
      const [cod1] = await gerar(A.cookies, { pedido_id: pCodigo });
      const val = await pub('POST', '/api/fidelidade/publico/validar', {
        token: cli1.token, headerToken: 'x-fidelidade-token', ip: ipNovo(), corpo: { codigo: cod1.codigo },
      });
      assert.equal(val.status, 200);

      // 2) Pedido criado diretamente para o customer_id do Cliente Um (sem código de fidelidade).
      const pDireto = await criarPedido(A.org, [
        { nome: 'Coco Queimado', qtd: 3, preco: 550 },
      ], 'whatsapp', { customerId: Number(rowCli1.customer_id), status: 'em_producao' });

      // 3) Pedido de OUTRO cliente da mesma loja (Cliente Dois) — NÃO pode aparecer para Cliente Um.
      const pOutroCliente = await criarPedido(A.org, [
        { nome: 'Sabor Privado Cli2', qtd: 1, preco: 700 },
      ], 'whatsapp', { customerId: Number(rowCli2.customer_id) });

      // 4) Pedido sem cliente (customer_id NULL) na Loja A — NÃO pode aparecer para ninguém.
      await criarPedido(A.org, [{ nome: 'Venda Balcão Anônima', qtd: 1, preco: 500 }], 'balcao');

      // 5) Pedido na Loja B — NÃO pode aparecer para Cliente Um.
      const pLojaB = await criarPedido(B.org, [
        { nome: 'Sabor Loja B', qtd: 2, preco: 800 },
      ], 'whatsapp', { customerId: Number(rowCliB.customer_id) });

      const r1 = await pub('GET', '/api/fidelidade/publico/pedidos', {
        token: cli1.token, headerToken: 'x-fidelidade-token', ip: ipNovo(),
      });
      assert.equal(r1.status, 200, r1.texto);
      assert.equal(r1.json.pedidos.length, 1);
      assert.deepEqual(r1.json.pedidos.map((p) => p.id), [pCodigo]);
      assert.ok(pDireto); // ligado só por customer_id: não aparece
      assert.ok(!r1.texto.includes('Coco Queimado'));

      const pedCod = r1.json.pedidos[0];
      assert.deepEqual(Object.keys(pedCod).sort(), [
        'canal', 'criado_em', 'id', 'itens', 'numero', 'status', 'total_centavos',
      ]);
      assert.equal(pedCod.canal, '99food');
      assert.equal(pedCod.total_centavos, 2100);
      assert.deepEqual(pedCod.itens, [
        { nome_produto: 'Maracujá', quantidade: 2, preco_unitario_centavos: 600 },
        { nome_produto: 'Pistache', quantidade: 1, preco_unitario_centavos: 900 },
      ]);
      // Garante zero vazamento de custo ou pedidos de outros clientes/lojas.
      assert.ok(!r1.texto.includes('custo_'));
      assert.ok(!r1.texto.includes('Sabor Privado Cli2'));
      assert.ok(!r1.texto.includes('Venda Balcão Anônima'));
      assert.ok(!r1.texto.includes('Sabor Loja B'));

      // Cliente Dois não validou código algum: não vê nada (pedido só com customer_id não conta).
      const r2 = await pub('GET', '/api/fidelidade/publico/pedidos', {
        token: cli2.token, headerToken: 'x-fidelidade-token', ip: ipNovo(),
      });
      assert.equal(r2.status, 200);
      assert.ok(pOutroCliente);
      assert.deepEqual(r2.json.pedidos, []);

      // Cliente da Loja B vê apenas o próprio pedido da Loja B.
      const rB = await pub('GET', '/api/fidelidade/publico/pedidos', {
        token: cliB.token, headerToken: 'x-fidelidade-token', ip: ipNovo(),
      });
      assert.equal(rB.status, 200);
      assert.ok(pLojaB);
      assert.deepEqual(rB.json.pedidos, []);
    });

    it('VAZAMENTO: cliente que cadastra o WhatsApp de outra pessoa não vê o pedido dela', async () => {
      const a = await cadastrar('loja-a', 'Dona do Número');
      const { rows: [rowA] } = await banco.pool.query(
        'SELECT customer_id FROM fidelidade_clientes WHERE organization_id = $1 AND whatsapp = $2', [A.org, a.whatsapp]
      );
      await criarPedido(A.org, [{ nome: 'Pedido Privado da A', qtd: 1, preco: 650 }], 'whatsapp', { customerId: Number(rowA.customer_id) });
      // B cadastra "o número de A": o cartão de B fica ligado ao mesmo customers.
      const intruso = await cadastrar('loja-a', 'Intruso');
      await banco.pool.query(
        'UPDATE fidelidade_clientes SET customer_id = $1 WHERE organization_id = $2 AND whatsapp = $3',
        [rowA.customer_id, A.org, intruso.whatsapp]
      );
      const rB = await pub('GET', '/api/fidelidade/publico/pedidos', { token: intruso.token, headerToken: 'x-fidelidade-token', ip: ipNovo() });
      assert.equal(rB.status, 200);
      assert.deepEqual(rB.json.pedidos, []);
      assert.ok(!rB.texto.includes('Pedido Privado da A'));
    });

    it('cliente sem customer_id (NULL) não recebe pedidos sem cliente da loja, mas vê pedidos cujo código validou', async () => {
      const cli = await cadastrar('loja-a', 'Cliente Sem Customer');
      const { rows: [row] } = await banco.pool.query(
        'SELECT id FROM fidelidade_clientes WHERE organization_id = $1 AND whatsapp = $2',
        [A.org, cli.whatsapp]
      );
      await banco.pool.query('UPDATE fidelidade_clientes SET customer_id = NULL WHERE id = $1', [row.id]);
      await criarPedido(A.org, [{ nome: 'Anonimo', qtd: 1, preco: 400 }], 'balcao');

      const antes = await pub('GET', '/api/fidelidade/publico/pedidos', {
        token: cli.token, headerToken: 'x-fidelidade-token', ip: ipNovo(),
      });
      assert.equal(antes.status, 200);
      assert.deepEqual(antes.json.pedidos, []);

      // Vincula código direto no banco sem customer_id no cliente para testar o ramo fidelidade_codigos.
      const pMeu = await criarPedido(A.org, [{ nome: 'Meu Sabor', qtd: 1, preco: 600 }], 'whatsapp');
      const [cod] = await gerar(A.cookies, { pedido_id: pMeu });
      await banco.pool.query(
        'UPDATE fidelidade_codigos SET usado_em = now(), usado_por_cliente_id = $1 WHERE id = $2',
        [row.id, cod.id]
      );
      const depois = await pub('GET', '/api/fidelidade/publico/pedidos', {
        token: cli.token, headerToken: 'x-fidelidade-token', ip: ipNovo(),
      });
      assert.equal(depois.status, 200);
      assert.deepEqual(depois.json.pedidos.map((p) => p.id), [pMeu]);
    });

    it('limita o histórico aos 20 pedidos mais recentes', async () => {
      const cli = await cadastrar('loja-a', 'Cliente Frequente');
      const { rows: [row] } = await banco.pool.query(
        'SELECT id FROM fidelidade_clientes WHERE organization_id = $1 AND whatsapp = $2',
        [A.org, cli.whatsapp]
      );
      const ids = [];
      for (let i = 1; i <= 23; i++) {
        const pid = await criarPedido(A.org, [{ nome: `Sabor ${i}`, qtd: 1, preco: 500 }], 'whatsapp');
        const [cod] = await gerar(A.cookies, { pedido_id: pid });
        await banco.pool.query(
          'UPDATE fidelidade_codigos SET usado_em = now(), usado_por_cliente_id = $1 WHERE id = $2', [row.id, cod.id]
        );
        ids.push(pid);
      }
      const r = await pub('GET', '/api/fidelidade/publico/pedidos', {
        token: cli.token, headerToken: 'x-fidelidade-token', ip: ipNovo(),
      });
      assert.equal(r.status, 200);
      assert.equal(r.json.pedidos.length, 20);
      assert.equal(r.json.pedidos[0].id, ids[22]);
      assert.equal(r.json.pedidos[19].id, ids[3]);
    });
  });

  describe('regras do cartão: baldes de bloqueio, venda cancelada e resgate aberto', () => {
    const VAL = '/api/fidelidade/publico/validar';

    it('uma cliente errando 5 códigos não impede outra do mesmo IP de abrir o cartão e validar; ela mesma leva 429 na 6ª', async () => {
      const ip = ipNovo();
      const a = await cadastrar('loja-a');
      const b = await cadastrar('loja-a');
      for (let i = 0; i < 5; i++) {
        assert.equal((await pub('POST', VAL, { token: a.token, ip, corpo: { codigo: 'QQQQ' } })).status, 400);
      }
      const [c] = await gerar(A.cookies);
      assert.equal((await pub('GET', '/api/fidelidade/publico/cartao', { token: b.token, ip })).status, 200);
      const ok = await pub('POST', VAL, { token: b.token, ip, corpo: { codigo: c.codigo } });
      assert.equal(ok.status, 200, ok.texto);
      assert.equal((await pub('POST', VAL, { token: a.token, ip, corpo: { codigo: 'QQQQ' } })).status, 429);
    });

    it('token inexistente: 10 falhas por IP bloqueiam a leitura; falhas de código não bloqueiam a leitura do cartão', async () => {
      const ip = ipNovo();
      const a = await cadastrar('loja-a');
      for (let i = 0; i < 5; i++) await pub('POST', VAL, { token: a.token, ip, corpo: { codigo: 'QQQQ' } });
      assert.equal((await pub('GET', '/api/fidelidade/publico/cartao', { token: a.token, ip })).status, 200);
      const ip2 = ipNovo();
      for (let i = 0; i < 10; i++) {
        assert.equal((await pub('GET', '/api/fidelidade/publico/cartao', { token: 'y'.repeat(43), ip: ip2 })).status, 401);
      }
      assert.equal((await pub('GET', '/api/fidelidade/publico/cartao', { token: 'y'.repeat(43), ip: ip2 })).status, 429);
    });

    it('30 falhas de clientes diferentes no mesmo IP bloqueiam a validação por IP', async () => {
      const ip = ipNovo();
      for (let i = 0; i < 6; i++) {
        const { token } = await cadastrar('loja-a');
        for (let j = 0; j < 5; j++) await pub('POST', VAL, { token, ip, corpo: { codigo: 'QQQQ' } });
      }
      const nova = await cadastrar('loja-a');
      const [c] = await gerar(A.cookies);
      const r = await pub('POST', VAL, { token: nova.token, ip, corpo: { codigo: c.codigo } });
      assert.equal(r.status, 429);
    });

    it('venda cancelada: não dá selo, a mensagem diz o motivo e o código de venda é cancelado junto', async () => {
      const pedido = await criarPedido(A.org, [{ nome: 'Ninho', qtd: 1, preco: 600 }], 'whatsapp', { status: 'recebido' });
      const [cod] = await gerar(A.cookies, { pedido_id: pedido });
      const canc = await chamar(base, 'POST', `/api/pedidos/${pedido}/cancelar`, { cookies: A.cookies, corpo: { motivo: 'Cliente desistiu' } });
      assert.equal(canc.status, 200, canc.texto);
      const { rows } = await banco.pool.query('SELECT cancelado_em FROM fidelidade_codigos WHERE id = $1', [cod.id]);
      assert.ok(rows[0].cancelado_em, 'código de venda deveria ser cancelado com o pedido');

      // Mesmo que o código escape do cancelamento, a validação olha o pedido.
      await banco.pool.query('UPDATE fidelidade_codigos SET cancelado_em = NULL WHERE id = $1', [cod.id]);
      const cli = await cadastrar('loja-a');
      const r = await pub('POST', VAL, { token: cli.token, ip: ipNovo(), corpo: { codigo: cod.codigo } });
      assert.equal(r.status, 400);
      assert.equal(r.json.error, 'Esta compra foi cancelada, então o código não vale selo. Fale com a loja se achar que é um engano.');
      const sel = await banco.pool.query('SELECT selos_atuais FROM fidelidade_clientes WHERE organization_id = $1 AND whatsapp = $2', [A.org, cli.whatsapp]);
      assert.equal(sel.rows[0].selos_atuais, 0);
    });

    it('cancelar a venda desvincula a etiqueta de lote (continua valendo) e mantém o código já usado', async () => {
      const pedido = await criarPedido(A.org, [{ nome: 'Ninho', qtd: 2, preco: 600 }], 'whatsapp', { status: 'recebido' });
      const prod = await criarProduto(A.org, { nome: 'Ninho lote' });
      const mov = await banco.pool.query(
        `INSERT INTO stock_movements (organization_id, item_tipo, item_id, tipo, delta_milesimos)
         VALUES ($1, 'produto', $2, 'producao', 2000) RETURNING id`, [A.org, prod]
      );
      n += 1;
      const lote = await banco.pool.query(
        `INSERT INTO lotes_producao (organization_id, movimento_id, product_id, sabor_nome, codigo_lote, token, quantidade, fabricado_em, validade_em)
         VALUES ($1, $2, $3, 'Ninho', $4, $5, 2, current_date, current_date + 30) RETURNING id`,
        [A.org, mov.rows[0].id, prod, `LT${n}`, `tok${n}`.padEnd(20, 'x')]
      );
      const cod = async (c, extra = '') => (await banco.pool.query(
        `INSERT INTO fidelidade_codigos (organization_id, codigo, expira_em, pedido_id, lote_id)
         VALUES ($1, $2, now() + interval '10 days', $3, $4) RETURNING id`, [A.org, c, pedido, lote.rows[0].id]
      )).rows[0].id;
      const idLivre = await cod('LT01');
      const idUsado = await cod('LT02');
      const cli = await cadastrar('loja-a');
      const idCli = await leadId(A.cookies, cli.whatsapp);
      await banco.pool.query('UPDATE fidelidade_codigos SET usado_em = now(), usado_por_cliente_id = $2 WHERE id = $1', [idUsado, idCli]);

      const canc = await chamar(base, 'POST', `/api/pedidos/${pedido}/cancelar`, { cookies: A.cookies, corpo: { motivo: 'Cliente desistiu' } });
      assert.equal(canc.status, 200, canc.texto);
      const { rows } = await banco.pool.query('SELECT id, pedido_id, cancelado_em FROM fidelidade_codigos WHERE id = ANY($1) ORDER BY id', [[idLivre, idUsado]]);
      const livre = rows.find((x) => Number(x.id) === Number(idLivre));
      const usado = rows.find((x) => Number(x.id) === Number(idUsado));
      assert.equal(livre.pedido_id, null);
      assert.equal(livre.cancelado_em, null);
      assert.equal(Number(usado.pedido_id), pedido, 'código já usado fica como estava');
      assert.equal(usado.cancelado_em, null);
      const cli2 = await cadastrar('loja-a');
      assert.equal((await pub('POST', VAL, { token: cli2.token, ip: ipNovo(), corpo: { codigo: 'LT01' } })).status, 200);
    });

    it('resgate com outro aberto: 409 com o código, sem gastar selos; depois da baixa libera', async () => {
      const { token, whatsapp } = await cadastrar('loja-a');
      const id = await leadId(A.cookies, whatsapp);
      await chamar(base, 'POST', `/api/fidelidade/leads/${id}/ajuste`, { cookies: A.cookies, corpo: { delta: 20, motivo: 'Teste dois resgates' } });
      const r1 = await pub('POST', '/api/fidelidade/publico/resgatar', { token, ip: ipNovo() });
      assert.equal(r1.status, 200, r1.texto);
      const r2 = await pub('POST', '/api/fidelidade/publico/resgatar', { token, ip: ipNovo() });
      assert.equal(r2.status, 409);
      assert.equal(r2.json.error, `Você já tem um prêmio para retirar (código ${r1.json.resgate.codigo}). Mostre esse código na loja; depois da baixa você pode resgatar o próximo.`);
      const { rows } = await banco.pool.query('SELECT selos_atuais, total_resgates FROM fidelidade_clientes WHERE id = $1', [id]);
      assert.equal(rows[0].selos_atuais, 10);
      assert.equal(rows[0].total_resgates, 1);
      // Corrida: dois pedidos ao mesmo tempo geram só um resgate.
      const baixa = await chamar(base, 'POST', '/api/fidelidade/resgates/validar', { cookies: A.cookies, corpo: { codigo: r1.json.resgate.codigo } });
      assert.equal(baixa.status, 200);
      const par = await Promise.all([0, 1].map(() => pub('POST', '/api/fidelidade/publico/resgatar', { token, ip: ipNovo() })));
      assert.deepEqual(par.map((x) => x.status).sort(), [200, 409]);
    });

    it('código expirado usa linguagem da cliente e a data real do código', async () => {
      const { token } = await cadastrar('loja-a');
      const [exp, expLote] = await gerar(A.cookies, { quantidade: 2 });
      await banco.pool.query(`UPDATE fidelidade_codigos SET expira_em = '2026-03-05 15:00:00-03' WHERE id = $1`, [exp.id]);
      const r = await pub('POST', VAL, { token, ip: ipNovo(), corpo: { codigo: exp.codigo } });
      assert.equal(r.json.error, 'Este código expirou em 05/03/2026. Fale com a loja se achar que é um engano.');
      assert.ok(expLote);
    });
  });
});
