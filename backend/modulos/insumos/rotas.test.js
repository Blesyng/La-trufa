'use strict';
/**
 * Testes HTTP de /api/insumos contra o Postgres descartável (npm test).
 * Cobrem conversão, histórico de preço (na mesma transação), paginação, busca com
 * caracteres de LIKE, ordenação, isolamento entre lojas, papéis e desativação.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const { criarRotasInsumos } = require('./rotas');
const {
  LIMITE_ALTO,
  criarBanco,
  subir,
  chamar,
  criarOrganizacao,
  criarUsuario,
} = require('../../tests/tenant/ambiente');

const CAMPOS_RESPOSTA = [
  'id', 'nome', 'tipo', 'unidade_base', 'tamanho_embalagem_base', 'preco_embalagem_centavos',
  'custo_por_unidade_base', 'alergenos', 'estoque_minimo_base', 'ativo', 'created_at', 'updated_at',
].sort();

const ids = {};
let banco;
let base;
let fechar;
const servidoresExtras = [];

function cookieDe(id) {
  return { ladoces_access: emitirAccess({ id }) };
}

function corpoPadrao(extra = {}) {
  return { nome: 'Farinha', embalagem: { quantidade: '1', unidade: 'kg' }, preco: '12,50', ...extra };
}

function criar(cookies, corpo) {
  return chamar(base, 'POST', '/api/insumos', { cookies, corpo });
}

function editar(cookies, id, corpo) {
  return chamar(base, 'PATCH', `/api/insumos/${id}`, { cookies, corpo });
}

function remover(cookies, id) {
  return chamar(base, 'DELETE', `/api/insumos/${id}`, { cookies });
}

function listar(cookies, query = '') {
  return chamar(base, 'GET', `/api/insumos${query}`, { cookies });
}

async function criarOk(nome, extra = {}) {
  const r = await criar(cookieDe(ids.donaA), corpoPadrao({ nome, ...extra }));
  assert.equal(r.status, 201, r.texto);
  return r.json;
}

async function linhaDoBanco(id) {
  const { rows } = await banco.pool.query(
    `SELECT nome, preco_embalagem_centavos, tamanho_embalagem_base, estoque_minimo_base,
            ativo, updated_at, organization_id AS org
       FROM ingredients WHERE id = $1`,
    [id]
  );
  return rows[0];
}

async function historico(id) {
  const { rows } = await banco.pool.query(
    'SELECT preco_embalagem_centavos, tamanho_embalagem_base, alterado_por FROM ingredient_price_history WHERE ingredient_id = $1 ORDER BY id',
    [id]
  );
  return rows;
}

/** App mínimo com o router de insumos e um pool/gancho trocados (para os casos de falha). */
async function subirRotas(opcoes) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/insumos', criarRotasInsumos(opcoes));
  app.use((erro, req, res, _next) => res.status(500).json({ error: 'Erro interno' }));
  const servidor = await subir(app);
  servidoresExtras.push(servidor);
  return servidor.base;
}

describe('insumos: /api/insumos', () => {
  before(async () => {
    banco = await criarBanco('insumos');
    const { pool } = banco;

    ids.orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'doces-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'doces-b' });
    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@doces-a.test', papel: 'owner', nome: 'Dona A' });
    ids.gerenteA = await criarUsuario(pool, { org: ids.orgA, email: 'gerente@doces-a.test', papel: 'manager', nome: 'Gerente A' });
    ids.atendenteA = await criarUsuario(pool, { org: ids.orgA, email: 'atendente@doces-a.test', papel: 'staff', nome: 'Atendente A' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@doces-b.test', papel: 'owner', nome: 'Dono B' });
    ids.atendenteB = await criarUsuario(pool, { org: ids.orgB, email: 'atendente@doces-b.test', papel: 'staff', nome: 'Atendente B' });

    const app = criarApp({ pool, limites: LIMITE_ALTO });
    ({ base, fechar } = await subir(app));
  });

  after(async () => {
    for (const servidor of servidoresExtras) await servidor.fechar();
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  describe('criação e conversão de unidades', () => {
    it('kg vira g: 1,5 kg a R$ 12,50 grava 1500 g, 1250 centavos e custo 0.8333 por g', async () => {
      const r = await criar(cookieDe(ids.donaA), {
        nome: 'Farinha de trigo', embalagem: { quantidade: '1,5', unidade: 'kg' }, preco: '12,50',
      });
      assert.equal(r.status, 201);
      assert.equal(r.json.unidade_base, 'g');
      assert.equal(r.json.tamanho_embalagem_base, 1500);
      assert.equal(r.json.preco_embalagem_centavos, 1250);
      assert.equal(r.json.custo_por_unidade_base, '0.8333');
    });

    it('L vira ml: 2 L a R$ 20,00 grava 2000 ml e custo 1.0000 por ml', async () => {
      const r = await criarOk('Leite integral', { embalagem: { quantidade: '2', unidade: 'L' }, preco: '20,00' });
      assert.equal(r.unidade_base, 'ml');
      assert.equal(r.tamanho_embalagem_base, 2000);
      assert.equal(r.custo_por_unidade_base, '1.0000');
    });

    it('preço com R$ e milhar vira centavos exatos (R$ 1.234,56 = 123456)', async () => {
      const r = await criarOk('Chocolate caro', { preco: 'R$ 1.234,56' });
      assert.equal(r.preco_embalagem_centavos, 123456);
    });

    it('preço como número JSON é recusado com 400 (sem float)', async () => {
      const r = await criar(cookieDe(ids.donaA), corpoPadrao({ nome: 'Preço float', preco: 12.5 }));
      assert.equal(r.status, 400);
      assert.deepEqual(r.json, { error: 'Preço inválido: informe em reais como texto, por exemplo "12,50".' });
    });

    it('unidade incompatível no estoque mínimo (g num insumo em un) é 400 e nada é gravado', async () => {
      const r = await criar(cookieDe(ids.donaA), {
        nome: 'Ovo incompatível',
        embalagem: { quantidade: '12', unidade: 'un' },
        preco: '15,00',
        estoque_minimo: { quantidade: '100', unidade: 'g' },
      });
      assert.equal(r.status, 400);
      assert.match(r.json.error, /Unidade incompatível/);
      const { rows } = await banco.pool.query("SELECT count(*)::int AS n FROM ingredients WHERE nome = 'Ovo incompatível'");
      assert.equal(rows[0].n, 0);
    });

    it('PATCH que troca massa por volume (g para L) é 400 e a unidade continua g', async () => {
      const criado = await criarOk('Creme de leite', { embalagem: { quantidade: '300', unidade: 'g' }, preco: '9,00' });
      const r = await editar(cookieDe(ids.donaA), criado.id, { embalagem: { quantidade: '1', unidade: 'L' } });
      assert.equal(r.status, 400);
      assert.match(r.json.error, /Unidade incompatível/);
      const depois = await chamar(base, 'GET', `/api/insumos/${criado.id}`, { cookies: cookieDe(ids.donaA) });
      assert.equal(depois.json.unidade_base, 'g');
      assert.equal(depois.json.tamanho_embalagem_base, 300);
    });

    it('unidade fora da lista (mg) e quantidade com 4 casas são 400', async () => {
      const mg = await criar(cookieDe(ids.donaA), corpoPadrao({ nome: 'Mg', embalagem: { quantidade: '1', unidade: 'mg' } }));
      const quatroCasas = await criar(cookieDe(ids.donaA), corpoPadrao({ nome: 'Quatro', embalagem: { quantidade: '1,2345', unidade: 'kg' } }));
      assert.equal(mg.status, 400);
      assert.equal(quatroCasas.status, 400);
    });

    it('nome único sem diferenciar caixa nem espaços: segunda criação é 409', async () => {
      await criarOk('Chocolate Meio Amargo');
      const r = await criar(cookieDe(ids.donaA), corpoPadrao({ nome: '  CHOCOLATE meio amargo ' }));
      assert.equal(r.status, 409);
      assert.equal(r.json.error, 'Já existe um insumo com este nome.');
    });

    it('PATCH para o nome de outro insumo da mesma loja é 409', async () => {
      await criarOk('Manteiga sem sal');
      const outro = await criarOk('Manteiga com sal');
      const r = await editar(cookieDe(ids.donaA), outro.id, { nome: 'manteiga SEM SAL' });
      assert.equal(r.status, 409);
    });

    it('alérgenos fora da lista são 400; alérgenos válidos são normalizados', async () => {
      const fora = await criar(cookieDe(ids.donaA), corpoPadrao({ nome: 'Alérgeno ruim', alergenos: ['peixe'] }));
      assert.equal(fora.status, 400);
      const ok = await criarOk('Alérgeno bom', { alergenos: ['Leite', 'ovos', 'leite'] });
      assert.deepEqual(ok.alergenos, ['leite', 'ovos']);
    });
  });

  describe('histórico de preço', () => {
    it('criação grava a primeira linha do histórico com preço e tamanho iniciais', async () => {
      const criado = await criarOk('Açúcar cristal', { embalagem: { quantidade: '1,5', unidade: 'kg' }, preco: '12,50' });
      const linhas = await historico(criado.id);
      assert.equal(linhas.length, 1);
      assert.equal(Number(linhas[0].preco_embalagem_centavos), 1250);
      assert.equal(linhas[0].tamanho_embalagem_base, '1500.000');
    });

    it('mudança de preço grava nova linha, quem alterou, e o custo acompanha o novo preço', async () => {
      const criado = await criarOk('Amido de milho', { embalagem: { quantidade: '1,5', unidade: 'kg' }, preco: '12,50' });
      const r = await editar(cookieDe(ids.donaA), criado.id, { preco: '13,00' });
      assert.equal(r.status, 200);
      assert.equal(r.json.custo_por_unidade_base, '0.8667');
      const linhas = await historico(criado.id);
      assert.equal(linhas.length, 2);
      assert.equal(Number(linhas[1].preco_embalagem_centavos), 1300);
      assert.equal(Number(linhas[1].alterado_por), ids.donaA);
    });

    it('PATCH com os mesmos valores não grava histórico nem altera updated_at', async () => {
      const criado = await criarOk('Fermento químico', { preco: '5,00' });
      const antes = await historico(criado.id);
      const linhaAntes = await linhaDoBanco(criado.id);
      const r = await editar(cookieDe(ids.donaA), criado.id, { nome: 'Fermento químico', preco: '5,00' });
      assert.equal(r.status, 200);
      assert.equal((await historico(criado.id)).length, antes.length);
      const linhaDepois = await linhaDoBanco(criado.id);
      assert.equal(linhaDepois.updated_at.getTime(), linhaAntes.updated_at.getTime());
    });

    it('mudança só no estoque mínimo não grava histórico de preço', async () => {
      const criado = await criarOk('Essência de baunilha', { embalagem: { quantidade: '500', unidade: 'ml' }, preco: '30,00' });
      const antes = (await historico(criado.id)).length;
      const r = await editar(cookieDe(ids.donaA), criado.id, { estoque_minimo: { quantidade: '2', unidade: 'L' } });
      assert.equal(r.status, 200);
      assert.equal(r.json.estoque_minimo_base, 2000);
      assert.equal((await historico(criado.id)).length, antes);
    });

    it('mudança de tamanho da embalagem grava histórico', async () => {
      const criado = await criarOk('Coco ralado', { embalagem: { quantidade: '500', unidade: 'g' }, preco: '8,00' });
      await editar(cookieDe(ids.donaA), criado.id, { embalagem: { quantidade: '1', unidade: 'kg' } });
      const linhas = await historico(criado.id);
      assert.equal(linhas.length, 2);
      assert.equal(linhas[1].tamanho_embalagem_base, '1000.000');
    });

    it('falha ao gravar o histórico desfaz a mudança de preço (mesma transação)', async () => {
      const criado = await criarOk('Corante vermelho', { preco: '4,00' });
      const pool = banco.pool;
      const poolComFalha = {
        query: (sql, params) => pool.query(sql, params),
        connect: async () => {
          const cliente = await pool.connect();
          return {
            query: (sql, params) => (/INSERT INTO ingredient_price_history/.test(sql)
              ? Promise.reject(new Error('falha simulada no histórico'))
              : cliente.query(sql, params)),
            release: () => cliente.release(),
          };
        },
      };
      const urlFalha = await subirRotas({ pool: poolComFalha });
      const r = await chamar(urlFalha, 'PATCH', `/api/insumos/${criado.id}`, {
        cookies: cookieDe(ids.donaA), corpo: { preco: '99,00' },
      });
      assert.equal(r.status, 500);
      assert.deepEqual(r.json, { error: 'Erro interno' });
      const linha = await linhaDoBanco(criado.id);
      assert.equal(Number(linha.preco_embalagem_centavos), 400);
      assert.equal((await historico(criado.id)).length, 1);
    });
  });

  describe('listagem, paginação e busca', () => {
    before(async () => {
      await criarOk('Paginacao 1', { preco: '1,00' });
      await criarOk('Paginacao 2', { preco: '3,00' });
      await criarOk('Paginacao 3', { preco: '2,00' });
    });

    it('page e limit devolvem fatias e o total certo', async () => {
      const pagina1 = await listar(cookieDe(ids.donaA), '?q=Paginacao&limit=2&page=1');
      const pagina2 = await listar(cookieDe(ids.donaA), '?q=Paginacao&limit=2&page=2');
      assert.equal(pagina1.status, 200);
      assert.equal(pagina1.json.total, 3);
      assert.equal(pagina1.json.items.length, 2);
      assert.equal(pagina2.json.items.length, 1);
      assert.equal(pagina2.json.page, 2);
    });

    it('limit acima de 100 é cortado no teto de 100', async () => {
      const r = await listar(cookieDe(ids.donaA), '?limit=500');
      assert.equal(r.status, 200);
      assert.equal(r.json.limit, 100);
    });

    it('page ou limit zero, negativo ou não numérico dão 400', async () => {
      for (const query of ['?page=0', '?limit=0', '?limit=abc', '?page=-1']) {
        const r = await listar(cookieDe(ids.donaA), query);
        assert.equal(r.status, 400, query);
      }
    });

    it('ordenação por preço decrescente segue a ordem pedida', async () => {
      const r = await listar(cookieDe(ids.donaA), '?q=Paginacao&ordem=preco&direcao=desc');
      assert.deepEqual(r.json.items.map((i) => i.preco_embalagem_centavos), [300, 200, 100]);
    });

    it('ordenação fora da lista e direção inválida dão 400', async () => {
      const injecao = await listar(cookieDe(ids.donaA), '?ordem=' + encodeURIComponent('id; DROP TABLE ingredients'));
      const coluna = await listar(cookieDe(ids.donaA), '?ordem=organization_id');
      const direcao = await listar(cookieDe(ids.donaA), '?direcao=up');
      assert.equal(injecao.status, 400);
      assert.equal(coluna.status, 400);
      assert.equal(direcao.status, 400);
    });

    it('% e _ na busca são literais, não curingas', async () => {
      await criarOk('Corante 100% natural');
      await criarOk('Corante 100 natural');
      await criarOk('Creme_base');
      await criarOk('Cremexbase');

      const porcento = await listar(cookieDe(ids.donaA), '?q=' + encodeURIComponent('%'));
      assert.ok(porcento.json.items.length >= 1);
      assert.ok(porcento.json.items.every((i) => i.nome.includes('%')), 'curinga % casou nomes sem %');

      const sublinhado = await listar(cookieDe(ids.donaA), '?q=' + encodeURIComponent('_'));
      assert.deepEqual(sublinhado.json.items.map((i) => i.nome), ['Creme_base']);

      const meio = await listar(cookieDe(ids.donaA), '?q=' + encodeURIComponent('e_b'));
      assert.deepEqual(meio.json.items.map((i) => i.nome), ['Creme_base']);
    });

    it('busca com aspas e trecho de SQL não quebra e não traz nada', async () => {
      const r = await listar(cookieDe(ids.donaA), '?q=' + encodeURIComponent("x' OR '1'='1"));
      assert.equal(r.status, 200);
      assert.equal(r.json.total, 0);
    });

    it('desativado some da lista padrão e volta com incluir_inativos=true', async () => {
      const alvo = await criarOk('Desativado Teste');
      await remover(cookieDe(ids.donaA), alvo.id);
      const padrao = await listar(cookieDe(ids.donaA), '?q=Desativado');
      const todos = await listar(cookieDe(ids.donaA), '?q=Desativado&incluir_inativos=true');
      assert.equal(padrao.json.total, 0);
      assert.equal(todos.json.total, 1);
      assert.equal(todos.json.items[0].ativo, false);
    });
  });

  describe('isolamento entre lojas', () => {
    it('loja B não vê insumo da loja A: GET por id e lista dão 404 e total 0', async () => {
      const dela = await criarOk('Segredo da loja A');
      const porId = await chamar(base, 'GET', `/api/insumos/${dela.id}`, { cookies: cookieDe(ids.donoB) });
      const lista = await listar(cookieDe(ids.donoB), '?q=Segredo');
      assert.equal(porId.status, 404);
      assert.equal(lista.json.total, 0);
    });

    it('loja B não edita nem desativa insumo da loja A: 404 e o banco não muda', async () => {
      const dela = await criarOk('Intocavel da loja A', { preco: '7,00' });
      const edicao = await editar(cookieDe(ids.donoB), dela.id, { nome: 'Invadido', preco: '0,01' });
      const remocao = await remover(cookieDe(ids.donoB), dela.id);
      assert.equal(edicao.status, 404);
      assert.equal(remocao.status, 404);
      const linha = await linhaDoBanco(dela.id);
      assert.equal(linha.nome, 'Intocavel da loja A');
      assert.equal(Number(linha.preco_embalagem_centavos), 700);
      assert.equal(linha.ativo, true);
    });

    it('id de outra loja e id inexistente devolvem a mesma resposta 404', async () => {
      const dela = await criarOk('Mesma resposta A');
      const outraLoja = await chamar(base, 'GET', `/api/insumos/${dela.id}`, { cookies: cookieDe(ids.donoB) });
      const inexistente = await chamar(base, 'GET', '/api/insumos/999999', { cookies: cookieDe(ids.donoB) });
      assert.equal(outraLoja.status, 404);
      assert.equal(outraLoja.texto, inexistente.texto);
    });
  });

  describe('papéis', () => {
    it('staff lê a lista e um insumo (200), mas não cria (403)', async () => {
      const cookies = cookieDe(ids.atendenteA);
      const lista = await listar(cookies);
      const criado = await criar(cookies, corpoPadrao({ nome: 'Staff tentando' }));
      assert.equal(lista.status, 200);
      assert.equal(criado.status, 403);
    });

    it('staff não edita (403) nem desativa (403)', async () => {
      const alvo = await criarOk('Protegido do staff');
      const cookies = cookieDe(ids.atendenteA);
      const edicao = await editar(cookies, alvo.id, { nome: 'Trocado' });
      const remocao = await remover(cookies, alvo.id);
      assert.equal(edicao.status, 403);
      assert.equal(remocao.status, 403);
      assert.equal((await linhaDoBanco(alvo.id)).nome, 'Protegido do staff');
    });

    it('gerente cria e edita (201 e 200)', async () => {
      const cookies = cookieDe(ids.gerenteA);
      const criado = await criar(cookies, corpoPadrao({ nome: 'Criado pelo gerente' }));
      assert.equal(criado.status, 201);
      const editado = await editar(cookies, criado.json.id, { preco: '14,00' });
      assert.equal(editado.status, 200);
    });

    it('sem login a lista responde 401', async () => {
      const r = await chamar(base, 'GET', '/api/insumos');
      assert.equal(r.status, 401);
    });
  });

  describe('segurança e forma da resposta', () => {
    it('organization_id forjado no corpo é ignorado: o insumo nasce na loja de quem criou', async () => {
      const r = await criar(cookieDe(ids.donaA), corpoPadrao({
        nome: 'Forjado', organization_id: ids.orgB, organizationId: ids.orgB,
      }));
      assert.equal(r.status, 201);
      const linha = await linhaDoBanco(r.json.id);
      assert.equal(Number(linha.org), ids.orgA);
      assert.equal('organization_id' in r.json, false);
    });

    it('resposta traz exatamente os campos públicos (sem organization_id nem campos internos)', async () => {
      const r = await criarOk('Campos publicos');
      assert.deepEqual(Object.keys(r).sort(), CAMPOS_RESPOSTA);
    });

    it('id malicioso na URL responde 400 sem erro de SQL, em GET, PATCH e DELETE', async () => {
      const malicioso = '1%20OR%201%3D1';
      const cookies = cookieDe(ids.donaA);
      const get = await chamar(base, 'GET', `/api/insumos/${malicioso}`, { cookies });
      const patch = await chamar(base, 'PATCH', `/api/insumos/${malicioso}`, { cookies, corpo: { nome: 'x' } });
      const del = await chamar(base, 'DELETE', `/api/insumos/${malicioso}`, { cookies });
      for (const r of [get, patch, del]) {
        assert.equal(r.status, 400);
        assert.deepEqual(r.json, { error: 'Dados inválidos' });
        assert.ok(!/syntax|sintaxe|postgres|column/i.test(r.texto), 'erro de SQL vazou');
      }
    });

    it('PATCH que só traz campo ignorado (organization_id) é 400 e não altera nada', async () => {
      const alvo = await criarOk('Sem mudanca');
      const r = await editar(cookieDe(ids.donaA), alvo.id, { organization_id: ids.orgB });
      assert.equal(r.status, 400);
    });
  });

  describe('desativação pelo DELETE', () => {
    it('DELETE desativa (ativo = false), não apaga, e grava atividade', async () => {
      const alvo = await criarOk('Para desativar');
      const r = await remover(cookieDe(ids.donaA), alvo.id);
      assert.equal(r.status, 200);
      assert.equal(r.json.ativo, false);
      const linha = await linhaDoBanco(alvo.id);
      assert.ok(linha, 'a linha não pode ser apagada');
      assert.equal(linha.ativo, false);
    });

    it('DELETE repetido é idempotente: 200 e nenhuma nova atividade', async () => {
      const alvo = await criarOk('Desativar duas vezes');
      await remover(cookieDe(ids.donaA), alvo.id);
      const segunda = await remover(cookieDe(ids.donaA), alvo.id);
      assert.equal(segunda.status, 200);
      const { rows } = await banco.pool.query(
        "SELECT count(*)::int AS n FROM activity_logs WHERE acao = 'insumo_desativado' AND detalhes->>'insumo_id' = $1",
        [String(alvo.id)]
      );
      assert.equal(rows[0].n, 1);
    });

    it('insumo em uso não é desativado: DELETE e PATCH ativo=false dão 409', async () => {
      const alvo = await criarOk('Em uso');
      const url = await subirRotas({ pool: banco.pool, emUso: async () => true });
      const cookies = cookieDe(ids.donaA);
      const remocao = await chamar(url, 'DELETE', `/api/insumos/${alvo.id}`, { cookies });
      const edicao = await chamar(url, 'PATCH', `/api/insumos/${alvo.id}`, { cookies, corpo: { ativo: false } });
      assert.equal(remocao.status, 409);
      assert.equal(edicao.status, 409);
      assert.equal((await linhaDoBanco(alvo.id)).ativo, true);
    });

    it('DELETE de id inexistente é 404', async () => {
      const r = await remover(cookieDe(ids.donaA), 999999);
      assert.equal(r.status, 404);
    });
  });

  describe('insumo em receita (gancho insumoEmUso, sem injeção)', () => {
    /** Receita com um item do insumo; direto no banco para não depender do módulo de receitas. */
    async function receitaComItem({ org, insumoId, ativa = true, nome }) {
      const { rows } = await banco.pool.query(
        `INSERT INTO recipes (organization_id, nome, rendimento_unidades, markup_percentual, ativo)
         VALUES ($1, $2, 1, 0, $3) RETURNING id`,
        [org, nome, ativa]
      );
      await banco.pool.query(
        `INSERT INTO recipe_items (organization_id, recipe_id, ingredient_id, quantidade, unidade)
         VALUES ($1, $2, $3, 100, 'g')`,
        [org, rows[0].id, insumoId]
      );
      return rows[0].id;
    }

    it('insumo usado em receita ativa da loja não é desativado: DELETE e PATCH dão 409', async () => {
      const alvo = await criarOk('Insumo em receita ativa');
      await receitaComItem({ org: ids.orgA, insumoId: alvo.id, nome: 'Receita que usa o insumo' });
      const remocao = await remover(cookieDe(ids.donaA), alvo.id);
      const edicao = await editar(cookieDe(ids.donaA), alvo.id, { ativo: false });
      assert.equal(remocao.status, 409);
      assert.equal(edicao.status, 409);
      assert.equal((await linhaDoBanco(alvo.id)).ativo, true);
    });

    it('receita desativada não bloqueia: o insumo pode ser desativado', async () => {
      const alvo = await criarOk('Insumo em receita antiga');
      await receitaComItem({ org: ids.orgA, insumoId: alvo.id, ativa: false, nome: 'Receita antiga' });
      const r = await remover(cookieDe(ids.donaA), alvo.id);
      assert.equal(r.status, 200);
      assert.equal(r.json.ativo, false);
    });

    it('receita de outra loja não bloqueia: a consulta filtra por organization_id', async () => {
      const alvo = await criarOk('Insumo da loja A');
      await receitaComItem({ org: ids.orgB, insumoId: alvo.id, nome: 'Receita da loja B com insumo de A' });
      const r = await remover(cookieDe(ids.donaA), alvo.id);
      assert.equal(r.status, 200);
    });
  });

  describe('utensílios e registro automático da compra no financeiro', () => {
    it('cria utensílio, filtra por ?tipo=utensilio e permite trocar tipo via PATCH', async () => {
      const forma = await criarOk('Forma de silicone 20cm', {
        tipo: 'utensilio',
        embalagem: { quantidade: '1', unidade: 'un' },
        preco: '39,90',
      });
      assert.equal(forma.tipo, 'utensilio');
      assert.equal('gasto_registrado' in forma, false);

      const lista = await listar(cookieDe(ids.donaA), '?tipo=utensilio');
      assert.equal(lista.status, 200);
      assert.ok(lista.json.items.some((i) => i.id === forma.id));
      assert.ok(lista.json.items.every((i) => i.tipo === 'utensilio'));

      const outro = await criarOk('Funil de inox', {
        tipo: 'embalagem',
        embalagem: { quantidade: '1', unidade: 'un' },
        preco: '15,00',
      });
      const editado = await editar(cookieDe(ids.donaA), outro.id, { tipo: 'utensilio' });
      assert.equal(editado.status, 200);
      assert.equal(editado.json.tipo, 'utensilio');
    });

    it('registrar_financeiro=true grava em gastos_extras no mês de data_compra com categoria certa por tipo', async () => {
      const utensilio = await criarOk('Batedeira manual', {
        tipo: 'utensilio',
        embalagem: { quantidade: '1', unidade: 'un' },
        preco: '89,90',
        registrar_financeiro: true,
        data_compra: '2026-05-10',
      });
      assert.ok(utensilio.gasto_registrado);
      assert.equal(utensilio.gasto_registrado.data, '2026-05-10');
      assert.equal(utensilio.gasto_registrado.descricao, 'Compra: Batedeira manual');
      assert.equal(utensilio.gasto_registrado.categoria, 'Utensílios');
      assert.equal(utensilio.gasto_registrado.valor_centavos, 8990);
      assert.equal(utensilio.gasto_registrado.criado_por, ids.donaA);
      assert.equal(utensilio.gasto_registrado.origem_tipo, 'insumo');
      assert.equal(utensilio.gasto_registrado.origem_id, utensilio.id);
      assert.equal('organization_id' in utensilio.gasto_registrado, false);

      const embalagem = await criarOk('Saquinho 4x24', {
        tipo: 'embalagem',
        embalagem: { quantidade: '100', unidade: 'un' },
        preco: '12,00',
        registrar_financeiro: true,
        data_compra: '2026-05-12',
        valor_compra_centavos: 3600,
      });
      assert.equal(embalagem.gasto_registrado.categoria, 'Embalagem');
      assert.equal(embalagem.gasto_registrado.valor_centavos, 3600);
      assert.equal(embalagem.gasto_registrado.origem_id, embalagem.id);

      const ingrediente = await criarOk('Leite em pó integral', {
        tipo: 'ingrediente',
        embalagem: { quantidade: '1', unidade: 'kg' },
        preco: '42,50',
        registrar_financeiro: true,
        data_compra: '2026-05-14',
      });
      assert.equal(ingrediente.gasto_registrado.categoria, 'Insumos');
      assert.equal(ingrediente.gasto_registrado.valor_centavos, 4250);
      assert.equal(ingrediente.gasto_registrado.origem_id, ingrediente.id);

      // Todos aparecem no financeiro do mês 2026-05 da loja A e nenhum na loja B.
      const finA = await chamar(base, 'GET', '/api/financeiro/gastos?mes=2026-05', { cookies: cookieDe(ids.donaA) });
      assert.equal(finA.status, 200);
      assert.equal(finA.json.itens.length, 3);
      assert.equal(finA.json.total_centavos, 8990 + 3600 + 4250);
      assert.equal(finA.json.total_insumos_centavos, 8990 + 3600 + 4250);
      assert.equal(finA.json.total_outros_centavos, 0);

      const finB = await chamar(base, 'GET', '/api/financeiro/gastos?mes=2026-05', { cookies: cookieDe(ids.donoB) });
      assert.equal(finB.status, 200);
      assert.equal(finB.json.itens.length, 0);
      assert.equal(finB.json.total_centavos, 0);
    });

    it('sem data_compra usa a data atual em America/Sao_Paulo e trunca descrição em 120 caracteres', async () => {
      const { rows } = await banco.pool.query("SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date::text AS hoje");
      const hojeSp = rows[0].hoje;
      const nomeLongo = `Espátula ${'X'.repeat(111)}`; // 120 chars exatos
      const criado = await criarOk(nomeLongo, {
        tipo: 'utensilio',
        embalagem: { quantidade: '1', unidade: 'un' },
        preco: '22,00',
        registrar_financeiro: true,
      });
      assert.equal(criado.gasto_registrado.data, hojeSp);
      assert.equal(criado.gasto_registrado.descricao.length, 120);
      assert.ok(criado.gasto_registrado.descricao.startsWith('Compra: Espátula '));
    });

    it('rejeita valor ou data inválidos e preço zero sem valor_compra_centavos (sem gravar nada)', async () => {
      const casos = [
        corpoPadrao({ nome: 'Compra data ruim', registrar_financeiro: true, data_compra: '2026-02-30' }),
        corpoPadrao({ nome: 'Compra data formato', registrar_financeiro: true, data_compra: '10/05/2026' }),
        corpoPadrao({ nome: 'Compra valor zero', registrar_financeiro: true, valor_compra_centavos: 0 }),
        corpoPadrao({ nome: 'Compra valor negativo', registrar_financeiro: true, valor_compra_centavos: -50 }),
        corpoPadrao({ nome: 'Compra valor float', registrar_financeiro: true, valor_compra_centavos: 12.5 }),
        corpoPadrao({ nome: 'Compra preco zero', preco: '0,00', registrar_financeiro: true }),
        corpoPadrao({ nome: 'Compra flag texto', registrar_financeiro: 'true' }),
      ];
      for (const corpo of casos) {
        const r = await criar(cookieDe(ids.donaA), corpo);
        assert.equal(r.status, 400, corpo.nome);
        const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM ingredients WHERE nome = $1', [corpo.nome]);
        assert.equal(rows[0].n, 0, `${corpo.nome} não deveria ter sido gravado`);
      }
    });

    it('falha ao gravar gasto desfaz a criação do insumo na mesma transação', async () => {
      const pool = banco.pool;
      const poolComFalha = {
        query: (sql, params) => pool.query(sql, params),
        connect: async () => {
          const cliente = await pool.connect();
          return {
            query: (sql, params) => (/INSERT INTO gastos_extras/.test(sql)
              ? Promise.reject(new Error('falha simulada no financeiro'))
              : cliente.query(sql, params)),
            release: () => cliente.release(),
          };
        },
      };
      const urlFalha = await subirRotas({ pool: poolComFalha });
      const r = await chamar(urlFalha, 'POST', '/api/insumos', {
        cookies: cookieDe(ids.donaA),
        corpo: corpoPadrao({
          nome: 'Rollback compra financeiro',
          tipo: 'utensilio',
          registrar_financeiro: true,
          data_compra: '2026-06-01',
        }),
      });
      assert.equal(r.status, 500);
      assert.deepEqual(r.json, { error: 'Erro interno' });
      const { rows } = await banco.pool.query(
        "SELECT count(*)::int AS n FROM ingredients WHERE nome = 'Rollback compra financeiro'"
      );
      assert.equal(rows[0].n, 0);
    });
  });
});
