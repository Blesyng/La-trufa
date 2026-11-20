'use strict';
/**
 * Testes HTTP de /api/clientes contra o Postgres descartável (npm test).
 * Cobrem isolamento entre duas lojas em TODAS as rotas (inclusive endereços), papéis,
 * busca com % e _ literais, paginação e teto, importação (formato, limites, simulação),
 * exportação (injeção de fórmula, cabeçalhos, registro sem dados) e campos forjados.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const {
  LIMITE_ALTO,
  criarBanco,
  subir,
  chamar,
  criarOrganizacao,
  criarUsuario,
} = require('../../tests/tenant/ambiente');

const ids = {};
let banco;
let base;
let fechar;
let contador = 0;

function cookieDe(id) {
  return { ladoces_access: emitirAccess({ id }) };
}

function criar(cookies, corpo) {
  return chamar(base, 'POST', '/api/clientes', { cookies, corpo });
}

function ver(cookies, id) {
  return chamar(base, 'GET', `/api/clientes/${id}`, { cookies });
}

function editar(cookies, id, corpo) {
  return chamar(base, 'PATCH', `/api/clientes/${id}`, { cookies, corpo });
}

function anonimizar(cookies, id) {
  return chamar(base, 'DELETE', `/api/clientes/${id}`, { cookies });
}

function listar(cookies, query = '') {
  return chamar(base, 'GET', `/api/clientes${query}`, { cookies });
}

function novoEndereco(cookies, clienteId, corpo) {
  return chamar(base, 'POST', `/api/clientes/${clienteId}/enderecos`, { cookies, corpo });
}

/** Envia o CSV como text/csv (o corpo cru passa pelo parser do próprio módulo). */
async function importar(cookies, texto, query = '') {
  const cabecalhos = { 'content-type': 'text/csv' };
  cabecalhos.cookie = Object.entries(cookies).map(([n, v]) => `${n}=${v}`).join('; ');
  const res = await fetch(`${base}/api/clientes/importar${query}`, {
    method: 'POST',
    headers: cabecalhos,
    body: texto,
  });
  const textoResposta = await res.text();
  let json = null;
  try {
    json = JSON.parse(textoResposta);
  } catch {
    json = null;
  }
  return { status: res.status, json, texto: textoResposta, headers: res.headers };
}

/** Loja nova com um dono, para os testes que contam registros e não podem ver outros dados. */
async function novaLoja() {
  contador += 1;
  const org = await criarOrganizacao(banco.pool, { nome: `Doceria ${contador}`, slug: `doceria-rotas-${contador}` });
  const dono = await criarUsuario(banco.pool, {
    org, email: `dono${contador}@rotas.test`, papel: 'owner', nome: `Dono ${contador}`,
  });
  return { org, dono };
}

async function contarClientes(org) {
  const { rows } = await banco.pool.query(
    'SELECT count(*)::int AS n FROM customers WHERE organization_id = $1',
    [org]
  );
  return rows[0].n;
}

describe('clientes: /api/clientes', () => {
  before(async () => {
    banco = await criarBanco('clientes_rotas');
    const { pool } = banco;

    ids.orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'doces-a-clientes' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'doces-b-clientes' });
    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@clientes-a.test', papel: 'owner', nome: 'Dona A' });
    ids.gerenteA = await criarUsuario(pool, { org: ids.orgA, email: 'gerente@clientes-a.test', papel: 'manager', nome: 'Gerente A' });
    ids.atendenteA = await criarUsuario(pool, { org: ids.orgA, email: 'atendente@clientes-a.test', papel: 'staff', nome: 'Atendente A' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@clientes-b.test', papel: 'owner', nome: 'Dono B' });
    ids.atendenteB = await criarUsuario(pool, { org: ids.orgB, email: 'atendente@clientes-b.test', papel: 'staff', nome: 'Atendente B' });

    const app = criarApp({ pool, limites: LIMITE_ALTO });
    ({ base, fechar } = await subir(app));
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  describe('criação, leitura e campos forjados', () => {
    it('cria cliente (201) e ignora organization_id forjado no corpo: fica na loja de quem criou', async () => {
      const r = await criar(cookieDe(ids.donaA), {
        nome: 'Ana Forjada', telefone: '(11) 98888-7777', organization_id: ids.orgB,
      });
      assert.equal(r.status, 201, r.texto);
      assert.equal(r.json.telefone, '5511988887777');
      const { rows } = await banco.pool.query('SELECT organization_id FROM customers WHERE id = $1', [r.json.id]);
      assert.equal(Number(rows[0].organization_id), ids.orgA);
    });

    it('a resposta não traz organization_id nem anonimizado_em', async () => {
      const r = await criar(cookieDe(ids.donaA), { nome: 'Campos' });
      assert.equal(r.status, 201);
      assert.ok(!('organization_id' in r.json) && !('anonimizado_em' in r.json));
    });

    it('GET /:id devolve o cliente com os endereços', async () => {
      const criado = await criar(cookieDe(ids.donaA), { nome: 'Com endereço' });
      const endereco = await novoEndereco(cookieDe(ids.donaA), criado.json.id, {
        logradouro: 'Rua das Rosas', cidade: 'Campinas', uf: 'sp', cep: '13000-000', principal: true,
      });
      assert.equal(endereco.status, 201, endereco.texto);
      assert.equal(endereco.json.uf, 'SP');

      const r = await ver(cookieDe(ids.donaA), criado.json.id);
      assert.equal(r.status, 200);
      assert.equal(r.json.enderecos.length, 1);
      assert.equal(r.json.enderecos[0].cep, '13000000');
    });

    it('id inválido (texto, decimal, injeção) responde 400', async () => {
      for (const id of ['abc', '1.5', encodeURIComponent('1 OR 1=1')]) {
        const r = await chamar(base, 'GET', `/api/clientes/${id}`, { cookies: cookieDe(ids.donaA) });
        assert.equal(r.status, 400, `id ${id}`);
      }
    });

    it('telefone inválido na criação é 400; telefone repetido na loja é 409 sem vazar o nome', async () => {
      const invalido = await criar(cookieDe(ids.donaA), { nome: 'X', telefone: '123' });
      assert.equal(invalido.status, 400);

      await criar(cookieDe(ids.donaA), { nome: 'Original', telefone: '11977776666' });
      const repetido = await criar(cookieDe(ids.donaA), { nome: 'Copia', telefone: '(11) 97777-6666' });
      assert.equal(repetido.status, 409);
      assert.ok(!repetido.texto.includes('Original'));
    });

    it('PATCH altera só o que foi enviado; PATCH vazio é 400', async () => {
      const criado = await criar(cookieDe(ids.donaA), { nome: 'Edita', email: 'edita@x.com' });
      const r = await editar(cookieDe(ids.donaA), criado.json.id, { observacoes: 'sem açúcar' });
      assert.equal(r.status, 200);
      assert.equal(r.json.email, 'edita@x.com');
      assert.equal(r.json.observacoes, 'sem açúcar');
      const vazio = await editar(cookieDe(ids.donaA), criado.json.id, {});
      assert.equal(vazio.status, 400);
    });
  });

  describe('isolamento entre duas lojas (todas as rotas)', () => {
    it('lista da loja A não mostra clientes da loja B', async () => {
      const deB = await criar(cookieDe(ids.donoB), { nome: 'Cliente só da B' });
      assert.equal(deB.status, 201);
      const r = await listar(cookieDe(ids.donaA), '?q=Cliente%20s%C3%B3%20da%20B');
      assert.equal(r.status, 200);
      assert.equal(r.json.total, 0);
    });

    it('cliente de outra loja responde 404 em leitura, edição e anonimização', async () => {
      const deB = await criar(cookieDe(ids.donoB), { nome: 'Intocável', telefone: '11966661111' });
      assert.equal((await ver(cookieDe(ids.donaA), deB.json.id)).status, 404);
      assert.equal((await editar(cookieDe(ids.donaA), deB.json.id, { nome: 'Invadido' })).status, 404);
      assert.equal((await anonimizar(cookieDe(ids.donaA), deB.json.id)).status, 404);

      const { rows } = await banco.pool.query('SELECT nome, anonimizado_em FROM customers WHERE id = $1', [deB.json.id]);
      assert.equal(rows[0].nome, 'Intocável', 'nada mudou na loja B');
      assert.equal(rows[0].anonimizado_em, null);
    });

    it('endereços: criar, editar e remover pela loja errada respondem 404', async () => {
      const deB = await criar(cookieDe(ids.donoB), { nome: 'Dono de endereço B' });
      const enderecoB = await novoEndereco(cookieDe(ids.donoB), deB.json.id, { logradouro: 'Rua B' });
      assert.equal(enderecoB.status, 201);

      const criarNaB = await novoEndereco(cookieDe(ids.donaA), deB.json.id, { logradouro: 'Rua invasora' });
      assert.equal(criarNaB.status, 404);

      const editarNaB = await chamar(base, 'PATCH', `/api/clientes/${deB.json.id}/enderecos/${enderecoB.json.id}`, {
        cookies: cookieDe(ids.donaA), corpo: { cidade: 'Invadida' },
      });
      assert.equal(editarNaB.status, 404);

      const removerNaB = await chamar(base, 'DELETE', `/api/clientes/${deB.json.id}/enderecos/${enderecoB.json.id}`, {
        cookies: cookieDe(ids.donaA),
      });
      assert.equal(removerNaB.status, 404);

      const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM customer_addresses WHERE id = $1', [enderecoB.json.id]);
      assert.equal(rows[0].n, 1, 'o endereço da B continua lá');
    });

    it('endereço de um cliente não pode ser editado pela URL de outro cliente da mesma loja', async () => {
      const cliente1 = await criar(cookieDe(ids.donaA), { nome: 'Cliente um' });
      const cliente2 = await criar(cookieDe(ids.donaA), { nome: 'Cliente dois' });
      const endereco = await novoEndereco(cookieDe(ids.donaA), cliente1.json.id, { logradouro: 'Rua 1' });
      const r = await chamar(base, 'PATCH', `/api/clientes/${cliente2.json.id}/enderecos/${endereco.json.id}`, {
        cookies: cookieDe(ids.donaA), corpo: { cidade: 'Errada' },
      });
      assert.equal(r.status, 404);
    });

    it('exportação da loja B não contém clientes da loja A', async () => {
      await criar(cookieDe(ids.donaA), { nome: 'Segredo da Loja A' });
      const r = await chamar(base, 'GET', '/api/clientes/exportar', { cookies: cookieDe(ids.donoB) });
      assert.equal(r.status, 200);
      assert.ok(!r.texto.includes('Segredo da Loja A'));
    });
  });

  describe('papéis', () => {
    it('staff cria, lê e edita (balcão), mas não anonimiza, não apaga endereço, não exporta nem importa', async () => {
      const criado = await criar(cookieDe(ids.atendenteA), { nome: 'Balcão' });
      assert.equal(criado.status, 201);
      assert.equal((await ver(cookieDe(ids.atendenteA), criado.json.id)).status, 200);
      assert.equal((await editar(cookieDe(ids.atendenteA), criado.json.id, { nome: 'Balcão 2' })).status, 200);

      assert.equal((await anonimizar(cookieDe(ids.atendenteA), criado.json.id)).status, 403);
      const endereco = await novoEndereco(cookieDe(ids.atendenteA), criado.json.id, { logradouro: 'Rua do balcão' });
      assert.equal(endereco.status, 201);
      const apagarEndereco = await chamar(base, 'DELETE', `/api/clientes/${criado.json.id}/enderecos/${endereco.json.id}`, {
        cookies: cookieDe(ids.atendenteA),
      });
      assert.equal(apagarEndereco.status, 403);
      assert.equal((await chamar(base, 'GET', '/api/clientes/exportar', { cookies: cookieDe(ids.atendenteA) })).status, 403);
      assert.equal((await importar(cookieDe(ids.atendenteA), 'nome\nX')).status, 403);
    });

    it('gerente (manager) anonimiza, exporta e importa', async () => {
      const criado = await criar(cookieDe(ids.gerenteA), { nome: 'Gerido' });
      assert.equal((await anonimizar(cookieDe(ids.gerenteA), criado.json.id)).status, 200);
      assert.equal((await chamar(base, 'GET', '/api/clientes/exportar', { cookies: cookieDe(ids.gerenteA) })).status, 200);
      assert.equal((await importar(cookieDe(ids.gerenteA), 'nome\nGerido2')).status, 200);
    });

    it('sem login: 401 em todas as rotas', async () => {
      assert.equal((await listar({})).status, 401);
      assert.equal((await chamar(base, 'POST', '/api/clientes', { corpo: { nome: 'x' } })).status, 401);
      assert.equal((await chamar(base, 'GET', '/api/clientes/exportar', {})).status, 401);
    });
  });

  describe('busca, paginação e ordenação', () => {
    it('busca com % e _ é literal: não vira curinga', async () => {
      const { dono } = await novaLoja();
      const cookies = cookieDe(dono);
      await criar(cookies, { nome: 'Ana 100%' });
      await criar(cookies, { nome: 'Bia 1000' });
      await criar(cookies, { nome: 'Caio_x' });
      await criar(cookies, { nome: 'CaioXx' });

      const porcento = await listar(cookies, '?q=%25');
      assert.deepEqual(porcento.json.items.map((i) => i.nome), ['Ana 100%']);
      const sublinhado = await listar(cookies, '?q=_');
      assert.deepEqual(sublinhado.json.items.map((i) => i.nome), ['Caio_x']);
      const cem = await listar(cookies, '?q=100%25');
      assert.equal(cem.json.total, 1, 'o % do meio não casa com "1000"');
    });

    it('busca alcança nome, telefone e e-mail', async () => {
      const { dono } = await novaLoja();
      const cookies = cookieDe(dono);
      await criar(cookies, { nome: 'Dona Fran', telefone: '11955550000', email: 'fran@doce.com' });
      assert.equal((await listar(cookies, '?q=fran')).json.total, 1);
      assert.equal((await listar(cookies, '?q=5550000')).json.total, 1);
      assert.equal((await listar(cookies, '?q=DOCE.COM')).json.total, 1);
    });

    it('paginação com teto de 100: limit 500 vira 100, e as páginas não se repetem', async () => {
      const { dono } = await novaLoja();
      const cookies = cookieDe(dono);
      for (const nome of ['Aline', 'Bruno', 'Clara']) await criar(cookies, { nome });

      const pagina1 = await listar(cookies, '?limit=2&page=1');
      const pagina2 = await listar(cookies, '?limit=2&page=2');
      assert.equal(pagina1.json.total, 3);
      assert.deepEqual(pagina1.json.items.map((i) => i.nome), ['Aline', 'Bruno']);
      assert.deepEqual(pagina2.json.items.map((i) => i.nome), ['Clara']);

      const teto = await listar(cookies, '?limit=500');
      assert.equal(teto.json.limit, 100);
    });

    it('ordenação só aceita a lista fixa; criado e atualizado funcionam', async () => {
      const { dono } = await novaLoja();
      const cookies = cookieDe(dono);
      await criar(cookies, { nome: 'Dani' });
      await criar(cookies, { nome: 'Eva' });
      const ordenada = await listar(cookies, '?ordem=criado&direcao=desc');
      assert.deepEqual(ordenada.json.items.map((i) => i.nome), ['Eva', 'Dani']);
      assert.equal((await listar(cookies, '?ordem=atualizado')).status, 200);
      const invalida = await listar(cookies, '?ordem=id;DROP');
      assert.equal(invalida.status, 400);
    });
  });

  describe('anonimização pela API', () => {
    it('DELETE anonimiza, responde 200 de novo na repetição, e o cliente some', async () => {
      const { dono } = await novaLoja();
      const cookies = cookieDe(dono);
      const criado = await criar(cookies, { nome: 'Vai sumir', telefone: '11944440000', email: 'some@x.com' });
      await novoEndereco(cookies, criado.json.id, { logradouro: 'Rua que some' });

      const primeira = await anonimizar(cookies, criado.json.id);
      const segunda = await anonimizar(cookies, criado.json.id);
      assert.equal(primeira.status, 200);
      assert.equal(segunda.status, 200, 'repetir é idempotente');

      assert.equal((await ver(cookies, criado.json.id)).status, 404);
      assert.equal((await editar(cookies, criado.json.id, { nome: 'Volta' })).status, 404);
      assert.equal((await listar(cookies)).json.total, 0);
    });

    it('depois de anonimizar, o mesmo telefone pode ser cadastrado de novo', async () => {
      const { dono } = await novaLoja();
      const cookies = cookieDe(dono);
      const antigo = await criar(cookies, { nome: 'Antigo', telefone: '11933330000' });
      await anonimizar(cookies, antigo.json.id);
      const novo = await criar(cookies, { nome: 'Novo', telefone: '11933330000' });
      assert.equal(novo.status, 201);
    });
  });

  describe('endereços pela API', () => {
    it('só um principal por cliente: o segundo principal tira o primeiro', async () => {
      const { dono } = await novaLoja();
      const cookies = cookieDe(dono);
      const cliente = await criar(cookies, { nome: 'Dois endereços' });
      await novoEndereco(cookies, cliente.json.id, { logradouro: 'Rua 1', principal: true });
      await novoEndereco(cookies, cliente.json.id, { logradouro: 'Rua 2', principal: true });
      const { json } = await ver(cookies, cliente.json.id);
      assert.equal(json.enderecos.filter((e) => e.principal).length, 1);
      assert.equal(json.enderecos.find((e) => e.principal).logradouro, 'Rua 2');
    });

    it('UF fora da lista e CEP com menos de 8 dígitos são 400', async () => {
      const { dono } = await novaLoja();
      const cookies = cookieDe(dono);
      const cliente = await criar(cookies, { nome: 'Endereço ruim' });
      assert.equal((await novoEndereco(cookies, cliente.json.id, { logradouro: 'Rua', uf: 'ZZ' })).status, 400);
      assert.equal((await novoEndereco(cookies, cliente.json.id, { logradouro: 'Rua', cep: '1234567' })).status, 400);
    });

    it('owner edita e remove endereço (200)', async () => {
      const { dono } = await novaLoja();
      const cookies = cookieDe(dono);
      const cliente = await criar(cookies, { nome: 'Edita endereço' });
      const endereco = await novoEndereco(cookies, cliente.json.id, { logradouro: 'Rua antiga' });
      const editado = await chamar(base, 'PATCH', `/api/clientes/${cliente.json.id}/enderecos/${endereco.json.id}`, {
        cookies, corpo: { logradouro: 'Rua nova' },
      });
      assert.equal(editado.status, 200);
      assert.equal(editado.json.logradouro, 'Rua nova');
      const removido = await chamar(base, 'DELETE', `/api/clientes/${cliente.json.id}/enderecos/${endereco.json.id}`, { cookies });
      assert.equal(removido.status, 200);
    });
  });

  describe('importação CSV pela API', () => {
    it('importa text/csv com ; e grava os criados (200 com o relatório)', async () => {
      const { org, dono } = await novaLoja();
      const r = await importar(cookieDe(dono), 'nome;telefone;email\nAna;11999991111;ana@x.com\nBia;11999992222;');
      assert.equal(r.status, 200, r.texto);
      assert.deepEqual(r.json, { criados: 2, ignorados: [], simulado: false });
      assert.equal(await contarClientes(org), 2);
    });

    it('?simular=true relata e não grava; valor diferente de true/false é 400', async () => {
      const { org, dono } = await novaLoja();
      const r = await importar(cookieDe(dono), 'nome\nCarla', '?simular=true');
      assert.equal(r.json.simulado, true);
      assert.equal(r.json.criados, 1);
      assert.equal(await contarClientes(org), 0);
      const invalido = await importar(cookieDe(dono), 'nome\nCarla', '?simular=sim');
      assert.equal(invalido.status, 400);
    });

    it('aceita JSON com o campo csv (corpo pequeno)', async () => {
      const { org, dono } = await novaLoja();
      const r = await chamar(base, 'POST', '/api/clientes/importar', {
        cookies: cookieDe(dono), corpo: { csv: 'nome,telefone\nDora,11999993333' },
      });
      assert.equal(r.status, 200, r.texto);
      assert.equal(r.json.criados, 1);
      assert.equal(await contarClientes(org), 1);
    });

    it('corpo que não é text/csv nem JSON com csv é 400', async () => {
      const { dono } = await novaLoja();
      const cabecalhos = { 'content-type': 'text/plain', cookie: `ladoces_access=${emitirAccess({ id: dono })}` };
      const res = await fetch(`${base}/api/clientes/importar`, { method: 'POST', headers: cabecalhos, body: 'nome\nX' });
      assert.equal(res.status, 400);
    });

    it('arquivo acima de 1 MB responde 413 e nada é gravado', async () => {
      const { org, dono } = await novaLoja();
      const r = await importar(cookieDe(dono), `nome\n${'a'.repeat(1024 * 1024 + 100)}`);
      assert.equal(r.status, 413);
      assert.equal(await contarClientes(org), 0);
    });

    it('mais de 2000 linhas responde 400 e nada é gravado', async () => {
      const { org, dono } = await novaLoja();
      const linhas = ['nome'];
      for (let i = 0; i < 2001; i++) linhas.push(`Pessoa ${i}`);
      const r = await importar(cookieDe(dono), linhas.join('\n'));
      assert.equal(r.status, 400);
      assert.equal(await contarClientes(org), 0);
    });
  });

  describe('exportação CSV pela API', () => {
    it('responde como anexo, sem cache, com BOM e cabeçalho', async () => {
      const { dono } = await novaLoja();
      await criar(cookieDe(dono), { nome: 'Exporta', telefone: '11911112222' });
      const res = await fetch(`${base}/api/clientes/exportar`, { headers: { cookie: `ladoces_access=${emitirAccess({ id: dono })}` } });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-disposition'), 'attachment; filename="clientes.csv"');
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.match(res.headers.get('content-type'), /^text\/csv/);
      // Lê os bytes crus: res.text() tira o BOM pela especificação do fetch.
      const bytes = Buffer.from(await res.arrayBuffer());
      assert.equal(bytes.subarray(0, 3).toString('hex'), 'efbbbf', 'começa com BOM UTF-8');
      const texto = bytes.toString('utf8');
      assert.ok(texto.includes('nome;telefone;email;data_nascimento;observacoes;aceita_marketing'));
      assert.ok(texto.includes('Exporta;5511911112222;'));
    });

    it('neutraliza fórmula de um nome que começa com = (feito pela API)', async () => {
      const { dono } = await novaLoja();
      await criar(cookieDe(dono), { nome: '=cmd|"/c calc"!A1' });
      const r = await chamar(base, 'GET', '/api/clientes/exportar', { cookies: cookieDe(dono) });
      const linhaDados = r.texto.replace(/^﻿/, '').split('\r\n')[1];
      assert.ok(linhaDados.startsWith('"\'=cmd'), `linha: ${linhaDados}`);
    });

    it('registra a exportação em activity_logs só com a quantidade', async () => {
      const { org, dono } = await novaLoja();
      await criar(cookieDe(dono), { nome: 'Sigilo', telefone: '11922223333' });
      await chamar(base, 'GET', '/api/clientes/exportar', { cookies: cookieDe(dono) });
      const { rows } = await banco.pool.query(
        "SELECT detalhes FROM activity_logs WHERE organization_id = $1 AND acao = 'clientes_exportados'",
        [org]
      );
      assert.equal(rows.length, 1);
      assert.deepEqual(rows[0].detalhes, { quantidade: 1 });
      assert.ok(!JSON.stringify(rows[0].detalhes).includes('Sigilo'));
    });
  });
});
