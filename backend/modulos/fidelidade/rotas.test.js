'use strict';
/**
 * Testes HTTP de /api/fidelidade contra o Postgres descartável (npm test): token do cliente,
 * limite de tentativas erradas, uso único concorrente, validade, código por pedido (sabores),
 * resgate de prêmio, ajuste manual e isolamento entre lojas.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('../../index');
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
async function pub(metodo, caminho, { token, ip = '10.0.0.1', corpo } = {}) {
  const cab = { 'x-forwarded-for': ip };
  if (token) cab.authorization = `Bearer ${token}`;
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
async function criarPedido(org, itens, canal = 'whatsapp', { status = 'entregue', pago = null } = {}) {
  n += 1;
  const total = itens.reduce((s, i) => s + i.qtd * i.preco, 0);
  const { rows } = await banco.pool.query(
    `INSERT INTO orders (organization_id, numero, canal, tipo_entrega, subtotal_centavos, total_centavos, custo_total_centavos,
                         status, pago_centavos)
     VALUES ($1, $2, $3, 'retirada', $4, $4, 0, $5, $6) RETURNING id`,
    [org, n, canal, total, status, pago === null ? total : pago]
  );
  const id = Number(rows[0].id);
  for (const i of itens) {
    await banco.pool.query(
      `INSERT INTO order_items (organization_id, order_id, nome_produto, quantidade, preco_unitario_centavos,
                                custo_unitario_centavos, custo_total_centavos, total_centavos)
       VALUES ($1, $2, $3, $4, $5, 0, 0, $6)`,
      [org, id, i.nome, i.qtd, i.preco, i.qtd * i.preco]
    );
  }
  return id;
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
      const dia = new Date().toISOString().slice(0, 10);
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
});
