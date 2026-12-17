'use strict';
/**
 * Testes da Trufinha (/api/trufinha): Gemini falso (fetchImpl) simulando function calling,
 * Postgres descartável, rotas HTTP reais com autenticação.
 */
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const { criarBanco, subir, criarOrganizacao, criarUsuario } = require('../../tests/tenant/ambiente');
const { emitirAccess } = require('../../utils/tokens');
const { criarRotasTrufinha } = require('./rotas');
const { limparHistorico } = require('./retencao');

const AUDIO = Buffer.from('bytes-de-audio-falsos');

/** Resposta do Gemini com texto e/ou chamadas de ferramenta. */
const fala = (texto) => ({ candidates: [{ content: { role: 'model', parts: [{ text: texto }] } }] });
const chama = (...chamadas) => ({
  candidates: [{ content: { role: 'model', parts: chamadas.map(([name, args]) => ({ functionCall: { name, args } })) } }],
});

const erroHttp = (http, corpo = {}) => ({ http, corpo });

describe('trufinha: assistente global', () => {
  let banco;
  let pool;
  const ids = {};
  const servidores = [];
  let base;
  let fila = [];
  let corposRecebidos = [];

  function fetchFalso(_url, init) {
    const corpo = JSON.parse(init.body);
    corposRecebidos.push({ corpo, chave: init.headers['x-goog-api-key'] });
    const proximo = fila.shift();
    if (proximo?.http) return Promise.resolve({ ok: false, status: proximo.http, json: async () => proximo.corpo });
    const dados = typeof proximo === 'function' ? proximo(corpo) : proximo;
    if (!dados) return Promise.resolve({ ok: false, status: 500, json: async () => ({}) });
    return Promise.resolve({ ok: true, status: 200, json: async () => dados });
  }

  const cookie = (id) => ({ cookie: `ladoces_access=${emitirAccess({ id })}` });

  async function api(metodo, caminho, { usuario = ids.donaA, corpo, mime, bruto } = {}) {
    const headers = { ...cookie(usuario) };
    if (corpo !== undefined) headers['content-type'] = 'application/json';
    if (mime) headers['content-type'] = mime;
    const res = await fetch(base + caminho, {
      method: metodo, headers, body: bruto !== undefined ? bruto : corpo !== undefined ? JSON.stringify(corpo) : undefined,
    });
    const texto = await res.text();
    let json = null;
    try { json = JSON.parse(texto); } catch { json = null; }
    return { status: res.status, json };
  }

  /** Envia uma mensagem; o Gemini falso responde com `roteiro` (lista de respostas em ordem). */
  async function dizer(texto, roteiro, extra = {}) {
    fila = [...roteiro];
    return api('POST', '/api/trufinha/mensagem', { corpo: { texto, ...extra }, usuario: extra.usuario });
  }

  const contar = async (tabela, org = ids.orgA) => Number((await pool.query(`SELECT count(*) FROM ${tabela} WHERE organization_id = $1`, [org])).rows[0].count);

  async function proporEConfirmar(ferramenta, args, opcoes = {}) {
    const r = await dizer('faça', [chama([ferramenta, args]), fala('Proposta pronta.')], opcoes);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.acoes.length, 1, JSON.stringify(corposRecebidos[1]?.corpo.contents.at(-1).parts.map((x) => x.functionResponse.response)));
    const acaoId = r.json.acoes[0].id;
    const c = await api('POST', `/api/trufinha/acoes/${acaoId}/confirmar`);
    return { acaoId, proposta: r.json.acoes[0], confirmacao: c };
  }

  before(async () => {
    banco = await criarBanco('trufinha');
    pool = banco.pool;
    ids.orgA = await criarOrganizacao(pool, { nome: 'Truf A', slug: 'truf-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Truf B', slug: 'truf-b' });
    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@truf-a.test', papel: 'owner', nome: 'Dona A' });
    ids.staffA = await criarUsuario(pool, { org: ids.orgA, email: 'staff@truf-a.test', papel: 'staff', nome: 'Staff A' });
    ids.gerenteA = await criarUsuario(pool, { org: ids.orgA, email: 'ger@truf-a.test', papel: 'manager', nome: 'Gerente A' });
    ids.donaB = await criarUsuario(pool, { org: ids.orgB, email: 'dona@truf-b.test', papel: 'owner', nome: 'Dona B' });
    const ins = async (org, nome, preco = 1000) => Number((await pool.query(
      `INSERT INTO ingredients (organization_id, nome, unidade_base, tamanho_embalagem_base, preco_embalagem_centavos)
       VALUES ($1, $2, 'g', 1000, $3) RETURNING id`, [org, nome, preco])).rows[0].id);
    ids.leiteA = await ins(ids.orgA, 'Leite condensado', 690);
    ids.chocoA = await ins(ids.orgA, 'Chocolate A', 3000);
    ids.chocoB = await ins(ids.orgB, 'Segredo da Loja B', 5000);
    ids.prodA = Number((await pool.query(
      "INSERT INTO products (organization_id, nome, preco_centavos) VALUES ($1, 'Trufa de Ninho', 800) RETURNING id", [ids.orgA])).rows[0].id);
    ids.cliA = Number((await pool.query(
      "INSERT INTO customers (organization_id, nome, telefone) VALUES ($1, 'Maria Souza', '5511987654321') RETURNING id", [ids.orgA])).rows[0].id);

    const app = express();
    app.use(express.json({ limit: '100kb' }));
    app.use(cookieParser());
    app.use('/api/trufinha', criarRotasTrufinha({ pool, limites: { iaMax: 1000 }, fetchImpl: fetchFalso }));
    app.use((_e, _r, res, _n) => res.status(500).json({ error: 'Erro interno' }));
    const srv = await subir(app);
    servidores.push(srv);
    base = srv.base;
  });

  after(async () => {
    for (const s of servidores) await s.fechar();
    if (banco) await banco.derrubar();
  });

  beforeEach(() => {
    process.env.GEMINI_API_KEY = 'chave-falsa-de-teste';
    delete process.env.GEMINI_MODEL;
    fila = [];
    corposRecebidos = [];
  });
  after(() => { delete process.env.GEMINI_API_KEY; });

  describe('acesso e configuração', () => {
    it('sem login 401; staff 403; gerente 200', async () => {
      const semLogin = await fetch(`${base}/api/trufinha/status`);
      assert.equal(semLogin.status, 401);
      assert.equal((await api('GET', '/api/trufinha/status', { usuario: ids.staffA })).status, 403);
      assert.equal((await api('GET', '/api/trufinha/status', { usuario: ids.gerenteA })).status, 200);
    });

    it('status com e sem chave', async () => {
      const ok = await api('GET', '/api/trufinha/status');
      assert.deepEqual(ok.json, { configurado: true, modelo: 'gemini-3.5-flash-lite', voz: true });
      delete process.env.GEMINI_API_KEY;
      const sem = await api('GET', '/api/trufinha/status');
      assert.equal(sem.json.configurado, false);
      assert.equal(sem.json.voz, false);
    });

    it('sem chave: /mensagem e /mensagem-audio respondem 503 com a mensagem combinada', async () => {
      delete process.env.GEMINI_API_KEY;
      const r = await api('POST', '/api/trufinha/mensagem', { corpo: { texto: 'oi' } });
      assert.equal(r.status, 503);
      assert.equal(r.json.erro ?? r.json.error, 'A Trufinha ainda não foi ligada: falta a chave do Gemini.');
      const a = await api('POST', '/api/trufinha/mensagem-audio', { mime: 'audio/webm', bruto: AUDIO });
      assert.equal(a.status, 503);
    });

    it('valida texto (400)', async () => {
      assert.equal((await api('POST', '/api/trufinha/mensagem', { corpo: { texto: '' } })).status, 400);
      assert.equal((await api('POST', '/api/trufinha/mensagem', { corpo: { texto: 'x'.repeat(8001) } })).status, 400);
      assert.equal((await api('POST', '/api/trufinha/mensagem', { corpo: {} })).status, 400);
    });
  });

  describe('conversa e leitura', () => {
    it('leitura escopada pela loja da sessão e sem dado sensível no payload enviado ao modelo', async () => {
      const r = await dizer('quais insumos eu tenho?', [chama(['listar_insumos', {}]), fala('Você tem leite condensado e chocolate.')]);
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.equal(r.json.transcricao, null);
      assert.equal(r.json.mensagens.length, 2);
      assert.equal(r.json.mensagens[0].papel, 'usuario');
      assert.equal(r.json.mensagens[1].papel, 'assistente');
      assert.equal(r.json.mensagens[1].texto, 'Você tem leite condensado e chocolate.');
      assert.deepEqual(r.json.acoes, []);

      const todos = JSON.stringify(corposRecebidos.map((c) => c.corpo));
      assert.ok(todos.includes('Leite condensado'));
      assert.ok(!todos.includes('Segredo da Loja B'), 'dado de outra loja vazou');
      assert.ok(!/\$2[aby]\$/.test(todos), 'hash de senha no payload');
      assert.ok(!/senha_hash|password|token_hash|refresh/i.test(JSON.stringify(corposRecebidos[1].corpo.contents)), 'campo sensível no payload');
      assert.ok(!todos.includes('chave-falsa-de-teste'), 'chave no corpo');
      assert.equal(corposRecebidos[0].chave, 'chave-falsa-de-teste');
      assert.ok(corposRecebidos[0].corpo.tools[0].functionDeclarations.length > 10);
    });

    it('histórico: GET /conversas e /conversas/:id; continua a mesma conversa; só do próprio usuário', async () => {
      const r1 = await dizer('oi Trufinha', [fala('Oi! Como posso ajudar?')]);
      const cid = r1.json.conversa_id;
      const r2 = await dizer('e hoje?', [fala('Hoje está tranquilo.')], { conversa_id: cid });
      assert.equal(r2.json.conversa_id, cid);
      assert.equal(corposRecebidos[1].corpo.contents.length, 3, 'histórico + nova mensagem');
      const det = await api('GET', `/api/trufinha/conversas/${cid}`);
      assert.equal(det.status, 200);
      assert.equal(det.json.mensagens.length, 4);
      assert.equal(det.json.titulo, 'oi Trufinha');
      const lista = await api('GET', '/api/trufinha/conversas');
      assert.ok(lista.json.some((c) => c.id === cid));
      // gerente da mesma loja não vê a conversa da dona
      assert.equal((await api('GET', `/api/trufinha/conversas/${cid}`, { usuario: ids.gerenteA })).status, 404);
      assert.ok(!(await api('GET', '/api/trufinha/conversas', { usuario: ids.gerenteA })).json.some((c) => c.id === cid));
      assert.equal((await api('DELETE', `/api/trufinha/conversas/${cid}`)).status, 204);
      assert.equal((await api('GET', `/api/trufinha/conversas/${cid}`)).status, 404);
    });

    it('outra loja: conversa e ação respondem 404', async () => {
      const r = await dizer('proponha um gasto', [chama(['registrar_gasto', { data: '2026-12-10', descricao: 'Gás', valor_centavos: 9000 }]), fala('ok')]);
      const acaoId = r.json.acoes[0].id;
      assert.equal((await api('GET', `/api/trufinha/conversas/${r.json.conversa_id}`, { usuario: ids.donaB })).status, 404);
      assert.equal((await api('POST', `/api/trufinha/acoes/${acaoId}/confirmar`, { usuario: ids.donaB })).status, 404);
      assert.equal((await api('POST', `/api/trufinha/acoes/${acaoId}/recusar`, { usuario: ids.donaB })).status, 404);
      assert.equal((await api('POST', `/api/trufinha/acoes/${acaoId}/desfazer`, { usuario: ids.donaB })).status, 404);
      assert.equal((await api('DELETE', `/api/trufinha/conversas/${r.json.conversa_id}`, { usuario: ids.donaB })).status, 404);
      assert.equal((await api('POST', '/api/trufinha/mensagem', { usuario: ids.donaB, corpo: { texto: 'oi', conversa_id: r.json.conversa_id } })).status, 404);
    });

    it('ferramenta fora da whitelist é recusada e nada é criado', async () => {
      const antes = await contar('trufinha_acoes');
      const r = await dizer('cancela o pedido 1', [
        chama(['cancelar_pedido', { id: 1, motivo: 'x' }], ['registrar_pagamento', { id: 1 }]),
        fala('Não posso cancelar pedidos por aqui. Use a tela de Pedidos.'),
      ]);
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.acoes, []);
      assert.equal(await contar('trufinha_acoes'), antes);
      const resposta = corposRecebidos[1].corpo.contents.at(-1).parts;
      assert.equal(resposta.length, 2);
      assert.ok(resposta.every((p) => /não permitida/i.test(p.functionResponse.response.resultado.erro)));
    });

    it('limita a 60 chamadas de ferramenta por mensagem e depois pede a resposta sem ferramentas', async () => {
      const muitas = Array.from({ length: 61 }, () => ['listar_clientes', {}]);
      const r = await dizer('muitas', [chama(...muitas), fala('Ok.')]);
      assert.equal(r.status, 200);
      const partes = corposRecebidos[1].corpo.contents.at(-1).parts;
      assert.equal(partes.length, 61);
      assert.ok(partes[60].functionResponse.response.resultado.erro.includes('Limite'));
      assert.ok(partes[59].functionResponse.response.resultado.itens);
      assert.equal(corposRecebidos[1].corpo.toolConfig.functionCallingConfig.mode, 'NONE');
    });

    it('falha do Gemini: motivo claro, sem 502/503, e a pergunta não fica solta no histórico', async () => {
      const conversas = await contar('trufinha_conversas');
      const r = await dizer('oi', [erroHttp(400)]);
      assert.equal(r.status, 500);
      assert.match(r.json.error, /não conseguiu responder/);
      assert.equal(await contar('trufinha_conversas'), conversas);

      const cid = (await dizer('oi', [fala('Oi!')])).json.conversa_id;
      const dia = await dizer('de novo', [erroHttp(429, { error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } })], { conversa_id: cid });
      assert.equal(dia.status, 429);
      assert.match(dia.json.error, /cota de hoje/);
      assert.equal((await api('GET', `/api/trufinha/conversas/${cid}`)).json.mensagens.length, 2);
    });

    it('limite por minuto do Google: espera o que ele pede e continua', async () => {
      const r = await dizer('oi', [erroHttp(429, { error: { details: [{ retryDelay: '0.01s' }] } }), fala('Oi!')]);
      assert.equal(r.status, 200);
      assert.equal(corposRecebidos.length, 2);
    });

    it('resposta vazia do modelo é repetida; falha depois da proposta não perde a proposta', async () => {
      const r = await dizer('oi', [{ candidates: [{ finishReason: 'MALFORMED_FUNCTION_CALL' }] }, fala('Oi!')]);
      assert.equal(r.status, 200);
      const p = await dizer('gasto', [chama(['registrar_gasto', { data: '2026-12-10', descricao: 'Gás', valor_centavos: 9000 }]), erroHttp(400)]);
      assert.equal(p.status, 200);
      assert.equal(p.json.acoes.length, 1);
    });

    it('resumo_financeiro e consultar_fidelidade rodam sem erro', async () => {
      const r = await dizer('como foi o mês?', [chama(['resumo_financeiro', {}], ['consultar_fidelidade', { busca: 'maria' }], ['listar_pedidos', {}], ['listar_gastos', {}], ['listar_lotes', {}], ['resumo_do_dia', {}]), fala('Pronto.')]);
      assert.equal(r.status, 200);
      const partes = corposRecebidos[1].corpo.contents.at(-1).parts;
      for (const p of partes) assert.ok(!p.functionResponse.response.resultado.erro, JSON.stringify(p.functionResponse));
    });
  });

  describe('propostas, confirmação e desfazer', () => {
    it('proposta não altera nada até confirmar; confirmar executa e grava antes/efeito', async () => {
      const antes = await contar('ingredients');
      const r = await dizer('crie o insumo Granulado', [
        chama(['criar_insumo', { nome: 'Granulado', quantidade_embalagem: 500, unidade_embalagem: 'g', preco_centavos: 1250 }]),
        fala('Confira a proposta.'),
      ]);
      assert.equal(r.status, 200, JSON.stringify(r.json));
      const a = r.json.acoes[0];
      assert.equal(a.status, 'proposta');
      assert.equal(a.ferramenta, 'criar_insumo');
      assert.equal(a.pode_desfazer, false);
      assert.deepEqual(a.modulos_afetados, ['insumos']);
      assert.ok(a.detalhes.some((d) => d.rotulo === 'Nome' && d.antes === null && d.depois === 'Granulado'));
      assert.equal(r.json.mensagens[1].acao_ids[0], a.id);
      assert.equal(await contar('ingredients'), antes, 'proposta não pode gravar');

      const c = await api('POST', `/api/trufinha/acoes/${a.id}/confirmar`);
      assert.equal(c.status, 200, JSON.stringify(c.json));
      assert.equal(c.json.acao.status, 'executada');
      assert.equal(c.json.acao.pode_desfazer, true);
      assert.equal(c.json.mensagem.papel, 'assistente');
      assert.equal(await contar('ingredients'), antes + 1);
      const linha = (await pool.query('SELECT antes, efeito, executada_em FROM trufinha_acoes WHERE id = $1', [a.id])).rows[0];
      assert.equal(linha.antes, null);
      assert.ok(linha.efeito.id);
      assert.ok(linha.executada_em);
      // repetir confirmar: 409
      assert.equal((await api('POST', `/api/trufinha/acoes/${a.id}/confirmar`)).status, 409);
      // GET /acoes?status=executada lista
      const lista = await api('GET', '/api/trufinha/acoes?status=executada');
      assert.ok(lista.json.some((x) => x.id === a.id));
      assert.equal((await api('GET', '/api/trufinha/acoes?status=xpto')).status, 400);
    });

    it('desfazer de criar: remove o insumo criado', async () => {
      const { acaoId, confirmacao } = await proporEConfirmar('criar_insumo', { nome: 'Confeito', quantidade_embalagem: 1, unidade_embalagem: 'kg', preco_centavos: 2000 });
      assert.equal(confirmacao.status, 200);
      const total = await contar('ingredients');
      const d = await api('POST', `/api/trufinha/acoes/${acaoId}/desfazer`);
      assert.equal(d.status, 200, JSON.stringify(d.json));
      assert.equal(d.json.acao.status, 'desfeita');
      assert.equal(d.json.acao.pode_desfazer, false);
      assert.ok(d.json.acao.desfeita_em);
      assert.equal(await contar('ingredients'), total - 1);
      assert.equal((await api('POST', `/api/trufinha/acoes/${acaoId}/desfazer`)).status, 409);
    });

    it('desfazer de alterar: volta preço e nome anteriores', async () => {
      const { acaoId, confirmacao, proposta } = await proporEConfirmar('alterar_insumo', { id: ids.chocoA, nome: 'Chocolate Premium', preco_centavos: 4500 });
      assert.equal(confirmacao.status, 200, JSON.stringify(confirmacao.json));
      assert.ok(proposta.detalhes.some((d) => d.rotulo === 'Preço da embalagem' && d.antes === 'R$ 30,00' && d.depois === 'R$ 45,00'));
      let l = (await pool.query('SELECT nome, preco_embalagem_centavos FROM ingredients WHERE id = $1', [ids.chocoA])).rows[0];
      assert.equal(l.nome, 'Chocolate Premium');
      assert.equal(Number(l.preco_embalagem_centavos), 4500);
      const d = await api('POST', `/api/trufinha/acoes/${acaoId}/desfazer`);
      assert.equal(d.status, 200, JSON.stringify(d.json));
      l = (await pool.query('SELECT nome, preco_embalagem_centavos FROM ingredients WHERE id = $1', [ids.chocoA])).rows[0];
      assert.equal(l.nome, 'Chocolate A');
      assert.equal(Number(l.preco_embalagem_centavos), 3000);
    });

    it('desfazer bloqueado quando há dependente criado depois (e quando foi alterado depois)', async () => {
      const { acaoId } = await proporEConfirmar('criar_insumo', { nome: 'Cobertura', quantidade_embalagem: 1, unidade_embalagem: 'kg', preco_centavos: 3000 });
      const novo = Number((await pool.query('SELECT efeito FROM trufinha_acoes WHERE id = $1', [acaoId])).rows[0].efeito.id);
      // receita criada depois usando o insumo
      const { acaoId: recId, confirmacao } = await proporEConfirmar('criar_receita', {
        nome: 'Brigadeiro de Cobertura', rendimento_unidades: 20, categoria: 'Outros',
        itens: [{ ingrediente_id: novo, quantidade: 200, unidade: 'g' }],
      });
      assert.equal(confirmacao.status, 200, JSON.stringify(confirmacao.json));
      const total = await contar('ingredients');
      const bloqueado = await api('POST', `/api/trufinha/acoes/${acaoId}/desfazer`);
      assert.equal(bloqueado.status, 409);
      assert.match(bloqueado.json.error, /Não dá para desfazer/);
      assert.equal(await contar('ingredients'), total, 'nada pode ter sido apagado');
      assert.equal((await pool.query('SELECT status FROM trufinha_acoes WHERE id = $1', [acaoId])).rows[0].status, 'executada');
      // desfazendo a receita primeiro, o insumo pode ser desfeito
      assert.equal((await api('POST', `/api/trufinha/acoes/${recId}/desfazer`)).status, 200);
      // alteração direta depois também bloqueia
      await pool.query("UPDATE ingredients SET nome = 'Cobertura X', updated_at = now() + interval '1 second' WHERE id = $1", [novo]);
      assert.equal((await api('POST', `/api/trufinha/acoes/${acaoId}/desfazer`)).status, 409);
    });

    it('receita: criar com ingredientes, alterar ingredientes e desfazer volta aos ingredientes anteriores', async () => {
      const criada = await proporEConfirmar('criar_receita', {
        nome: 'Dindim de Ninho', rendimento_unidades: 10, categoria: 'Dindins — Especiais', tempo_minutos: 30, valor_hora_centavos: 1500,
        itens: [{ ingrediente_id: ids.leiteA, quantidade: 395, unidade: 'g' }, { ingrediente_id: ids.chocoA, quantidade: 100, unidade: 'g' }],
      });
      assert.equal(criada.confirmacao.status, 200, JSON.stringify(criada.confirmacao.json));
      assert.match(criada.proposta.resumo, /Criar receita Dindim de Ninho com 2 ingredientes/);
      const recId = (await pool.query('SELECT efeito FROM trufinha_acoes WHERE id = $1', [criada.acaoId])).rows[0].efeito.id;
      const alt = await proporEConfirmar('alterar_receita', { id: recId, itens: [{ ingrediente_id: ids.leiteA, quantidade: 500, unidade: 'g' }], rendimento_unidades: 12 });
      assert.equal(alt.confirmacao.status, 200, JSON.stringify(alt.confirmacao.json));
      let itens = (await pool.query('SELECT ingredient_id, quantidade FROM recipe_items WHERE recipe_id = $1', [recId])).rows;
      assert.equal(itens.length, 1);
      assert.equal(Number(itens[0].quantidade), 500);
      const d = await api('POST', `/api/trufinha/acoes/${alt.acaoId}/desfazer`);
      assert.equal(d.status, 200, JSON.stringify(d.json));
      itens = (await pool.query('SELECT ingredient_id, quantidade FROM recipe_items WHERE recipe_id = $1 ORDER BY quantidade', [recId])).rows;
      assert.deepEqual(itens.map((i) => Number(i.quantidade)), [100, 395]);
      const rec = (await pool.query('SELECT rendimento_unidades FROM recipes WHERE id = $1', [recId])).rows[0];
      assert.equal(Number(rec.rendimento_unidades), 10);
    });

    it('sabor: criar, alterar preço e desfazer', async () => {
      const c = await proporEConfirmar('criar_sabor', { nome: 'Trufa de Pistache', preco_centavos: 950 });
      assert.equal(c.confirmacao.status, 200, JSON.stringify(c.confirmacao.json));
      const pid = (await pool.query('SELECT efeito FROM trufinha_acoes WHERE id = $1', [c.acaoId])).rows[0].efeito.id;
      const alt = await proporEConfirmar('alterar_sabor', { id: pid, preco_centavos: 1100 });
      assert.equal(alt.confirmacao.status, 200, JSON.stringify(alt.confirmacao.json));
      assert.equal(Number((await pool.query('SELECT preco_centavos FROM products WHERE id = $1', [pid])).rows[0].preco_centavos), 1100);
      assert.equal((await api('POST', `/api/trufinha/acoes/${alt.acaoId}/desfazer`)).status, 200);
      assert.equal(Number((await pool.query('SELECT preco_centavos FROM products WHERE id = $1', [pid])).rows[0].preco_centavos), 950);
      assert.equal((await api('POST', `/api/trufinha/acoes/${c.acaoId}/desfazer`)).status, 200);
      assert.equal((await pool.query('SELECT 1 FROM products WHERE id = $1', [pid])).rows.length, 0);
    });

    it('cliente e gasto: criar, alterar e desfazer', async () => {
      const cli = await proporEConfirmar('criar_cliente', { nome: 'Joana Lima', telefone: '(11) 98888-7777' });
      assert.equal(cli.confirmacao.status, 200, JSON.stringify(cli.confirmacao.json));
      const cid = (await pool.query('SELECT efeito FROM trufinha_acoes WHERE id = $1', [cli.acaoId])).rows[0].efeito.id;
      const altc = await proporEConfirmar('alterar_cliente', { id: cid, observacoes: 'Gosta de trufa branca' });
      assert.equal(altc.confirmacao.status, 200);
      assert.equal((await api('POST', `/api/trufinha/acoes/${altc.acaoId}/desfazer`)).status, 200);
      assert.equal((await pool.query('SELECT observacoes FROM customers WHERE id = $1', [cid])).rows[0].observacoes, null);

      const g = await proporEConfirmar('registrar_gasto', { data: '2026-12-10', descricao: 'Gás de cozinha', categoria: 'contas', valor_centavos: 9500 });
      assert.equal(g.confirmacao.status, 200, JSON.stringify(g.confirmacao.json));
      const gid = (await pool.query('SELECT efeito FROM trufinha_acoes WHERE id = $1', [g.acaoId])).rows[0].efeito.id;
      const altg = await proporEConfirmar('alterar_gasto', { id: gid, valor_centavos: 10000 });
      assert.equal(altg.confirmacao.status, 200, JSON.stringify(altg.confirmacao.json));
      assert.equal((await api('POST', `/api/trufinha/acoes/${altg.acaoId}/desfazer`)).status, 200);
      assert.equal(Number((await pool.query('SELECT valor_centavos FROM gastos_extras WHERE id = $1', [gid])).rows[0].valor_centavos), 9500);
      assert.equal((await api('POST', `/api/trufinha/acoes/${g.acaoId}/desfazer`)).status, 200);
      assert.equal((await pool.query('SELECT 1 FROM gastos_extras WHERE id = $1', [gid])).rows.length, 0);
    });

    it('encomenda: criar, alterar data/observação e desfazer (cancela)', async () => {
      const entrega = new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString();
      const nova = new Date(Date.now() + 6 * 24 * 3600 * 1000).toISOString();
      const c = await proporEConfirmar('criar_encomenda', { customer_id: ids.cliA, entrega_em: entrega, itens: [{ product_id: ids.prodA, quantidade: 20 }], observacoes: 'Sem lactose' });
      assert.equal(c.confirmacao.status, 200, JSON.stringify(c.confirmacao.json));
      const oid = (await pool.query('SELECT efeito FROM trufinha_acoes WHERE id = $1', [c.acaoId])).rows[0].efeito.id;
      const alt = await proporEConfirmar('alterar_encomenda', { id: oid, entrega_em: nova, observacoes: 'Caixa de presente' });
      assert.equal(alt.confirmacao.status, 200, JSON.stringify(alt.confirmacao.json));
      let o = (await pool.query('SELECT entrega_em, observacoes FROM orders WHERE id = $1', [oid])).rows[0];
      assert.equal(o.observacoes, 'Caixa de presente');
      assert.equal((await api('POST', `/api/trufinha/acoes/${alt.acaoId}/desfazer`)).status, 200);
      o = (await pool.query('SELECT entrega_em, observacoes FROM orders WHERE id = $1', [oid])).rows[0];
      assert.equal(o.observacoes, 'Sem lactose');
      assert.equal(new Date(o.entrega_em).toISOString(), entrega);
      assert.equal((await api('POST', `/api/trufinha/acoes/${c.acaoId}/desfazer`)).status, 200);
      assert.equal((await pool.query('SELECT status FROM orders WHERE id = $1', [oid])).rows[0].status, 'cancelado');
    });

    it('encomenda já paga não pode ser alterada pela Trufinha', async () => {
      const entrega = new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString();
      const c = await proporEConfirmar('criar_encomenda', { entrega_em: entrega, itens: [{ product_id: ids.prodA, quantidade: 1 }] });
      const oid = (await pool.query('SELECT efeito FROM trufinha_acoes WHERE id = $1', [c.acaoId])).rows[0].efeito.id;
      await pool.query('UPDATE orders SET pago_centavos = 100 WHERE id = $1', [oid]);
      corposRecebidos = [];
      const r = await dizer('muda', [chama(['alterar_encomenda', { id: oid, observacoes: 'x' }]), fala('Não deu.')]);
      assert.deepEqual(r.json.acoes, []);
      const resp = corposRecebidos[1].corpo.contents.at(-1).parts[0].functionResponse.response.resultado;
      assert.match(resp.erro, /não paga e não entregue/);
    });

    it('proposta expirada (30 min) responde 409; recusar funciona uma vez', async () => {
      const r = await dizer('gasto', [chama(['registrar_gasto', { data: '2026-12-11', descricao: 'Embalagens', valor_centavos: 3000 }]), fala('ok')]);
      const id = r.json.acoes[0].id;
      await pool.query("UPDATE trufinha_acoes SET criada_em = now() - interval '31 minutes' WHERE id = $1", [id]);
      const antes = await contar('gastos_extras');
      const c = await api('POST', `/api/trufinha/acoes/${id}/confirmar`);
      assert.equal(c.status, 409);
      assert.match(c.json.error, /proposta expirada/i);
      assert.equal(await contar('gastos_extras'), antes);

      const r2 = await dizer('gasto', [chama(['registrar_gasto', { data: '2026-12-11', descricao: 'Fitas', valor_centavos: 500 }]), fala('ok')]);
      const id2 = r2.json.acoes[0].id;
      const rec = await api('POST', `/api/trufinha/acoes/${id2}/recusar`);
      assert.equal(rec.status, 200);
      assert.equal(rec.json.acao.status, 'recusada');
      assert.equal((await api('POST', `/api/trufinha/acoes/${id2}/confirmar`)).status, 409);
      assert.equal((await api('POST', `/api/trufinha/acoes/${id2}/recusar`)).status, 409);
    });

    it('execução que falha: nada fica gravado e a ação vira "falhou"', async () => {
      const r = await dizer('crie', [chama(['criar_insumo', { nome: 'Duplicável', quantidade_embalagem: 1, unidade_embalagem: 'kg', preco_centavos: 100 }]), fala('ok')]);
      const id = r.json.acoes[0].id;
      await pool.query("INSERT INTO ingredients (organization_id, nome, unidade_base, tamanho_embalagem_base, preco_embalagem_centavos) VALUES ($1, 'Duplicável', 'g', 1000, 100)", [ids.orgA]);
      const c = await api('POST', `/api/trufinha/acoes/${id}/confirmar`);
      assert.ok(c.status >= 400 && c.status < 500, `status ${c.status}`);
      const a = (await pool.query('SELECT status, erro FROM trufinha_acoes WHERE id = $1', [id])).rows[0];
      assert.equal(a.status, 'falhou');
      assert.ok(a.erro);
      assert.equal((await pool.query("SELECT count(*)::int AS n FROM ingredients WHERE organization_id = $1 AND lower(nome) = 'duplicável'", [ids.orgA])).rows[0].n, 1);
    });

    it('desfazer_acao por conversa: proposta exige confirmação e então desfaz', async () => {
      const { acaoId } = await proporEConfirmar('registrar_gasto', { data: '2026-12-12', descricao: 'Sacolas', valor_centavos: 2000 });
      const gid = (await pool.query('SELECT efeito FROM trufinha_acoes WHERE id = $1', [acaoId])).rows[0].efeito.id;
      const r = await dizer('desfaz o gasto', [chama(['listar_acoes_recentes', {}]), chama(['desfazer_acao', { acao_id: acaoId }]), fala('Confirme para desfazer.')]);
      assert.equal(r.json.acoes.length, 1);
      assert.equal(r.json.acoes[0].ferramenta, 'desfazer_acao');
      assert.equal((await pool.query('SELECT 1 FROM gastos_extras WHERE id = $1', [gid])).rows.length, 1, 'ainda não desfez');
      const c = await api('POST', `/api/trufinha/acoes/${r.json.acoes[0].id}/confirmar`);
      assert.equal(c.status, 200, JSON.stringify(c.json));
      assert.equal((await pool.query('SELECT 1 FROM gastos_extras WHERE id = $1', [gid])).rows.length, 0);
      assert.equal((await pool.query('SELECT status FROM trufinha_acoes WHERE id = $1', [acaoId])).rows[0].status, 'desfeita');
    });
  });

  describe('lote e registro para restaurar', () => {
    const acaoDe = async (id) => (await pool.query('SELECT * FROM trufinha_acoes WHERE id = $1', [id])).rows[0];
    const preco = async (id) => Number((await pool.query('SELECT preco_centavos FROM products WHERE id = $1', [id])).rows[0].preco_centavos);
    const criarSabor = async (nome, centavos, org = ids.orgA, extra = {}) => Number((await pool.query(
      'INSERT INTO products (organization_id, nome, preco_centavos, categoria, ativo) VALUES ($1, $2, $3, COALESCE($4, \'Outros\'), $5) RETURNING id',
      [org, nome, centavos, extra.categoria ?? null, extra.ativo ?? true])).rows[0].id);
    const resposta = (i = 1) => corposRecebidos[i].corpo.contents.at(-1).parts[0].functionResponse.response.resultado;

    it('sobe o preço de vários por filtro, com conta do servidor; desfazer volta todos', async () => {
      const a = await criarSabor('Lote Um', 1000);
      const b = await criarSabor('Lote Dois', 755);
      const inativo = await criarSabor('Lote Parado', 500, ids.orgA, { ativo: false });
      const outra = await criarSabor('Lote da Loja B', 1000, ids.orgB);
      const { acaoId, proposta, confirmacao } = await proporEConfirmar('alterar_sabores_em_lote', {
        filtro: { busca: 'lote' }, ajuste: { campo: 'preco_centavos', percentual: 10, arredondar_para_centavos: 50 },
      });
      assert.equal(proposta.ferramenta, 'lote');
      assert.match(proposta.resumo, /Alterar 2 sabores \(\+10%/);
      assert.deepEqual(proposta.detalhes, [
        { rotulo: 'Lote Dois', antes: 'R$ 7,55', depois: 'R$ 8,50' },
        { rotulo: 'Lote Um', antes: 'R$ 10,00', depois: 'R$ 11,00' },
      ]);
      assert.equal(confirmacao.status, 200, JSON.stringify(confirmacao.json));
      assert.deepEqual([await preco(a), await preco(b), await preco(inativo), await preco(outra)], [1100, 850, 500, 1000]);
      assert.equal(confirmacao.json.acao.itens.length, 2);
      const log = (await acaoDe(acaoId)).efeito.itens;
      assert.ok(log.every((i) => i.antes.preco_centavos && i.efeito.depois.preco_centavos), 'antes e depois de cada item');
      const d = await api('POST', `/api/trufinha/acoes/${acaoId}/desfazer`);
      assert.equal(d.status, 200, JSON.stringify(d.json));
      assert.equal(d.json.acao.status, 'desfeita');
      assert.deepEqual([await preco(a), await preco(b)], [1000, 755]);
      await pool.query('DELETE FROM products WHERE id = $1', [outra]);
    });

    it('restaura um item só; o que foi mexido depois fica de fora, e forcar preserva a outra edição', async () => {
      const a = await criarSabor('Parcial A', 1000);
      const b = await criarSabor('Parcial B', 1000);
      const c = await criarSabor('Parcial C', 1000);
      const { acaoId } = await proporEConfirmar('alterar_sabores_em_lote', { filtro: { ids: [a, b, c] }, ajuste: { somar_centavos: 200 } });
      const um = await api('POST', `/api/trufinha/acoes/${acaoId}/desfazer`, { corpo: { itens: [0] } });
      assert.equal(um.status, 200, JSON.stringify(um.json));
      assert.equal(um.json.acao.status, 'executada');
      assert.deepEqual(um.json.acao.itens.map((i) => i.desfeita), [true, false, false]);
      assert.deepEqual([await preco(a), await preco(b), await preco(c)], [1000, 1200, 1200]);

      await pool.query("UPDATE products SET descricao = 'editada depois', updated_at = now() + interval '1 second' WHERE id = $1", [b]);
      const resto = await api('POST', `/api/trufinha/acoes/${acaoId}/desfazer`);
      assert.equal(resto.status, 200);
      assert.equal(resto.json.pode_forcar, true);
      assert.match(resto.json.mensagem.texto, /Parcial B/);
      assert.deepEqual([await preco(b), await preco(c)], [1200, 1000]);

      const semForcar = await api('POST', `/api/trufinha/acoes/${acaoId}/desfazer`);
      assert.equal(semForcar.status, 409);
      assert.equal(semForcar.json.codigo, 'mudou_depois');
      const forcado = await api('POST', `/api/trufinha/acoes/${acaoId}/desfazer`, { corpo: { forcar: true } });
      assert.equal(forcado.json.acao.status, 'desfeita');
      const linha = (await pool.query('SELECT preco_centavos, descricao FROM products WHERE id = $1', [b])).rows[0];
      assert.equal(Number(linha.preco_centavos), 1000);
      assert.equal(linha.descricao, 'editada depois');
    });

    it('item recusado pela regra fica de fora com o motivo, e o resto muda', async () => {
      const ok = await criarSabor('Margem Boa', 1000);
      const ruim = await criarSabor('Margem Ruim', 1000);
      await pool.query('UPDATE products SET custo_manual_centavos = 900 WHERE id = $1', [ruim]);
      await pool.query('UPDATE products SET margem_minima_percentual = 5 WHERE id = $1', [ruim]);
      const { proposta, confirmacao } = await proporEConfirmar('alterar_sabores_em_lote', { filtro: { busca: 'margem' }, ajuste: { percentual: -50 } });
      assert.match(proposta.resumo, /Alterar 1 sabores/);
      assert.ok(proposta.detalhes.some((d) => d.rotulo === 'Fica de fora: Margem Ruim' && d.depois));
      assert.equal(confirmacao.status, 200);
      assert.deepEqual([await preco(ok), await preco(ruim)], [500, 1000]);
    });

    it('filtro vazio, campo estranho e nada a mudar são recusados com explicação', async () => {
      for (const [args, padrao] of [
        [{ filtro: {}, ajuste: { percentual: 10 } }, /Diga quais/],
        [{ filtro: { todos: true }, mudancas: { foto: 'x' } }, /Não dá para mudar em lote: foto/],
        [{ filtro: { todos: true } }, /Diga o que mudar/],
        [{ filtro: { busca: 'zzz' }, ajuste: { percentual: 10 } }, /Nenhum cadastro combina/],
        [{ filtro: { todos: true }, ajuste: { percentual: -100 } }, /Percentual inválido/],
      ]) {
        corposRecebidos = [];
        const r = await dizer('lote', [chama(['alterar_sabores_em_lote', args]), fala('Não deu.')]);
        assert.deepEqual(r.json.acoes, []);
        assert.match(resposta().erro, padrao);
      }
    });

    it('várias propostas na mesma mensagem viram um cartão só, tudo confirmado e desfeito junto', async () => {
      const total = await contar('ingredients');
      const r = await dizer('cadastra', [chama(
        ['criar_insumo', { nome: 'Vários A', quantidade_embalagem: 1, unidade_embalagem: 'kg', preco_centavos: 100 }],
        ['criar_insumo', { nome: 'Vários B', quantidade_embalagem: 1, unidade_embalagem: 'kg', preco_centavos: 200 }],
        ['registrar_gasto', { data: '2026-12-10', descricao: 'Feira', valor_centavos: 3000 }],
      ), fala('Confira.')]);
      assert.equal(r.json.acoes.length, 1);
      const [a] = r.json.acoes;
      assert.deepEqual([a.ferramenta, a.detalhes.length, a.resumo], ['lote', 3, '3 mudanças de uma vez']);
      assert.deepEqual([...a.modulos_afetados].sort(), ['financeiro', 'insumos']);
      assert.deepEqual(r.json.mensagens[1].acao_ids, [a.id]);
      assert.equal((await api('POST', `/api/trufinha/acoes/${a.id}/confirmar`)).status, 200);
      assert.equal(await contar('ingredients'), total + 2);
      assert.equal((await api('POST', `/api/trufinha/acoes/${a.id}/desfazer`)).json.acao.status, 'desfeita');
      assert.equal(await contar('ingredients'), total);
    });

    it('troca um ingrediente em todas as receitas que o usam, e volta', async () => {
      const recs = [];
      for (const nome of ['Troca Um', 'Troca Dois']) {
        const { acaoId } = await proporEConfirmar('criar_receita', { nome, rendimento_unidades: 10, itens: [{ ingrediente_id: ids.leiteA, quantidade: 100, unidade: 'g' }] });
        recs.push((await acaoDe(acaoId)).efeito.id);
      }
      const usados = async () => (await pool.query('SELECT DISTINCT ingredient_id FROM recipe_items WHERE recipe_id = ANY($1::bigint[])', [recs])).rows.map((x) => Number(x.ingredient_id));
      const { acaoId, confirmacao } = await proporEConfirmar('alterar_receitas_em_lote', {
        filtro: { com_insumo_id: ids.leiteA, busca: 'troca' }, mudancas: { trocar_insumo: { de_id: ids.leiteA, para_id: ids.chocoA }, validade_dias: 60 },
      });
      assert.equal(confirmacao.status, 200, JSON.stringify(confirmacao.json));
      assert.deepEqual(await usados(), [ids.chocoA]);
      // editada depois: forcar volta o ingrediente e mantém o rendimento novo
      await pool.query("UPDATE recipes SET rendimento_unidades = 30, updated_at = now() + interval '1 second' WHERE id = $1", [recs[0]]);
      assert.equal((await api('POST', `/api/trufinha/acoes/${acaoId}/desfazer`, { corpo: { forcar: true } })).json.acao.status, 'desfeita');
      assert.deepEqual(await usados(), [ids.leiteA]);
      assert.equal(Number((await pool.query('SELECT rendimento_unidades FROM recipes WHERE id = $1', [recs[0]])).rows[0].rendimento_unidades), 30);
    });

    it('insumos, clientes e gastos em lote; apagar gasto volta igual', async () => {
      const i = await proporEConfirmar('alterar_insumos_em_lote', { filtro: { ids: [ids.leiteA, ids.chocoA] }, ajuste: { percentual: 10 }, mudancas: { estoque_minimo: { quantidade: 2, unidade: 'kg' } } });
      assert.equal(i.confirmacao.status, 200, JSON.stringify(i.confirmacao.json));
      const linha = (await pool.query('SELECT preco_embalagem_centavos, estoque_minimo_base FROM ingredients WHERE id = $1', [ids.leiteA])).rows[0];
      assert.deepEqual([Number(linha.preco_embalagem_centavos), Number(linha.estoque_minimo_base)], [759, 2000]);
      assert.equal((await api('POST', `/api/trufinha/acoes/${i.acaoId}/desfazer`)).status, 200);
      const cli = await proporEConfirmar('alterar_clientes_em_lote', { filtro: { todos: true }, mudancas: { observacoes: 'Natal' } });
      assert.equal(cli.confirmacao.status, 200, JSON.stringify(cli.confirmacao.json));
      const gasto = await proporEConfirmar('registrar_gasto', { data: '2026-11-03', descricao: 'Aluguel', valor_centavos: 50000 });
      const gid = (await acaoDe(gasto.acaoId)).efeito.id;
      const g = await proporEConfirmar('alterar_gastos_em_lote', { filtro: { mes: '2026-11' }, mudancas: { categoria: 'contas' } });
      assert.equal(g.confirmacao.status, 200, JSON.stringify(g.confirmacao.json));
      const foto = async () => (await pool.query('SELECT to_jsonb(t) AS f FROM gastos_extras t WHERE id = $1', [gid])).rows[0]?.f;
      const antes = await foto();
      const ap = await proporEConfirmar('apagar_gasto', { id: gid });
      assert.equal(await foto(), undefined);
      assert.equal((await api('POST', `/api/trufinha/acoes/${ap.acaoId}/desfazer`)).status, 200);
      assert.deepEqual(await foto(), antes);
    });

    it('contagem de estoque de insumo e sabor; desfazer tira só a diferença', async () => {
      const saldo = async (tipo, id) => Number((await pool.query('SELECT COALESCE(SUM(delta_milesimos), 0) AS s FROM stock_movements WHERE item_tipo = $1 AND item_id = $2', [tipo, id])).rows[0].s) / 1000;
      const a = await proporEConfirmar('contar_estoque', { item: 'insumo', id: ids.leiteA, saldo_contado: 2.5, unidade: 'kg' });
      assert.equal(a.confirmacao.status, 200, JSON.stringify(a.confirmacao.json));
      assert.equal(await saldo('insumo', ids.leiteA), 2500);
      const b = await proporEConfirmar('contar_estoque', { item: 'sabor', id: ids.prodA, saldo_contado: 12 });
      assert.equal(await saldo('produto', ids.prodA), 12);
      const zero = await proporEConfirmar('contar_estoque', { item: 'sabor', id: ids.prodA, saldo_contado: 0 });
      assert.equal(await saldo('produto', ids.prodA), 0);
      for (const x of [zero, b, a]) assert.equal((await api('POST', `/api/trufinha/acoes/${x.acaoId}/desfazer`)).status, 200);
      assert.deepEqual([await saldo('insumo', ids.leiteA), await saldo('produto', ids.prodA)], [0, 0]);
      const r = await dizer('estoque', [chama(['consultar_estoque', { item: 'insumo' }], ['consultar_estoque', { item: 'sabor' }]), fala('Ok')]);
      assert.equal(r.status, 200);
      for (const p of corposRecebidos.at(-1).corpo.contents.at(-1).parts) assert.ok(p.functionResponse.response.resultado.itens.length > 0);
    });

    it('a dona vê e restaura o que o gerente fez; o gerente não vê o da dona', async () => {
      const r = await dizer('gasto', [chama(['registrar_gasto', { data: '2026-12-10', descricao: 'Do gerente', valor_centavos: 100 }]), fala('ok')], { usuario: ids.gerenteA });
      const id = r.json.acoes[0].id;
      assert.equal((await api('POST', `/api/trufinha/acoes/${id}/confirmar`)).status, 404, 'confirmar continua só de quem pediu');
      assert.equal((await api('POST', `/api/trufinha/acoes/${id}/confirmar`, { usuario: ids.gerenteA })).status, 200);
      const daDona = (await api('GET', '/api/trufinha/acoes?status=executada,desfeita')).json;
      assert.equal(daDona.find((x) => x.id === id).usuario, 'Gerente A');
      const doGerente = (await api('GET', '/api/trufinha/acoes', { usuario: ids.gerenteA })).json;
      assert.ok(doGerente.every((x) => x.usuario === 'Gerente A'));
      assert.ok((await api('GET', `/api/trufinha/acoes?antes_de=${id}`)).json.every((x) => x.id < id));
      const alheia = daDona.find((x) => x.usuario === 'Dona A' && x.status === 'executada');
      assert.equal((await api('POST', `/api/trufinha/acoes/${alheia.id}/desfazer`, { usuario: ids.gerenteA })).status, 404);
      assert.equal((await api('POST', `/api/trufinha/acoes/${id}/desfazer`)).status, 200);
    });
  });

  describe('áudio', () => {
    it('transcreve (sem ferramentas), usa a transcrição como mensagem e não guarda o áudio', async () => {
      fila = [fala('quanto custa a trufa de ninho'), chama(['listar_produtos', { busca: 'ninho' }]), fala('A Trufa de Ninho custa R$ 8,00.')];
      const r = await api('POST', '/api/trufinha/mensagem-audio?tela=pedidos', { mime: 'audio/webm;codecs=opus', bruto: AUDIO });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.equal(r.json.transcricao, 'quanto custa a trufa de ninho');
      assert.equal(r.json.mensagens[0].texto, 'quanto custa a trufa de ninho');
      assert.equal(corposRecebidos[0].corpo.tools, undefined);
      assert.ok(JSON.stringify(corposRecebidos[0].corpo).includes(AUDIO.toString('base64')));
      assert.ok(!JSON.stringify(corposRecebidos.slice(1).map((c) => c.corpo)).includes(AUDIO.toString('base64')));
      assert.match(JSON.stringify(corposRecebidos[1].corpo.systemInstruction), /pedidos/);
      const guardado = JSON.stringify((await pool.query('SELECT * FROM trufinha_mensagens')).rows);
      assert.ok(!guardado.includes(AUDIO.toString('base64')));
    });

    it('formato inválido 400, grande demais 413, falha do Gemini 500', async () => {
      assert.equal((await api('POST', '/api/trufinha/mensagem-audio', { mime: 'text/plain', bruto: AUDIO })).status, 400);
      const grande = await api('POST', '/api/trufinha/mensagem-audio', { mime: 'audio/webm', bruto: Buffer.alloc(1024 * 1024 + 10) });
      assert.equal(grande.status, 413);
      fila = [erroHttp(400)];
      assert.equal((await api('POST', '/api/trufinha/mensagem-audio', { mime: 'audio/webm', bruto: AUDIO })).status, 500);
      // Transcreveu mas a resposta falhou: devolve a transcrição para a pessoa não falar de novo.
      fila = [fala('sobe os preços'), erroHttp(400)];
      const meio = await api('POST', '/api/trufinha/mensagem-audio', { mime: 'audio/webm', bruto: AUDIO });
      assert.equal(meio.status, 500);
      assert.equal(meio.json.transcricao, 'sobe os preços');
    });
  });

  describe('retenção', () => {
    it('apaga conversas, mensagens e ações com mais de 30 dias e preserva as recentes', async () => {
      const velha = Number((await pool.query(
        "INSERT INTO trufinha_conversas (organization_id, user_id, titulo, criada_em, atualizada_em) VALUES ($1, $2, 'velha', now() - interval '31 days', now() - interval '31 days') RETURNING id",
        [ids.orgA, ids.donaA])).rows[0].id);
      await pool.query("INSERT INTO trufinha_mensagens (conversa_id, organization_id, papel, texto, criada_em) VALUES ($1, $2, 'usuario', 'antiga', now() - interval '31 days')", [velha, ids.orgA]);
      const acaoVelha = Number((await pool.query(
        "INSERT INTO trufinha_acoes (organization_id, user_id, conversa_id, ferramenta, resumo, status, criada_em) VALUES ($1, $2, $3, 'criar_insumo', 'velha', 'executada', now() - interval '31 days') RETURNING id",
        [ids.orgA, ids.donaA, velha])).rows[0].id);
      const recente = (await dizer('oi recente', [fala('Oi!')])).json.conversa_id;
      const r = await limparHistorico(pool);
      assert.ok(r.conversas >= 1 && r.mensagens >= 1 && r.acoes >= 1);
      assert.equal((await pool.query('SELECT 1 FROM trufinha_conversas WHERE id = $1', [velha])).rows.length, 0);
      assert.equal((await pool.query('SELECT 1 FROM trufinha_mensagens WHERE conversa_id = $1', [velha])).rows.length, 0);
      assert.equal((await pool.query('SELECT 1 FROM trufinha_acoes WHERE id = $1', [acaoVelha])).rows.length, 0);
      assert.equal((await pool.query('SELECT 1 FROM trufinha_conversas WHERE id = $1', [recente])).rows.length, 1);
    });
  });
});
