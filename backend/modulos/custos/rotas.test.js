'use strict';
/**
 * Testes HTTP de custos e taxas (/api/custos/config) e da ficha do produto por canal
 * (/api/produtos) contra o Postgres descartável (npm test).
 *
 * Cenário "Dindin de Ninho" (rende 20), números conferidos à mão:
 *   ingredientes 1200 centavos (leite condensado 600 + Ninho 600), embalagem (saquinho 10 + palito 5) x 20 = 300,
 *   mão de obra 30 min a R$ 20/h = 1000, indireto 10% sobre (1200 + 300 + 1000) = 250  =>  total 2750, CU 137,5.
 *   WhatsApp: margem 30%, pagamento 2% => sugerido 203. 99: iguala o lucro do preço praticado (R$ 6,00): (450,5 + 137,5) / 0,77 = 763,6 => 764.
 *   Produto a R$ 6,00 no WhatsApp: lucro 600 x 0,98 - 137,5 = 450,5 => 451 (75,08%).
 *   Produto a R$ 8,00 na 99:      lucro 800 x 0,77 - 137,5 = 478,5 => 479 (59,81%).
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

const cookieDe = (id) => ({ ladoces_access: emitirAccess({ id }) });

const CONFIG = {
  valor_hora_centavos: 2000,
  gas_luz_agua_bp: 1000,
  taxa_pagamento_bp: 200,
  margem_desejada_bp: 3000,
  comissao_99_bp: 2300,
};

async function criarInsumo(cookies, corpo) {
  const r = await chamar(base, 'POST', '/api/insumos', { cookies, corpo });
  assert.equal(r.status, 201, r.texto);
  return r.json;
}

describe('custos e taxas + ficha do produto por canal', () => {
  before(async () => {
    banco = await criarBanco('custos');
    const { pool } = banco;
    ids.orgA = await criarOrganizacao(pool, { nome: 'Doces A', slug: 'custos-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'custos-b' });
    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@custos-a.test', papel: 'owner', nome: 'Dona A' });
    ids.staffA = await criarUsuario(pool, { org: ids.orgA, email: 'staff@custos-a.test', papel: 'staff', nome: 'Staff A' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@custos-b.test', papel: 'owner', nome: 'Dono B' });
    ({ base, fechar } = await subir(criarApp({ pool, limites: LIMITE_ALTO })));
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  describe('GET e PUT /api/custos/config', () => {
    it('sem configuração devolve os padrões com configurado=false', async () => {
      const r = await chamar(base, 'GET', '/api/custos/config', { cookies: cookieDe(ids.donaA) });
      assert.equal(r.status, 200);
      assert.equal(r.json.configurado, false);
      assert.equal(r.json.margem_desejada_bp, 3000);
      assert.equal(r.json.valor_hora_centavos, 0);
      assert.equal(r.json.unidades_por_pedido, 1);
    });

    it('exige login', async () => {
      const r = await chamar(base, 'GET', '/api/custos/config');
      assert.equal(r.status, 401);
    });

    it('staff lê mas não grava (403)', async () => {
      const ler = await chamar(base, 'GET', '/api/custos/config', { cookies: cookieDe(ids.staffA) });
      assert.equal(ler.status, 200);
      const gravar = await chamar(base, 'PUT', '/api/custos/config', { cookies: cookieDe(ids.staffA), corpo: CONFIG });
      assert.equal(gravar.status, 403);
    });

    it('recusa fração, texto, negativo e fora da faixa (400), sem gravar nada', async () => {
      for (const ruim of [{ valor_hora_centavos: 20.5 }, { valor_hora_centavos: '2000' }, { gas_luz_agua_bp: -1 },
        { taxa_pagamento_bp: 10001 }, { unidades_por_pedido: 0 }, { margem_desejada_bp: 9901 }, {}, null]) {
        const r = await chamar(base, 'PUT', '/api/custos/config', { cookies: cookieDe(ids.donaA), corpo: ruim });
        assert.equal(r.status, 400, JSON.stringify(ruim));
      }
      const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM cost_settings WHERE organization_id = $1', [ids.orgA]);
      assert.equal(rows[0].n, 0);
    });

    it('recusa taxas que somam 100% ou mais (pagamento + margem; comissão + online + cupom)', async () => {
      const a = await chamar(base, 'PUT', '/api/custos/config', {
        cookies: cookieDe(ids.donaA), corpo: { taxa_pagamento_bp: 7000, margem_desejada_bp: 3000 },
      });
      assert.equal(a.status, 400);
      const b = await chamar(base, 'PUT', '/api/custos/config', {
        cookies: cookieDe(ids.donaA), corpo: { comissao_99_bp: 5000, taxa_pagamento_99_bp: 3000, cupom_99_bp: 2000 },
      });
      assert.equal(b.status, 400);
    });

    it('grava, devolve configurado=true e mantém os campos não enviados no PUT seguinte', async () => {
      const grava = await chamar(base, 'PUT', '/api/custos/config', { cookies: cookieDe(ids.donaA), corpo: CONFIG });
      assert.equal(grava.status, 200, grava.texto);
      assert.equal(grava.json.configurado, true);
      assert.equal(grava.json.comissao_99_bp, 2300);
      const parcial = await chamar(base, 'PUT', '/api/custos/config', {
        cookies: cookieDe(ids.donaA), corpo: { taxa_fixa_99_centavos: 0, mensalidade_99_centavos: 4990, cupom_99_bp: 0 },
      });
      assert.equal(parcial.status, 200);
      assert.equal(parcial.json.mensalidade_99_centavos, 4990);
      assert.equal(parcial.json.valor_hora_centavos, 2000);
      assert.equal(parcial.json.comissao_99_bp, 2300);
    });

    it('cada loja vê só a sua configuração', async () => {
      const r = await chamar(base, 'GET', '/api/custos/config', { cookies: cookieDe(ids.donoB) });
      assert.equal(r.json.configurado, false);
    });
  });

  describe('despensa: tipo, saldo e estoque baixo', () => {
    it('cria embalagem com tipo, lista por tipo e marca estoque baixo (atual <= mínimo)', async () => {
      const c = cookieDe(ids.donaA);
      const farinha = await criarInsumo(c, {
        nome: 'Farinha de teste', embalagem: { quantidade: '1', unidade: 'kg' }, preco: '5,00',
        estoque_minimo: { quantidade: '500', unidade: 'g' },
      });
      assert.equal(farinha.tipo, 'ingrediente');
      const caixa = await criarInsumo(c, {
        nome: 'Caixa de teste', tipo: 'embalagem', embalagem: { quantidade: '50', unidade: 'un' }, preco: '25,00',
      });
      assert.equal(caixa.tipo, 'embalagem');

      // Saldo 500 g = mínimo 500 g: já é "Estoque Baixo" (atual <= mínimo).
      const mov = await chamar(base, 'POST', '/api/estoque/movimentos', {
        cookies: c, corpo: { item_id: farinha.id, tipo: 'entrada', quantidade: '500', unidade: 'g' },
      });
      assert.equal(mov.status, 201, mov.texto);
      const lista = await chamar(base, 'GET', '/api/insumos?tipo=ingrediente', { cookies: c });
      const linha = lista.json.items.find((i) => i.id === farinha.id);
      assert.equal(linha.saldo_base, 500);
      assert.equal(linha.estoque_baixo, true);
      assert.ok(lista.json.items.every((i) => i.tipo === 'ingrediente'));

      const emb = await chamar(base, 'GET', '/api/insumos?tipo=embalagem', { cookies: c });
      assert.deepEqual(emb.json.items.map((i) => i.nome), ['Caixa de teste']);
      assert.equal(emb.json.items[0].estoque_baixo, false); // sem mínimo cadastrado, sem alerta

      // Sobe o saldo acima do mínimo: o alerta some, e o filtro estoque_baixo reflete.
      await chamar(base, 'POST', '/api/estoque/movimentos', {
        cookies: c, corpo: { item_id: farinha.id, tipo: 'entrada', quantidade: '1', unidade: 'g' },
      });
      const baixos = await chamar(base, 'GET', '/api/insumos?estoque_baixo=true', { cookies: c });
      assert.ok(!baixos.json.items.some((i) => i.id === farinha.id));
    });

    it('trocar o tipo de um item em uso numa receita é recusado (409)', async () => {
      const c = cookieDe(ids.donaA);
      const saco = await criarInsumo(c, {
        nome: 'Saco em uso', tipo: 'embalagem', embalagem: { quantidade: '100', unidade: 'un' }, preco: '10,00',
      });
      const rec = await chamar(base, 'POST', '/api/receitas', {
        cookies: c,
        corpo: { nome: 'Receita do saco', rendimento_unidades: '10', itens: [{ ingrediente_id: saco.id, quantidade: '1', unidade: 'un' }] },
      });
      assert.equal(rec.status, 201, rec.texto);
      const troca = await chamar(base, 'PATCH', `/api/insumos/${saco.id}`, { cookies: c, corpo: { tipo: 'ingrediente' } });
      assert.equal(troca.status, 409);
    });
  });

  describe('Dindin de Ninho: receita, ficha e canais', () => {
    let receita;
    let produto;

    it('receita soma embalagem POR UNIDADE x rendimento e a configuração manda na hora e nos indiretos', async () => {
      const c = cookieDe(ids.donaA);
      const condensado = await criarInsumo(c, { nome: 'Leite condensado', embalagem: { quantidade: '395', unidade: 'g' }, preco: '6,00', alergenos: ['leite'] });
      const ninho = await criarInsumo(c, { nome: 'Leite Ninho', embalagem: { quantidade: '400', unidade: 'g' }, preco: '24,00', alergenos: ['leite', 'soja'] });
      const saquinho = await criarInsumo(c, { nome: 'Saquinho', tipo: 'embalagem', embalagem: { quantidade: '100', unidade: 'un' }, preco: '10,00' });
      const palito = await criarInsumo(c, { nome: 'Palito', tipo: 'embalagem', embalagem: { quantidade: '100', unidade: 'un' }, preco: '5,00' });

      const r = await chamar(base, 'POST', '/api/receitas', {
        cookies: c,
        corpo: {
          nome: 'Dindin de Ninho',
          categoria: 'Dindins — Tradicionais',
          rendimento_unidades: '20',
          tempo_minutos: 30,
          validade_dias: 60,
          // valor_hora e indiretos da receita são IGNORADOS: a configuração da loja manda.
          valor_hora: '1,00',
          indiretos_percentual: '99',
          itens: [
            { ingrediente_id: condensado.id, quantidade: '395', unidade: 'g' },
            { ingrediente_id: ninho.id, quantidade: '100', unidade: 'g' },
            { ingrediente_id: saquinho.id, quantidade: '1', unidade: 'un' },
            { ingrediente_id: palito.id, quantidade: '1', unidade: 'un' },
          ],
        },
      });
      assert.equal(r.status, 201, r.texto);
      receita = r.json;
      assert.equal(receita.categoria, 'Dindins — Tradicionais');
      assert.equal(receita.validade_dias, 60);
      assert.equal(receita.horas, 0);
      assert.equal(receita.minutos, 30);
      assert.deepEqual(receita.alergenos, ['leite', 'soja']);
      assert.equal(receita.ficha.total_insumos_centavos, 1500); // 600 + 600 + embalagem 300
      assert.equal(receita.ficha.embalagem_centavos, 300);
      assert.deepEqual(receita.ficha.embalagens.map((e) => [e.nome, e.custo_centavos, e.custo_por_unidade_centavos]),
        [['Saquinho', 200, 10], ['Palito', 100, 5]]);
      assert.equal(receita.ficha.mao_de_obra_centavos, 1000);
      assert.equal(receita.ficha.indiretos_centavos, 250);
      assert.equal(receita.ficha.custo_total_centavos, 2750);
      assert.equal(receita.ficha.custo_unitario_centavos, 138); // 137,5 arredondado meio para cima
    });

    it('categoria fora da lista e tempo negativo dão 400', async () => {
      const c = cookieDe(ids.donaA);
      const base1 = { nome: 'Receita ruim', rendimento_unidades: '1', itens: [] };
      const a = await chamar(base, 'POST', '/api/receitas', { cookies: c, corpo: { ...base1, categoria: 'Salgados' } });
      assert.equal(a.status, 400);
      const b = await chamar(base, 'POST', '/api/receitas', { cookies: c, corpo: { ...base1, tempo_minutos: -5 } });
      assert.equal(b.status, 400);
    });

    it('produto com preço no WhatsApp e na 99: GET /api/produtos devolve preco_99food_centavos e os lucros', async () => {
      const c = cookieDe(ids.donaA);
      const r = await chamar(base, 'POST', '/api/produtos', {
        cookies: c,
        corpo: { nome: 'Dindin de Ninho', receita_id: receita.id, preco: '6,00', preco_99food: '8,00' },
      });
      assert.equal(r.status, 201, r.texto);
      produto = r.json;
      assert.equal(produto.preco_centavos, 600);
      assert.equal(produto.preco_99food_centavos, 800);

      const lista = await chamar(base, 'GET', '/api/produtos', { cookies: c });
      const linha = lista.json.items.find((p) => p.id === produto.id);
      assert.equal(linha.preco_99food_centavos, 800);
      assert.equal(linha.preco_99food_efetivo_centavos, 800);
      assert.equal(linha.lucro_whatsapp_centavos, 451);
      assert.equal(linha.lucro_99food_centavos, 479);
      assert.equal(linha.categoria, 'Dindins — Tradicionais');
    });

    it('ficha: partes do custo somam o custo por unidade e os dois canais batem com a conta à mão', async () => {
      const r = await chamar(base, 'GET', `/api/produtos/${produto.id}`, { cookies: cookieDe(ids.donaA) });
      const { partes, canais, config_configurada: configurada } = r.json.ficha;
      assert.equal(configurada, true);
      assert.deepEqual(partes, {
        ingredientes_centavos: 60,
        embalagem_centavos: 15,
        mao_de_obra_centavos: 50,
        indireto_centavos: 13,
        custo_unitario_centavos: 138,
      });
      assert.equal(partes.ingredientes_centavos + partes.embalagem_centavos + partes.mao_de_obra_centavos + partes.indireto_centavos, 138);
      assert.deepEqual(canais.whatsapp, {
        preco_centavos: 600, preco_sugerido_centavos: 203, lucro_centavos: 451, margem_percentual: 75.08, aviso: null,
      });
      assert.deepEqual(canais.food99, {
        preco_centavos: 800, preco_sugerido_centavos: 764, lucro_centavos: 479, margem_percentual: 59.81, aviso: null,
      });
    });

    it('sem preço da 99 (null) usa o preço do WhatsApp e avisa quando a margem na 99 cai', async () => {
      const c = cookieDe(ids.donaA);
      // Preço 2,00 nos dois canais: WhatsApp 2,00 x 0,98 - 1,375 = 0,585 (29,25%); 99: 2,00 x 0,77 - 1,375 = 0,165 (8,25% < 10%).
      const r = await chamar(base, 'PATCH', `/api/produtos/${produto.id}`, {
        cookies: c, corpo: { preco: '2,00', preco_99food: null },
      });
      assert.equal(r.status, 200, r.texto);
      assert.equal(r.json.preco_99food_centavos, null);
      assert.equal(r.json.preco_99food_efetivo_centavos, 200);
      assert.equal(r.json.ficha.canais.food99.preco_centavos, 200);
      assert.equal(r.json.ficha.canais.food99.margem_percentual, 8.25);
      assert.equal(r.json.ficha.canais.food99.aviso, 'margem_baixa');
      assert.equal(r.json.ficha.canais.whatsapp.aviso, null);
    });

    it('preço na 99 que não cobre o custo dá lucro negativo e aviso de prejuízo', async () => {
      const r = await chamar(base, 'PATCH', `/api/produtos/${produto.id}`, {
        cookies: cookieDe(ids.donaA), corpo: { preco_99food: '1,50' },
      });
      assert.equal(r.status, 200, r.texto);
      // 150 x 0,77 - 137,5 = -22 (115,5 - 137,5)
      assert.equal(r.json.ficha.canais.food99.lucro_centavos, -22);
      assert.equal(r.json.ficha.canais.food99.aviso, 'prejuizo');
    });

    it('preço da 99 e foto inválidos dão 400; foto válida é gravada e removida com null', async () => {
      const c = cookieDe(ids.donaA);
      const ruim = await chamar(base, 'PATCH', `/api/produtos/${produto.id}`, { cookies: c, corpo: { preco_99food: 8 } });
      assert.equal(ruim.status, 400);
      const fotoRuim = await chamar(base, 'PATCH', `/api/produtos/${produto.id}`, { cookies: c, corpo: { foto: 'http://x/y.jpg' } });
      assert.equal(fotoRuim.status, 400);
      const foto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//';
      const ok = await chamar(base, 'PATCH', `/api/produtos/${produto.id}`, { cookies: c, corpo: { foto } });
      assert.equal(ok.status, 200, ok.texto);
      assert.equal(ok.json.foto, foto);
      const tira = await chamar(base, 'PATCH', `/api/produtos/${produto.id}`, { cookies: c, corpo: { foto: null } });
      assert.equal(tira.json.foto, null);
    });

    it('outra loja não vê o produto nem os preços', async () => {
      const r = await chamar(base, 'GET', `/api/produtos/${produto.id}`, { cookies: cookieDe(ids.donoB) });
      assert.equal(r.status, 404);
      const lista = await chamar(base, 'GET', '/api/produtos', { cookies: cookieDe(ids.donoB) });
      assert.equal(lista.json.total, 0);
    });

    it('simular: ficha por canal sem gravar nada, com a mesma conta do produto salvo', async () => {
      const c = cookieDe(ids.donaA);
      const antes = await banco.pool.query('SELECT count(*)::int AS n FROM products WHERE organization_id = $1', [ids.orgA]);
      const r = await chamar(base, 'POST', '/api/produtos/simular', {
        cookies: c, corpo: { receita_id: receita.id, preco: '6,00', preco_99food: '8,00' },
      });
      assert.equal(r.status, 200, r.texto);
      assert.equal(r.json.canais.whatsapp.lucro_centavos, 451);
      assert.equal(r.json.canais.food99.lucro_centavos, 479);
      assert.equal(r.json.partes.custo_unitario_centavos, 138);
      const depois = await banco.pool.query('SELECT count(*)::int AS n FROM products WHERE organization_id = $1', [ids.orgA]);
      assert.equal(depois.rows[0].n, antes.rows[0].n);
      // Receita de outra loja ou sem id: 400.
      const outra = await chamar(base, 'POST', '/api/produtos/simular', {
        cookies: cookieDe(ids.donoB), corpo: { receita_id: receita.id, preco: '6,00' },
      });
      assert.equal(outra.status, 400);
      const semId = await chamar(base, 'POST', '/api/produtos/simular', { cookies: c, corpo: { preco: '6,00' } });
      assert.equal(semId.status, 400);
    });

    it('mudar a configuração muda a ficha na hora (comissão da 99 de 23% para 30%)', async () => {
      const c = cookieDe(ids.donaA);
      await chamar(base, 'PATCH', `/api/produtos/${produto.id}`, { cookies: c, corpo: { preco: '6,00', preco_99food: '8,00' } });
      const put = await chamar(base, 'PUT', '/api/custos/config', { cookies: c, corpo: { comissao_99_bp: 3000 } });
      assert.equal(put.status, 200);
      const r = await chamar(base, 'GET', `/api/produtos/${produto.id}`, { cookies: c });
      // 800 x 0,70 - 137,5 = 422,5 => 423
      assert.equal(r.json.ficha.canais.food99.lucro_centavos, 423);
      // sugerido: (450,5 + 137,5) / 0,70 = 840
      assert.equal(r.json.ficha.canais.food99.preco_sugerido_centavos, 840);
    });
  });
});
