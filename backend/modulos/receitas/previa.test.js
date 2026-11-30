'use strict';
/**
 * Prévia da ficha (POST /api/receitas/calcular), por HTTP, contra o Postgres descartável (npm test).
 * Cobre: a ficha da prévia é idêntica à de uma receita gravada com o mesmo corpo; nada é gravado
 * (recipes, recipe_items, recipe_options, activity_logs); validação igual à do POST; insumos da
 * loja; papéis; limite próprio por usuário (429); isolamento entre lojas; corpo grande.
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

const MSG_DADOS = 'Dados inválidos';
const MSG_INSUMO_INVALIDO = 'Insumo inválido na receita.';
const MSG_INSUMO_INATIVO = 'Insumo desativado não pode entrar numa receita nova.';
const MSG_UNIDADE = 'Unidade incompatível com o insumo: massa (g, kg), volume (ml, L) e contagem (un) não se misturam.';

const ids = {};
let banco;
let base;
let fechar;
let baseLimite;
let contador = 0;
const servidoresExtras = [];

function cookieDe(id) {
  return { ladoces_access: emitirAccess({ id }) };
}

/** Nome único por teste, para não colidir com outra receita da mesma loja. */
function nomeUnico(prefixo) {
  contador += 1;
  return `${prefixo} ${contador}`;
}

/** Corpo da Trufa de Maracujá (exemplo do doc de regras). */
function corpoTrufa(extra = {}) {
  return {
    nome: nomeUnico('Trufa de Maracujá'),
    rendimento_unidades: '25',
    horas: 1,
    minutos: 30,
    valor_hora: '15,00',
    indiretos_percentual: '10',
    markup_percentual: '100',
    itens: [
      { ingrediente_id: ids.chocolate, quantidade: '400', unidade: 'g' },
      { ingrediente_id: ids.creme, quantidade: '150', unidade: 'g' },
    ],
    ...extra,
  };
}

/** Corpo com quase todos os campos: kg, perda, peso, embalagem, tempo, indiretos, markup e opção. */
function corpoCompleto(extra = {}) {
  return {
    nome: nomeUnico('Bolo completo'),
    rendimento_unidades: '12',
    peso_por_unidade_g: '85,5',
    horas: 2,
    minutos: 15,
    valor_hora: '18,50',
    indiretos_percentual: '12,5',
    markup_percentual: '80',
    embalagem_por_unidade: '0,30',
    itens: [
      { ingrediente_id: ids.chocolate, quantidade: '0,35', unidade: 'kg', perda_percentual: '3,5' },
      { ingrediente_id: ids.creme, quantidade: '200', unidade: 'g', perda_percentual: '12,5' },
    ],
    opcoes: [{ grupo: 'tamanho', nome: 'Mini', custo_adicional: '1,00', preco_adicional: '2,00' }],
    ...extra,
  };
}

function corpoSimples(nome, ingredienteId, extra = {}) {
  return {
    nome,
    rendimento_unidades: '1',
    markup_percentual: '50',
    itens: [{ ingrediente_id: ingredienteId, quantidade: '100', unidade: 'g' }],
    ...extra,
  };
}

function previa(cookies, corpo, url = base) {
  return chamar(url, 'POST', '/api/receitas/calcular', { cookies, corpo });
}

function criarReceita(cookies, corpo) {
  return chamar(base, 'POST', '/api/receitas', { cookies, corpo });
}

function detalhe(cookies, id) {
  return chamar(base, 'GET', `/api/receitas/${id}`, { cookies });
}

async function receitaOk(corpo, cookies = cookieDe(ids.donaA)) {
  const r = await criarReceita(cookies, corpo);
  assert.equal(r.status, 201, r.texto);
  return r.json;
}

async function previaOk(corpo, cookies = cookieDe(ids.donaA)) {
  const r = await previa(cookies, corpo);
  assert.equal(r.status, 200, r.texto);
  return r.json;
}

async function insumoOk(cookies, nome, embalagem, preco) {
  const r = await chamar(base, 'POST', '/api/insumos', {
    cookies,
    corpo: { nome, embalagem, preco },
  });
  assert.equal(r.status, 201, r.texto);
  return r.json.id;
}

/** Contagem total das tabelas que a prévia NÃO pode mexer (o banco inteiro, não só uma loja). */
async function contarGravacoes() {
  const { rows } = await banco.pool.query(`
    SELECT (SELECT count(*)::int FROM recipes) AS receitas,
           (SELECT count(*)::int FROM recipe_items) AS itens,
           (SELECT count(*)::int FROM recipe_options) AS opcoes,
           (SELECT count(*)::int FROM activity_logs) AS atividades`);
  return rows[0];
}

describe('prévia da ficha: POST /api/receitas/calcular', () => {
  before(async () => {
    banco = await criarBanco('previa_receitas');
    const { pool } = banco;

    ids.orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'previa-doces-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'previa-doces-b' });
    // Loja A no plano Essencial (receitas ilimitadas): a prévia não deve depender disso.
    await pool.query(
      "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, (SELECT id FROM plans WHERE codigo = 'essencial'), 'ativa')",
      [ids.orgA]
    );
    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@previa-a.test', papel: 'owner', nome: 'Dona A' });
    ids.gerenteA = await criarUsuario(pool, { org: ids.orgA, email: 'gerente@previa-a.test', papel: 'manager', nome: 'Gerente A' });
    ids.atendenteA = await criarUsuario(pool, { org: ids.orgA, email: 'atendente@previa-a.test', papel: 'staff', nome: 'Atendente A' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@previa-b.test', papel: 'owner', nome: 'Dono B' });

    const app = criarApp({ pool, limites: { ...LIMITE_ALTO, calculoMax: 1000 } });
    ({ base, fechar } = await subir(app));

    ids.chocolate = await insumoOk(cookieDe(ids.donaA), 'Chocolate meio amargo', { quantidade: '1', unidade: 'kg' }, '50,00');
    ids.creme = await insumoOk(cookieDe(ids.donaA), 'Creme de leite', { quantidade: '300', unidade: 'g' }, '9,00');
    ids.chocolateB = await insumoOk(cookieDe(ids.donoB), 'Chocolate da loja B', { quantidade: '1', unidade: 'kg' }, '40,00');
  });

  after(async () => {
    for (const servidor of servidoresExtras) await servidor.fechar();
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  describe('ficha e cálculo', () => {
    it('Trufa de Maracujá: custo 5170, unitário 207 em centavos, preço 414, margem 50,05; margem_abaixo_do_minimo null', async () => {
      const r = await previaOk(corpoTrufa());
      assert.deepEqual(Object.keys(r).sort(), ['alergenos', 'ficha', 'margem_abaixo_do_minimo']);
      assert.equal(r.margem_abaixo_do_minimo, null);
      assert.deepEqual(r.ficha.insumos, [
        { nome: 'Chocolate meio amargo', custo_centavos: 2000 },
        { nome: 'Creme de leite', custo_centavos: 450 },
      ]);
      assert.equal(r.ficha.total_insumos_centavos, 2450);
      assert.equal(r.ficha.mao_de_obra_centavos, 2250);
      assert.equal(r.ficha.indiretos_centavos, 470);
      assert.equal(r.ficha.custo_total_centavos, 5170);
      assert.equal(r.ficha.custo_unitario_centavos, 207);
      assert.equal(r.ficha.preco_sugerido_centavos, 414);
      assert.equal(r.ficha.margem_real_percentual, 50.05);
    });

    it('a ficha da prévia é IDÊNTICA à de receita gravada com o mesmo corpo (campo a campo)', async () => {
      const corpo = corpoTrufa();
      const antes = await previaOk(corpo);
      const gravada = await receitaOk(corpo);
      const lida = await detalhe(cookieDe(ids.donaA), gravada.id);
      assert.equal(lida.status, 200);
      assert.deepEqual(antes.ficha, lida.json.ficha);
    });

    it('corpo completo (kg com perda, peso, embalagem, tempo, indiretos, markup, opção): prévia = gravada', async () => {
      const corpo = corpoCompleto();
      const antes = await previaOk(corpo);
      const gravada = await receitaOk(corpo);
      const lida = await detalhe(cookieDe(ids.donaA), gravada.id);
      assert.deepEqual(antes.ficha, lida.json.ficha);
      assert.equal(antes.ficha.custo_unitario_centavos, lida.json.custo_unitario_ultimo_centavos);
    });

    it('quantidade em kg com vírgula ou com ponto dá a mesma ficha', async () => {
      const comVirgula = await previaOk(corpoTrufa({
        itens: [
          { ingrediente_id: ids.chocolate, quantidade: '0,4', unidade: 'kg' },
          { ingrediente_id: ids.creme, quantidade: '150', unidade: 'g' },
        ],
      }));
      const comPonto = await previaOk(corpoTrufa({
        itens: [
          { ingrediente_id: ids.chocolate, quantidade: '0.4', unidade: 'kg' },
          { ingrediente_id: ids.creme, quantidade: 150, unidade: 'g' },
        ],
      }));
      assert.equal(comVirgula.ficha.total_insumos_centavos, 2450);
      assert.deepEqual(comVirgula.ficha, comPonto.ficha);
    });

    it('preço zero (água gratuita, markup 100%) devolve margem null sem erro', async () => {
      const agua = await insumoOk(cookieDe(ids.donaA), 'Água filtrada (prévia)', { quantidade: '1', unidade: 'L' }, '0,00');
      const r = await previaOk({
        nome: nomeUnico('Calda de água'),
        rendimento_unidades: '2',
        markup_percentual: '100',
        itens: [{ ingrediente_id: agua, quantidade: '200', unidade: 'ml' }],
      });
      assert.equal(r.ficha.preco_sugerido_centavos, 0);
      assert.equal(r.ficha.margem_real_percentual, null);
      assert.equal(r.margem_abaixo_do_minimo, null);
    });

    it('a prévia tem a mesma forma do GET: campos da ficha iguais aos de uma receita gravada', async () => {
      const gravada = await receitaOk(corpoTrufa());
      const lida = await detalhe(cookieDe(ids.donaA), gravada.id);
      const r = await previaOk(corpoTrufa());
      assert.deepEqual(Object.keys(r.ficha).sort(), Object.keys(lida.json.ficha).sort());
    });
  });

  describe('não grava nada', () => {
    it('recipes, recipe_items, recipe_options e activity_logs ficam com a mesma contagem', async () => {
      const antes = await contarGravacoes();
      const r = await previa(cookieDe(ids.donaA), corpoCompleto());
      assert.equal(r.status, 200, r.texto);
      const depois = await contarGravacoes();
      assert.deepEqual(depois, antes);
    });

    it('repetir a prévia três vezes dá a mesma ficha e não grava nada', async () => {
      const corpo = corpoTrufa();
      const antes = await contarGravacoes();
      const primeira = await previaOk(corpo);
      const segunda = await previaOk(corpo);
      const terceira = await previaOk(corpo);
      assert.deepEqual(segunda, primeira);
      assert.deepEqual(terceira, primeira);
      assert.deepEqual(await contarGravacoes(), antes);
    });

    it('não conta no limite do plano: loja grátis com 6 receitas ativas tem prévia 200 e criação 402', async () => {
      const org = await criarOrganizacao(banco.pool, { nome: 'Loja limite', slug: 'previa-limite' });
      const dono = await criarUsuario(banco.pool, { org, email: 'dono@previa-limite.test', papel: 'owner', nome: 'Dono limite' });
      const cookies = cookieDe(dono);
      const insumo = await insumoOk(cookies, 'Chocolate da loja limite', { quantidade: '1', unidade: 'kg' }, '30,00');
      for (let i = 1; i <= 6; i += 1) {
        const r = await criarReceita(cookies, corpoSimples(`Limite prévia ${i}`, insumo));
        assert.equal(r.status, 201, r.texto);
      }
      const r = await previa(cookies, corpoSimples('Limite prévia 7', insumo));
      assert.equal(r.status, 200, r.texto);
      const criada = await criarReceita(cookies, corpoSimples('Limite prévia 7', insumo));
      assert.equal(criada.status, 402);
    });
  });

  describe('validação (mesma do POST)', () => {
    it('insumo de outra loja e insumo inexistente dão a mesma resposta 400', async () => {
      const cookies = cookieDe(ids.donaA);
      const deOutraLoja = await previa(cookies, corpoTrufa({
        itens: [{ ingrediente_id: ids.chocolateB, quantidade: '100', unidade: 'g' }],
      }));
      const inexistente = await previa(cookies, corpoTrufa({
        itens: [{ ingrediente_id: 999999, quantidade: '100', unidade: 'g' }],
      }));
      assert.equal(deOutraLoja.status, 400);
      assert.equal(deOutraLoja.json.error, MSG_INSUMO_INVALIDO);
      assert.equal(deOutraLoja.texto, inexistente.texto);
    });

    it('insumo inativo da loja é 400 (é receita nova)', async () => {
      const cookies = cookieDe(ids.donaA);
      const inativo = await insumoOk(cookies, 'Essência descontinuada (prévia)', { quantidade: '50', unidade: 'ml' }, '3,00');
      assert.equal((await chamar(base, 'DELETE', `/api/insumos/${inativo}`, { cookies })).status, 200);
      const r = await previa(cookies, corpoSimples(nomeUnico('Com essência'), inativo));
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_INSUMO_INATIVO);
    });

    it('unidade incompatível (g num insumo em un) é 400', async () => {
      const ovo = await insumoOk(cookieDe(ids.donaA), 'Ovo caipira (prévia)', { quantidade: '12', unidade: 'un' }, '15,00');
      const r = await previa(cookieDe(ids.donaA), corpoSimples(nomeUnico('Pão incompatível'), ovo));
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_UNIDADE);
    });

    it('dinheiro como número JSON é 400 (valor da hora, embalagem e preço da opção)', async () => {
      const cookies = cookieDe(ids.donaA);
      const hora = await previa(cookies, corpoTrufa({ valor_hora: 15 }));
      const embalagem = await previa(cookies, corpoTrufa({ embalagem_por_unidade: 0.3 }));
      const opcao = await previa(cookies, corpoCompleto({
        opcoes: [{ grupo: 'tamanho', nome: 'Grande', custo_adicional: '1,00', preco_adicional: 2 }],
      }));
      assert.equal(hora.status, 400);
      assert.equal(embalagem.status, 400);
      assert.equal(opcao.status, 400);
    });

    it('os mesmos corpos inválidos que o POST recusa também são recusados pela prévia, com o mesmo status', async () => {
      const cookies = cookieDe(ids.donaA);
      const casos = [
        corpoTrufa({ minutos: 60 }),
        corpoTrufa({ horas: -1 }),
        corpoTrufa({ rendimento_unidades: '0' }),
        corpoTrufa({ nome: undefined }),
        corpoTrufa({ itens: [{ ingrediente_id: ids.chocolate, quantidade: '1', unidade: 'mg' }] }),
        corpoTrufa({ itens: [{ ingrediente_id: ids.chocolate, quantidade: '1', unidade: 'g', perda_percentual: '100' }] }),
      ];
      for (const corpo of casos) {
        const p = await previa(cookies, corpo);
        const c = await criarReceita(cookies, corpo);
        assert.equal(p.status, 400, JSON.stringify(corpo));
        assert.equal(p.status, c.status, JSON.stringify(corpo));
      }
    });

    it('corpo vazio ou sem objeto é 400 "Dados inválidos"', async () => {
      const r = await previa(cookieDe(ids.donaA), undefined);
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_DADOS);
    });
  });

  describe('papéis e login', () => {
    it('gerente (manager) também usa a prévia (200)', async () => {
      const r = await previa(cookieDe(ids.gerenteA), corpoTrufa());
      assert.equal(r.status, 200, r.texto);
    });

    it('staff recebe 403 e nada é gravado', async () => {
      const antes = await contarGravacoes();
      const r = await previa(cookieDe(ids.atendenteA), corpoTrufa());
      assert.equal(r.status, 403);
      assert.deepEqual(await contarGravacoes(), antes);
    });

    it('sem login responde 401, antes de validar o corpo', async () => {
      const r = await previa(undefined, corpoTrufa());
      assert.equal(r.status, 401);
    });
  });

  describe('limite de taxa próprio', () => {
    it('passa de calculoMax por minuto responde 429; outro usuário da mesma loja segue com a sua cota', async () => {
      const app = criarApp({ pool: banco.pool, limites: { ...LIMITE_ALTO, calculoMax: 3 } });
      const servidor = await subir(app);
      servidoresExtras.push(servidor);
      baseLimite = servidor.base;

      const donaCookies = cookieDe(ids.donaA);
      for (let i = 0; i < 3; i += 1) {
        const r = await previa(donaCookies, corpoTrufa(), baseLimite);
        assert.equal(r.status, 200, r.texto);
      }
      const estourou = await previa(donaCookies, corpoTrufa(), baseLimite);
      assert.equal(estourou.status, 429);
      assert.equal(estourou.json.error, 'Muitas consultas seguidas. Aguarde um instante e tente de novo.');

      const gerente = await previa(cookieDe(ids.gerenteA), corpoTrufa(), baseLimite);
      assert.equal(gerente.status, 200, gerente.texto);
    });
  });

  describe('isolamento entre lojas', () => {
    it('loja B calcula com o próprio insumo; a prévia da loja A não aceita insumo da B', async () => {
      const daB = await previa(cookieDe(ids.donoB), corpoSimples(nomeUnico('Barra B'), ids.chocolateB, {
        markup_percentual: '0',
        itens: [{ ingrediente_id: ids.chocolateB, quantidade: '1', unidade: 'kg' }],
      }));
      assert.equal(daB.status, 200, daB.texto);
      assert.equal(daB.json.ficha.insumos[0].nome, 'Chocolate da loja B');
      assert.equal(daB.json.ficha.custo_total_centavos, 4000);
      assert.equal(daB.json.ficha.preco_sugerido_centavos, 4000);

      const daA = await previa(cookieDe(ids.donaA), corpoSimples(nomeUnico('Barra A'), ids.chocolateB));
      assert.equal(daA.status, 400);
      assert.equal(daA.json.error, MSG_INSUMO_INVALIDO);
    });
  });

  describe('entrada grande e rotas vizinhas', () => {
    it('corpo de 200 KB é recusado pelo parser (413), sem chegar ao cálculo', async () => {
      const antes = await contarGravacoes();
      const r = await previa(cookieDe(ids.donaA), { nome: 'x'.repeat(200_000) });
      assert.equal(r.status, 413);
      assert.equal(r.json.error, 'Requisição inválida');
      assert.deepEqual(await contarGravacoes(), antes);
    });

    it('GET /api/receitas/calcular continua 400 (id inválido), não vira a prévia', async () => {
      const r = await chamar(base, 'GET', '/api/receitas/calcular', { cookies: cookieDe(ids.donaA) });
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_DADOS);
    });

    it('POST /api/receitas continua criando (201) ao lado da prévia', async () => {
      const r = await criarReceita(cookieDe(ids.donaA), corpoTrufa());
      assert.equal(r.status, 201, r.texto);
    });
  });
});
