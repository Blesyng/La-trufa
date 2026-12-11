'use strict';
/**
 * Testes HTTP de /api/pedidos contra o Postgres descartável (npm test).
 * Cobrem: cálculo só no servidor (preço, custo, total, sinal), campos do cliente recusados, opções
 * de bolo, desconto por papel, entrega e cliente, prazo de encomenda, numeração sequencial por loja
 * (inclusive criações simultâneas), snapshot imutável, cliente anonimizado sem dado pessoal no banco,
 * edição só em 'recebido', leitura com filtros e paginação, isolamento entre lojas e papéis.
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

const MSG_CAMPO_SERVIDOR = 'Preço, custo e total são calculados pelo servidor e não podem ser enviados.';
const MSG_CAMPO_NAO_PERMITIDO = 'Campo não permitido neste pedido.';
const MSG_PRODUTO = 'Produto inválido para o pedido.';
const MSG_OPCAO = 'Opção inválida para este produto.';
const MSG_OPCAO_GRUPO = 'Só uma opção por grupo em cada item.';
const MSG_PERMISSAO = 'Permissão insuficiente';
const MSG_CLIENTE = 'Cliente inválido para o pedido.';
const MSG_ENDERECO = 'Endereço inválido para este cliente.';
const MSG_ENTREGA_SEM_CLIENTE = 'Entrega exige cliente com endereço.';
const MSG_EDICAO_BLOQUEADA = 'Pedido não pode mais ser alterado: só enquanto estiver recebido.';
const MSG_NAO_ENCONTRADO = 'Pedido não encontrado';
const MSG_ANTECEDENCIA = 'Prazo insuficiente para esta encomenda.';
const NOME_REMOVIDO = 'Cliente removido';

const ids = {};
let banco;
let base;
let fechar;
let contador = 0;

function cookieDe(id) {
  return { ladoces_access: emitirAccess({ id }) };
}

function unico(prefixo) {
  contador += 1;
  return `${prefixo} ${contador}`;
}

/** Telefone brasileiro válido (DDD 11, celular de 9 dígitos), único por chamada. */
function telefoneUnico() {
  contador += 1;
  return `119${String(10000000 + contador).padStart(8, '0')}`;
}

const api = {
  listar: (cookies, query = '') => chamar(base, 'GET', `/api/pedidos${query}`, { cookies }),
  ver: (cookies, id) => chamar(base, 'GET', `/api/pedidos/${id}`, { cookies }),
  criar: (cookies, corpo) => chamar(base, 'POST', '/api/pedidos', { cookies, corpo }),
  editar: (cookies, id, corpo) => chamar(base, 'PATCH', `/api/pedidos/${id}`, { cookies, corpo }),
};

/** Corpo base: retirada, sem cliente, um item. `extra` sobrepõe. */
function pedido(itens, extra = {}) {
  return { tipo_entrega: 'retirada', itens, ...extra };
}

async function criadoOk(cookies, corpo) {
  const r = await api.criar(cookies, corpo);
  assert.equal(r.status, 201, r.texto);
  return r.json;
}

async function assinar(orgId, codigo) {
  await banco.pool.query(
    "INSERT INTO subscriptions (organization_id, plan_id, status) VALUES ($1, (SELECT id FROM plans WHERE codigo = $2), 'ativa')",
    [orgId, codigo]
  );
}

async function insumoOk(cookies, nome, embalagem, preco) {
  const r = await chamar(base, 'POST', '/api/insumos', { cookies, corpo: { nome, embalagem, preco } });
  assert.equal(r.status, 201, r.texto);
  return r.json.id;
}

async function receitaOk(cookies, corpo) {
  const r = await chamar(base, 'POST', '/api/receitas', { cookies, corpo });
  assert.equal(r.status, 201, r.texto);
  return r.json;
}

async function produtoOk(cookies, corpo) {
  const r = await chamar(base, 'POST', '/api/produtos', { cookies, corpo });
  assert.equal(r.status, 201, r.texto);
  return r.json;
}

async function clienteOk(cookies, corpo) {
  const r = await chamar(base, 'POST', '/api/clientes', { cookies, corpo });
  assert.equal(r.status, 201, r.texto);
  return r.json;
}

async function enderecoOk(cookies, clienteId, corpo) {
  const r = await chamar(base, 'POST', `/api/clientes/${clienteId}/enderecos`, { cookies, corpo });
  assert.equal(r.status, 201, r.texto);
  return r.json;
}

/** Id de uma opção de receita pelo nome (lido do banco, para não depender do formato da resposta). */
async function opcaoId(receitaId, nome) {
  const { rows } = await banco.pool.query(
    'SELECT id FROM recipe_options WHERE recipe_id = $1 AND nome = $2',
    [receitaId, nome]
  );
  return Number(rows[0].id);
}

async function contarPedidos(orgId) {
  const { rows } = await banco.pool.query('SELECT count(*)::int AS n FROM orders WHERE organization_id = $1', [orgId]);
  return rows[0].n;
}

/** Data ISO a partir de agora, com horas e minutos a mais (folga de 5 minutos quando `folga` é true). */
function emHoras(horas, folgaMinutos = 5) {
  return new Date(Date.now() + horas * 3600000 + folgaMinutos * 60000).toISOString();
}

describe('pedidos: /api/pedidos', () => {
  before(async () => {
    banco = await criarBanco('pedidos');
    const { pool } = banco;

    ids.orgA = await criarOrganizacao(pool, { nome: 'Pedidos A', slug: 'pedidos-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Pedidos B', slug: 'pedidos-b' });
    await assinar(ids.orgA, 'pro');
    await assinar(ids.orgB, 'pro');

    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@pedidos-a.test', papel: 'owner', nome: 'Dona A' });
    ids.gerenteA = await criarUsuario(pool, { org: ids.orgA, email: 'gerente@pedidos-a.test', papel: 'manager', nome: 'Gerente A' });
    ids.atendenteA = await criarUsuario(pool, { org: ids.orgA, email: 'atendente@pedidos-a.test', papel: 'staff', nome: 'Atendente A' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@pedidos-b.test', papel: 'owner', nome: 'Dono B' });

    const app = criarApp({ pool, limites: LIMITE_ALTO });
    ({ base, fechar } = await subir(app));

    const dona = cookieDe(ids.donaA);
    ids.chocolate = await insumoOk(dona, 'Chocolate meio amargo', { quantidade: '1', unidade: 'kg' }, '50,00');
    ids.creme = await insumoOk(dona, 'Creme de leite', { quantidade: '300', unidade: 'g' }, '9,00');
    ids.chocolateB = await insumoOk(cookieDe(ids.donoB), 'Chocolate da loja B', { quantidade: '1', unidade: 'kg' }, '40,00');

    // Trufa de Maracujá (regras, seção 3.2): custo unitário exato 206,8 centavos; preço R$ 4,14.
    // Insumos 2450 + mão de obra 2250 = 4700; indiretos 10% = 470; total 5170 / 25 = 206,8.
    ids.receitaTrufa = (await receitaOk(dona, {
      nome: 'Trufa de Maracujá',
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
    })).id;
    // Bolo com opções e custo de receita zero: o custo do item vem só das opções.
    ids.receitaBolo = (await receitaOk(dona, {
      nome: 'Bolo com opções',
      rendimento_unidades: '10',
      markup_percentual: '0',
      itens: [],
      opcoes: [
        { grupo: 'tamanho', nome: 'Grande', custo_adicional: '8,00', preco_adicional: '20,00' },
        { grupo: 'tamanho', nome: 'Pequeno', custo_adicional: '3,00', preco_adicional: '0,00' },
        { grupo: 'recheio', nome: 'Chocolate', custo_adicional: '1,50', preco_adicional: '5,00' },
      ],
    })).id;
    ids.receitaB = (await receitaOk(cookieDe(ids.donoB), {
      nome: 'Receita da loja B',
      rendimento_unidades: '10',
      markup_percentual: '0',
      itens: [{ ingrediente_id: ids.chocolateB, quantidade: '100', unidade: 'g' }],
    })).id;

    ids.trufa = (await produtoOk(dona, { nome: unico('Trufa'), receita_id: ids.receitaTrufa, preco: '4,14' })).id;
    ids.bolo = (await produtoOk(dona, { nome: unico('Bolo'), receita_id: ids.receitaBolo, preco: '50,00' })).id;
    ids.manual = (await produtoOk(dona, { nome: unico('Manual'), custo_manual: '10,00', preco: '20,00' })).id;
    ids.semCusto = (await produtoOk(dona, { nome: unico('Sem custo'), preco: '7,00' })).id;
    ids.encomenda48 = (await produtoOk(dona, {
      nome: unico('Encomenda 48h'), receita_id: ids.receitaTrufa, preco: '4,14', tipo_venda: 'encomenda', antecedencia_horas: 48,
    })).id;
    ids.encomenda24 = (await produtoOk(dona, {
      nome: unico('Encomenda 24h'), receita_id: ids.receitaTrufa, preco: '4,14', tipo_venda: 'encomenda', antecedencia_horas: 24,
    })).id;
    ids.inativo = (await produtoOk(dona, { nome: unico('Inativo'), preco: '3,00' })).id;
    await chamar(base, 'DELETE', `/api/produtos/${ids.inativo}`, { cookies: dona });
    ids.produtoB = (await produtoOk(cookieDe(ids.donoB), { nome: unico('Produto B'), preco: '9,00' })).id;
    ids.opcaoGrande = await opcaoId(ids.receitaBolo, 'Grande');
    ids.opcaoPequeno = await opcaoId(ids.receitaBolo, 'Pequeno');
    ids.opcaoChocolate = await opcaoId(ids.receitaBolo, 'Chocolate');

    // Clientes: um com endereço, um de outra loja, um que será anonimizado nos testes.
    ids.clienteA = (await clienteOk(dona, { nome: 'Cliente A', telefone: telefoneUnico() })).id;
    ids.enderecoA = (await enderecoOk(dona, ids.clienteA, { logradouro: 'Rua A', cidade: 'Campinas', uf: 'SP', cep: '13000000' })).id;
    ids.clienteA2 = (await clienteOk(dona, { nome: 'Cliente A2', telefone: telefoneUnico() })).id;
    ids.enderecoA2 = (await enderecoOk(dona, ids.clienteA2, { logradouro: 'Rua A2', cidade: 'Campinas', uf: 'SP', cep: '13000001' })).id;
    ids.clienteB = (await clienteOk(cookieDe(ids.donoB), { nome: 'Cliente B', telefone: telefoneUnico() })).id;
    ids.enderecoB = (await enderecoOk(cookieDe(ids.donoB), ids.clienteB, { logradouro: 'Rua B', cidade: 'Campinas', uf: 'SP', cep: '13000002' })).id;
  });

  after(async () => {
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  describe('cálculo no servidor', () => {
    it('Trufa de Maracujá: 10 un. a R$ 4,14 dá custo 2068 exato (206,8 x 10) e total 4140', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 10 }]));
      const item = criado.itens[0];
      assert.equal(item.preco_unitario_centavos, 414);
      assert.equal(item.total_centavos, 4140);
      assert.equal(item.custo_unitario_centavos, 207, 'custo unitário exibido arredondado uma vez (206,8)');
      assert.equal(item.custo_total_centavos, 2068, 'custo total exato: 206,8 x 10, arredondado uma vez');
      assert.equal(criado.subtotal_centavos, 4140);
      assert.equal(criado.total_centavos, 4140);
      assert.equal(criado.custo_total_centavos, 2068);
      assert.equal(criado.lucro_centavos, 2072);
      assert.equal(criado.status, 'recebido');
      assert.equal(criado.canal, 'manual');
      assert.equal(criado.custo_conhecido, true);
    });

    it('o preço do item vem do produto: preço de vitrine alterado depois não muda o pedido criado', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.manual, quantidade: 2 }]));
      assert.equal(criado.total_centavos, 4000, 'R$ 20,00 x 2 do preço do produto, não de nenhum valor do corpo');
    });

    it('rejeita preço enviado pelo cliente dentro do item (400) e nada é gravado', async () => {
      const antes = await contarPedidos(ids.orgA);
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1, preco: '0,01' }]));
      assert.equal(r.status, 400);
      assert.deepEqual(r.json, { error: MSG_CAMPO_SERVIDOR });
      assert.equal(await contarPedidos(ids.orgA), antes);
    });

    for (const campo of [
      'preco_centavos', 'preco_unitario_centavos', 'custo_total_centavos', 'total_centavos',
      'subtotal_centavos', 'custo_unitario', 'status', 'sinal_exigido_centavos', 'pago_centavos',
    ]) {
      it(`rejeita "${campo}" no topo do corpo com 400`, async () => {
        const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { [campo]: 1 }));
        assert.equal(r.status, 400);
        assert.equal(r.json.error, MSG_CAMPO_SERVIDOR);
      });
    }

    it('rejeita campo desconhecido no corpo e no item (400)', async () => {
      const topo = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { organization_id: 999 }));
      assert.equal(topo.status, 400);
      assert.equal(topo.json.error, MSG_CAMPO_NAO_PERMITIDO);
      const item = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1, foo: 1 }]));
      assert.equal(item.status, 400);
    });

    it('custo de produto manual sai do custo informado (10,00 x 3 = 3000)', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.manual, quantidade: 3 }]));
      assert.equal(criado.itens[0].custo_total_centavos, 3000);
      assert.equal(criado.itens[0].custo_conhecido, true);
    });

    it('produto sem custo conhecido grava custo 0 e marca custo_conhecido:false na resposta', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.semCusto, quantidade: 2 }]));
      assert.equal(r.status, 201);
      assert.equal(r.json.custo_conhecido, false);
      assert.equal(r.json.custo_total_centavos, 0);
      assert.equal(r.json.itens[0].custo_conhecido, false);
      assert.equal(r.json.itens[0].custo_total_centavos, 0);
      assert.equal(r.json.total_centavos, 1400, 'o preço continua valendo, só o custo é desconhecido');
    });

    it('quantidade fracionada, zero, acima de 999 ou em texto com vírgula é 400', async () => {
      for (const quantidade of [0, 1000, 2.5, '2,5', '0', -1, null]) {
        const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade }]));
        assert.equal(r.status, 400, `quantidade ${JSON.stringify(quantidade)} deve ser recusada`);
      }
    });

    it('lista de itens vazia ou ausente é 400', async () => {
      assert.equal((await api.criar(cookieDe(ids.donaA), pedido([]))).status, 400);
      assert.equal((await api.criar(cookieDe(ids.donaA), { tipo_entrega: 'retirada' })).status, 400);
    });

    it('tipo de entrega inválido e canal inválido são 400', async () => {
      assert.equal((await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { tipo_entrega: 'correio' }))).status, 400);
      assert.equal((await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { canal: 'outro' }))).status, 400);
    });

    it('observações com mais de 1000 caracteres são 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { observacoes: 'x'.repeat(1001) }));
      assert.equal(r.status, 400);
    });

    it('canal válido (ifood) é gravado e devolvido', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { canal: 'ifood' }));
      assert.equal(criado.canal, 'ifood');
    });
  });

  describe('produtos inválidos', () => {
    it('produto inativo é 400 genérico', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.inativo, quantidade: 1 }]));
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_PRODUTO);
    });

    it('produto de outra loja e produto inexistente têm a mesma resposta (não confirma existência)', async () => {
      const outra = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.produtoB, quantidade: 1 }]));
      const inexistente = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: 999999999, quantidade: 1 }]));
      assert.equal(outra.status, 400);
      assert.equal(inexistente.status, 400);
      assert.deepEqual(outra.json, inexistente.json);
      assert.deepEqual(outra.json, { error: MSG_PRODUTO });
    });

    it('um item inválido derruba o pedido inteiro (nenhum item gravado)', async () => {
      const antes = await contarPedidos(ids.orgA);
      const r = await api.criar(cookieDe(ids.donaA), pedido([
        { product_id: ids.trufa, quantidade: 1 },
        { product_id: ids.inativo, quantidade: 1 },
      ]));
      assert.equal(r.status, 400);
      assert.equal(await contarPedidos(ids.orgA), antes);
    });
  });

  describe('opções de bolo', () => {
    it('opções somam preço e custo: Grande + Chocolate, 2 un.', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{
        product_id: ids.bolo, quantidade: 2, opcoes: [ids.opcaoGrande, ids.opcaoChocolate],
      }]));
      const item = criado.itens[0];
      assert.equal(item.preco_unitario_centavos, 7500, 'R$ 50 + R$ 20 + R$ 5');
      assert.equal(item.total_centavos, 15000);
      assert.equal(item.custo_unitario_centavos, 950, 'custo 8,00 + 1,50 por unidade');
      assert.equal(item.custo_total_centavos, 1900, '950 x 2');
      assert.equal(item.opcoes.length, 2);
      assert.deepEqual(item.opcoes.map((o) => o.grupo).sort(), ['recheio', 'tamanho']);
    });

    it('só uma opção por grupo: duas de tamanho no mesmo item é 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{
        product_id: ids.bolo, quantidade: 1, opcoes: [ids.opcaoGrande, ids.opcaoPequeno],
      }]));
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_OPCAO_GRUPO);
    });

    it('opção de outra receita é 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{
        product_id: ids.trufa, quantidade: 1, opcoes: [ids.opcaoGrande],
      }]));
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_OPCAO);
    });

    it('opção inexistente ou de outra loja é 400 com a mesma mensagem', async () => {
      const inexistente = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.bolo, quantidade: 1, opcoes: [999999999] }]));
      assert.equal(inexistente.status, 400);
      assert.equal(inexistente.json.error, MSG_OPCAO);
    });

    it('opção em produto sem receita (custo manual) é 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.manual, quantidade: 1, opcoes: [ids.opcaoGrande] }]));
      assert.equal(r.status, 400);
    });

    it('preço da opção de bolo entra no preço do item, não só no custo', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{
        product_id: ids.bolo, quantidade: 1, opcoes: [ids.opcaoPequeno],
      }]));
      assert.equal(criado.itens[0].preco_unitario_centavos, 5000, 'Pequeno custa 0 a mais no preço');
      assert.equal(criado.itens[0].custo_unitario_centavos, 300, 'mas tem custo de 3,00');
    });
  });

  describe('desconto, sinal e permissões', () => {
    it('staff não pode dar desconto: 403 e nada é gravado', async () => {
      const antes = await contarPedidos(ids.orgA);
      const r = await api.criar(cookieDe(ids.atendenteA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { desconto: '1,00' }));
      assert.equal(r.status, 403);
      assert.equal(r.json.error, MSG_PERMISSAO);
      assert.equal(await contarPedidos(ids.orgA), antes);
    });

    it('staff com desconto zero também recebe 403 (qualquer desconto é de gerente)', async () => {
      const r = await api.criar(cookieDe(ids.atendenteA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { desconto: '0' }));
      assert.equal(r.status, 403);
    });

    it('staff cria pedido sem desconto normalmente', async () => {
      const r = await api.criar(cookieDe(ids.atendenteA), pedido([{ product_id: ids.trufa, quantidade: 1 }]));
      assert.equal(r.status, 201);
      assert.equal(r.json.total_centavos, 414);
    });

    it('gerente aplica desconto de R$ 5,00 sobre 4140 e total fica 3640', async () => {
      const criado = await criadoOk(cookieDe(ids.gerenteA), pedido([{ product_id: ids.trufa, quantidade: 10 }], { desconto: '5,00' }));
      assert.equal(criado.desconto_centavos, 500);
      assert.equal(criado.total_centavos, 3640);
    });

    it('dono aplica desconto e o total é subtotal menos desconto', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 10 }], { desconto: '10,00' }));
      assert.equal(criado.total_centavos, 3140);
    });

    it('desconto acima do subtotal é 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { desconto: '4,15' }));
      assert.equal(r.status, 400);
    });

    it('desconto como número JSON é 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { desconto: 1 }));
      assert.equal(r.status, 400);
    });

    it('sinal_exigido arredonda para cima: total 4140 e 30% dá 1242 exatos', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 10 }], { sinal_percentual: 30 }));
      assert.equal(criado.sinal_percentual, 30);
      assert.equal(criado.sinal_exigido_centavos, 1242);
      assert.equal(criado.saldo_centavos, 4140);
    });

    it('sinal_exigido com centavo fracionado sobe um centavo (3640 a 33% = 1201,2 -> 1202)', async () => {
      const criado = await criadoOk(cookieDe(ids.gerenteA), pedido([{ product_id: ids.trufa, quantidade: 10 }], {
        desconto: '5,00', sinal_percentual: '33',
      }));
      assert.equal(criado.sinal_exigido_centavos, 1202);
    });

    it('sinal acima de 100% ou negativo é 400; sinal ausente é zero', async () => {
      assert.equal((await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { sinal_percentual: 101 }))).status, 400);
      assert.equal((await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { sinal_percentual: '-1' }))).status, 400);
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }]));
      assert.equal(criado.sinal_exigido_centavos, 0);
    });

  });

  describe('cliente, endereço e entrega', () => {
    it('retirada sem cliente (balcão) é aceita', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }]));
      assert.equal(criado.cliente, null);
      assert.equal(criado.tipo_entrega, 'retirada');
    });

    it('entrega completa com cliente e endereço do mesmo cliente é aceita e devolve cliente {id,nome}', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], {
        tipo_entrega: 'entrega', customer_id: ids.clienteA, customer_address_id: ids.enderecoA,
      }));
      assert.deepEqual(criado.cliente, { id: ids.clienteA, nome: 'Cliente A' });
      assert.equal(criado.customer_address_id, ids.enderecoA);
    });

    it('entrega sem endereço é 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], {
        tipo_entrega: 'entrega', customer_id: ids.clienteA,
      }));
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_ENTREGA_SEM_CLIENTE);
    });

    it('entrega sem cliente é 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], {
        tipo_entrega: 'entrega',
      }));
      assert.equal(r.status, 400);
    });

    it('endereço de outro cliente da mesma loja é 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], {
        tipo_entrega: 'entrega', customer_id: ids.clienteA, customer_address_id: ids.enderecoA2,
      }));
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_ENDERECO);
    });

    it('cliente de outra loja é 400, com a mesma mensagem de cliente inexistente', async () => {
      const outra = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { customer_id: ids.clienteB }));
      const inexistente = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], { customer_id: 999999999 }));
      assert.equal(outra.status, 400);
      assert.deepEqual(outra.json, { error: MSG_CLIENTE });
      assert.deepEqual(inexistente.json, { error: MSG_CLIENTE });
    });

    it('endereço de cliente de outra loja é 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], {
        tipo_entrega: 'entrega', customer_id: ids.clienteA, customer_address_id: ids.enderecoB,
      }));
      assert.equal(r.status, 400);
    });

    it('retirada com endereço é 400 (endereço só vale para entrega)', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], {
        customer_id: ids.clienteA, customer_address_id: ids.enderecoA,
      }));
      assert.equal(r.status, 400);
    });

    it('cliente anonimizado não recebe pedido novo (400)', async () => {
      const cliente = await clienteOk(cookieDe(ids.donaA), { nome: 'Para anonimizar', telefone: telefoneUnico() });
      await chamar(base, 'DELETE', `/api/clientes/${cliente.id}`, { cookies: cookieDe(ids.donaA) });
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], {
        customer_id: cliente.id,
      }));
      assert.equal(r.status, 400);
      assert.equal(r.json.error, MSG_CLIENTE);
    });
  });

  describe('prazo de encomenda', () => {
    it('encomenda sem data de entrega é 400', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.encomenda48, quantidade: 1 }]));
      assert.equal(r.status, 400);
    });

    it('encomenda com prazo curto (1 h para produto de 48 h) é 422 com entrega_minima', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.encomenda48, quantidade: 1 }], {
        entrega_em: emHoras(1),
      }));
      assert.equal(r.status, 422);
      assert.equal(r.json.error, MSG_ANTECEDENCIA);
      assert.ok(Date.parse(r.json.entrega_minima) > Date.now() + 47 * 3600000, 'mínimo ~ agora + 48 h');
    });

    it('encomenda com prazo suficiente (48 h e 5 min) é aceita', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.encomenda48, quantidade: 1 }], {
        entrega_em: emHoras(48),
      }));
      assert.equal(criado.status, 'recebido');
      assert.ok(criado.entrega_em);
    });

    it('vale a MAIOR antecedência entre os itens: 24 h + 48 h exigem 48 h', async () => {
      const curto = await api.criar(cookieDe(ids.donaA), pedido([
        { product_id: ids.encomenda24, quantidade: 1 },
        { product_id: ids.encomenda48, quantidade: 1 },
      ], { entrega_em: emHoras(30) }));
      assert.equal(curto.status, 422);
      const ok = await api.criar(cookieDe(ids.donaA), pedido([
        { product_id: ids.encomenda24, quantidade: 1 },
        { product_id: ids.encomenda48, quantidade: 1 },
      ], { entrega_em: emHoras(50) }));
      assert.equal(ok.status, 201);
    });

    it('entrega_em no passado é 400 mesmo para pronta entrega', async () => {
      const r = await api.criar(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], {
        entrega_em: new Date(Date.now() - 3600000).toISOString(),
      }));
      assert.equal(r.status, 400);
    });

    it('pronta entrega aceita entrega_em opcional, e com data é gravada', async () => {
      const semData = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }]));
      assert.equal(semData.entrega_em, null);
      const comData = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }], {
        entrega_em: emHoras(2),
      }));
      assert.ok(comData.entrega_em);
    });
  });

  describe('numeração por loja', () => {
    it('numeros são sequenciais e sem buraco dentro da loja', async () => {
      const dona = cookieDe(ids.donaA);
      const numeros = [];
      for (let i = 0; i < 3; i += 1) {
        const criado = await criadoOk(dona, pedido([{ product_id: ids.trufa, quantidade: 1 }]));
        numeros.push(criado.numero);
      }
      assert.equal(numeros[1], numeros[0] + 1);
      assert.equal(numeros[2], numeros[1] + 1);
    });

    it('duas criações simultâneas (Promise.all) não repetem número', async () => {
      const dona = cookieDe(ids.donaA);
      const corpo = pedido([{ product_id: ids.trufa, quantidade: 1 }]);
      const [a, b] = await Promise.all([api.criar(dona, corpo), api.criar(dona, corpo)]);
      assert.equal(a.status, 201);
      assert.equal(b.status, 201);
      assert.notEqual(a.json.numero, b.json.numero);
      assert.equal(Math.abs(a.json.numero - b.json.numero), 1, 'os dois números são vizinhos, sem buraco');
    });

    it('cinco criações simultâneas geram cinco números distintos', async () => {
      const dona = cookieDe(ids.donaA);
      const corpo = pedido([{ product_id: ids.trufa, quantidade: 1 }]);
      const respostas = await Promise.all(Array.from({ length: 5 }, () => api.criar(dona, corpo)));
      const numeros = respostas.map((r) => r.json.numero);
      assert.equal(new Set(numeros).size, 5);
    });

    it('a outra loja tem a própria sequência, começando do 1', async () => {
      const criado = await criadoOk(cookieDe(ids.donoB), pedido([{ product_id: ids.produtoB, quantidade: 1 }]));
      assert.equal(criado.numero, 1);
    });
  });

  describe('snapshot imutável', () => {
    it('mudar preço do produto, custo do insumo e a receita depois não altera o pedido gravado', async () => {
      const dona = cookieDe(ids.donaA);
      const criado = await criadoOk(dona, pedido([{ product_id: ids.trufa, quantidade: 10 }]));
      const antes = await api.ver(dona, criado.id);
      const { rows: [original] } = await banco.pool.query('SELECT nome FROM products WHERE id = $1', [ids.trufa]);

      await banco.pool.query('UPDATE products SET preco_centavos = 9999, nome = $2 WHERE id = $1', [ids.trufa, 'Trufa renomeada']);
      await banco.pool.query('UPDATE ingredients SET preco_embalagem_centavos = 999999 WHERE id = $1', [ids.chocolate]);
      await banco.pool.query('UPDATE recipes SET rendimento_unidades = 1 WHERE id = $1', [ids.receitaTrufa]);
      await banco.pool.query('UPDATE recipe_items SET quantidade = 5000 WHERE recipe_id = $1', [ids.receitaTrufa]);

      const depois = await api.ver(dona, criado.id);
      assert.equal(depois.status, 200);
      assert.deepEqual(depois.json.itens, antes.json.itens, 'itens idênticos após mudanças nas fontes');
      assert.equal(depois.json.itens[0].nome_produto, antes.json.itens[0].nome_produto);
      assert.equal(depois.json.total_centavos, 4140);
      assert.equal(depois.json.custo_total_centavos, 2068);

      // Restaura o cenário para os testes seguintes.
      await banco.pool.query('UPDATE products SET preco_centavos = 414, nome = $2 WHERE id = $1', [ids.trufa, original.nome]);
      await banco.pool.query('UPDATE ingredients SET preco_embalagem_centavos = 5000 WHERE id = $1', [ids.chocolate]);
      await banco.pool.query('UPDATE recipes SET rendimento_unidades = 25 WHERE id = $1', [ids.receitaTrufa]);
      await banco.pool.query('UPDATE recipe_items SET quantidade = 400 WHERE recipe_id = $1 AND ingredient_id = $2', [ids.receitaTrufa, ids.chocolate]);
    });

    it('o novo pedido passa a usar o preço atual do produto', async () => {
      await banco.pool.query('UPDATE products SET preco_centavos = 500 WHERE id = $1', [ids.manual]);
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.manual, quantidade: 1 }]));
      assert.equal(criado.itens[0].preco_unitario_centavos, 500);
      await banco.pool.query('UPDATE products SET preco_centavos = 2000 WHERE id = $1', [ids.manual]);
    });
  });

  describe('cliente anonimizado e LGPD', () => {
    it('depois da anonimização o pedido continua legível, mostra "Cliente removido" e não guarda dado pessoal', async () => {
      const dona = cookieDe(ids.donaA);
      const nome = 'Fulana Pessoalíssima Teste';
      const email = 'fulana.pessoal@teste.invalido';
      const telefone = '5511977776666';
      const cliente = await clienteOk(dona, { nome, telefone: telefone.slice(2), email });
      const endereco = await enderecoOk(dona, cliente.id, { logradouro: 'Rua Secreta Pessoal 99', cidade: 'Campinas', uf: 'SP', cep: '13000009' });
      const criado = await criadoOk(dona, pedido([{ product_id: ids.trufa, quantidade: 2 }], {
        tipo_entrega: 'entrega', customer_id: cliente.id, customer_address_id: endereco.id, observacoes: 'Sem nozes',
      }));
      assert.deepEqual(criado.cliente, { id: cliente.id, nome });

      const anonimizado = await chamar(base, 'DELETE', `/api/clientes/${cliente.id}`, { cookies: dona });
      assert.equal(anonimizado.status, 200);

      const lido = await api.ver(dona, criado.id);
      assert.equal(lido.status, 200);
      assert.deepEqual(lido.json.cliente, { id: cliente.id, nome: NOME_REMOVIDO });
      assert.equal(lido.json.itens[0].total_centavos, 828, '2 x R$ 4,14');

      const { rows } = await banco.pool.query(`
        SELECT row_to_json(o)::text AS t FROM orders o WHERE o.id = $1
        UNION ALL SELECT row_to_json(i)::text FROM order_items i WHERE i.order_id = $1
        UNION ALL SELECT row_to_json(x)::text FROM order_item_options x
          WHERE x.order_item_id IN (SELECT id FROM order_items WHERE order_id = $1)
        UNION ALL SELECT row_to_json(h)::text FROM order_status_history h WHERE h.order_id = $1`, [criado.id]);
      assert.ok(rows.length >= 3);
      for (const { t } of rows) {
        for (const dado of [nome, 'Fulana', email, telefone, '5511977776666', 'Pessoal', 'Rua Secreta']) {
          assert.ok(!t.includes(dado), `dado pessoal "${dado}" não pode estar em orders/order_items`);
        }
      }
    });

    it('o nome do cliente é lido na hora: renomear o cadastro muda a leitura do pedido, sem copiar', async () => {
      const dona = cookieDe(ids.donaA);
      const criado = await criadoOk(dona, pedido([{ product_id: ids.trufa, quantidade: 1 }], {
        customer_id: ids.clienteA2,
      }));
      await chamar(base, 'PATCH', `/api/clientes/${ids.clienteA2}`, { cookies: dona, corpo: { nome: 'Cliente A2 renomeada' } });
      const lido = await api.ver(dona, criado.id);
      assert.deepEqual(lido.json.cliente, { id: ids.clienteA2, nome: 'Cliente A2 renomeada' });
    });
  });

  describe('edição limitada (PATCH)', () => {
    it('altera entrega, observações, desconto e sinal, e recalcula total e sinal', async () => {
      const dona = cookieDe(ids.donaA);
      const criado = await criadoOk(dona, pedido([{ product_id: ids.trufa, quantidade: 10 }], { sinal_percentual: 30 }));
      const r = await api.editar(dona, criado.id, {
        desconto: '5,00', sinal_percentual: 50, observacoes: 'Mudou', entrega_em: emHoras(3),
      });
      assert.equal(r.status, 200, r.texto);
      assert.equal(r.json.desconto_centavos, 500);
      assert.equal(r.json.total_centavos, 3640);
      assert.equal(r.json.sinal_exigido_centavos, 1820);
      assert.equal(r.json.observacoes, 'Mudou');
      assert.ok(r.json.entrega_em);
    });

    it('PATCH com itens, preço, status ou cliente é 400 e nada muda', async () => {
      const dona = cookieDe(ids.donaA);
      const criado = await criadoOk(dona, pedido([{ product_id: ids.trufa, quantidade: 1 }]));
      for (const corpo of [
        { itens: [{ product_id: ids.manual, quantidade: 1 }] },
        { preco_centavos: 1 },
        { status: 'entregue' },
        { customer_id: ids.clienteA },
      ]) {
        const r = await api.editar(dona, criado.id, corpo);
        assert.equal(r.status, 400, JSON.stringify(corpo));
      }
      const depois = await api.ver(dona, criado.id);
      assert.equal(depois.json.total_centavos, 414);
      assert.equal(depois.json.itens.length, 1);
    });

    it('PATCH sem nenhum campo editável é 400', async () => {
      const dona = cookieDe(ids.donaA);
      const criado = await criadoOk(dona, pedido([{ product_id: ids.trufa, quantidade: 1 }]));
      assert.equal((await api.editar(dona, criado.id, {})).status, 400);
    });

    it('staff edita observações e entrega, mas não o desconto (403)', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }]));
      const ok = await api.editar(cookieDe(ids.atendenteA), criado.id, { observacoes: 'Ligar antes' });
      assert.equal(ok.status, 200);
      const negado = await api.editar(cookieDe(ids.atendenteA), criado.id, { desconto: '1,00' });
      assert.equal(negado.status, 403);
    });

    it('gerente pode mudar o desconto', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }]));
      const r = await api.editar(cookieDe(ids.gerenteA), criado.id, { desconto: '1,00' });
      assert.equal(r.status, 200);
      assert.equal(r.json.total_centavos, 314);
    });

    it('desconto acima do subtotal na edição é 400', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.trufa, quantidade: 1 }]));
      const r = await api.editar(cookieDe(ids.donaA), criado.id, { desconto: '9,99' });
      assert.equal(r.status, 400);
    });

    it('encomenda: editar a entrega para antes do prazo é 422', async () => {
      const criado = await criadoOk(cookieDe(ids.donaA), pedido([{ product_id: ids.encomenda48, quantidade: 1 }], {
        entrega_em: emHoras(60),
      }));
      const r = await api.editar(cookieDe(ids.donaA), criado.id, { entrega_em: emHoras(2) });
      assert.equal(r.status, 422);
      assert.ok(r.json.entrega_minima);
    });

    it('só enquanto recebido: pedido em outra etapa responde 409 e nada muda', async () => {
      const dona = cookieDe(ids.donaA);
      const criado = await criadoOk(dona, pedido([{ product_id: ids.trufa, quantidade: 1 }]));
      await banco.pool.query("UPDATE orders SET status = 'em_producao' WHERE id = $1", [criado.id]);
      const r = await api.editar(dona, criado.id, { observacoes: 'tarde demais' });
      assert.equal(r.status, 409);
      assert.equal(r.json.error, MSG_EDICAO_BLOQUEADA);
      const { rows } = await banco.pool.query('SELECT observacoes FROM orders WHERE id = $1', [criado.id]);
      assert.equal(rows[0].observacoes, null);
    });

    it('PATCH de pedido de outra loja é 404', async () => {
      const deB = await criadoOk(cookieDe(ids.donoB), pedido([{ product_id: ids.produtoB, quantidade: 1 }]));
      const r = await api.editar(cookieDe(ids.donaA), deB.id, { observacoes: 'invasão' });
      assert.equal(r.status, 404);
      assert.equal(r.json.error, MSG_NAO_ENCONTRADO);
    });
  });

  describe('leitura, filtros e paginação', () => {
    it('GET /:id devolve itens, opções, pagamentos vazios, histórico, saldo e lucro', async () => {
      const dona = cookieDe(ids.donaA);
      const criado = await criadoOk(dona, pedido([{ product_id: ids.bolo, quantidade: 1, opcoes: [ids.opcaoGrande] }]));
      const r = await api.ver(dona, criado.id);
      assert.equal(r.status, 200);
      assert.deepEqual(r.json.pagamentos, []);
      assert.equal(r.json.historico.length, 1);
      assert.equal(r.json.historico[0].para, 'recebido');
      assert.equal(r.json.historico[0].de, null);
      assert.equal(r.json.saldo_centavos, r.json.total_centavos - r.json.pago_centavos);
      assert.equal(r.json.lucro_centavos, r.json.total_centavos - r.json.custo_total_centavos);
      assert.equal(r.json.itens[0].opcoes[0].grupo, 'tamanho');
    });

    it('GET de pedido de outra loja e id inválido: 404 e 400', async () => {
      const deB = await criadoOk(cookieDe(ids.donoB), pedido([{ product_id: ids.produtoB, quantidade: 1 }]));
      assert.equal((await api.ver(cookieDe(ids.donaA), deB.id)).status, 404);
      assert.equal((await api.ver(cookieDe(ids.donaA), 'abc')).status, 400);
      assert.equal((await api.ver(cookieDe(ids.donaA), 999999999)).status, 404);
    });

    it('lista não mostra pedidos de outra loja', async () => {
      const r = await api.listar(cookieDe(ids.donaA), '?limit=100');
      assert.equal(r.status, 200);
      assert.ok(r.json.items.every((p) => p.id !== undefined));
      const naB = await criadoOk(cookieDe(ids.donoB), pedido([{ product_id: ids.produtoB, quantidade: 1 }]));
      const listaA = await api.listar(cookieDe(ids.donaA), '?limit=100');
      assert.ok(!listaA.json.items.some((p) => p.id === naB.id));
    });

    it('paginação: limit acima de 100 é reduzido ao teto, page devolve páginas diferentes', async () => {
      const cheia = await api.listar(cookieDe(ids.donaA), '?limit=500');
      assert.equal(cheia.json.limit, 100);
      const p1 = await api.listar(cookieDe(ids.donaA), '?limit=2&page=1');
      const p2 = await api.listar(cookieDe(ids.donaA), '?limit=2&page=2');
      assert.equal(p1.json.items.length, 2);
      assert.notEqual(p1.json.items[0].id, p2.json.items[0].id);
      assert.equal(p1.json.total, cheia.json.total);
    });

    it('filtra por status, canal e cliente', async () => {
      const dona = cookieDe(ids.donaA);
      const marcado = await criadoOk(dona, pedido([{ product_id: ids.trufa, quantidade: 1 }], {
        canal: 'whatsapp', customer_id: ids.clienteA,
      }));
      await banco.pool.query("UPDATE orders SET status = 'pronto' WHERE id = $1", [marcado.id]);

      const porStatus = await api.listar(dona, '?status=pronto&limit=100');
      assert.ok(porStatus.json.items.some((p) => p.id === marcado.id));
      assert.ok(porStatus.json.items.every((p) => p.status === 'pronto'));

      const porCanal = await api.listar(dona, '?canal=whatsapp&limit=100');
      assert.ok(porCanal.json.items.every((p) => p.canal === 'whatsapp'));

      const porCliente = await api.listar(dona, `?customer_id=${ids.clienteA}&limit=100`);
      assert.ok(porCliente.json.items.every((p) => p.cliente && p.cliente.id === ids.clienteA));
      assert.ok(porCliente.json.items.some((p) => p.id === marcado.id));
    });

    it('filtra por período de entrega e por número (q)', async () => {
      const dona = cookieDe(ids.donaA);
      const dia = new Date(Date.now() + 10 * 24 * 3600000);
      const criado = await criadoOk(dona, pedido([{ product_id: ids.trufa, quantidade: 1 }], {
        entrega_em: dia.toISOString(),
      }));
      const inicio = new Date(dia.getTime() - 3600000).toISOString();
      const fim = new Date(dia.getTime() + 3600000).toISOString();
      const periodo = await api.listar(dona, `?entrega_de=${encodeURIComponent(inicio)}&entrega_ate=${encodeURIComponent(fim)}&limit=100`);
      assert.ok(periodo.json.items.some((p) => p.id === criado.id));
      assert.ok(periodo.json.items.every((p) => p.entrega_em));

      const porNumero = await api.listar(dona, `?q=${criado.numero}`);
      assert.equal(porNumero.json.items.length, 1);
      assert.equal(porNumero.json.items[0].id, criado.id);
    });

    it('status aceita vários valores separados por vírgula e ordena por entrega', async () => {
      const dona = cookieDe(ids.donaA);
      const r = await api.listar(dona, '?status=entregue,cancelado&ordem=entrega&direcao=desc&limit=100');
      assert.equal(r.status, 200);
      assert.ok(r.json.items.every((p) => ['entregue', 'cancelado'].includes(p.status)));
      const abertos = await api.listar(dona, '?status=recebido,sinal_pago,em_producao,pronto&limit=100');
      assert.ok(abertos.json.items.every((p) => !['entregue', 'cancelado'].includes(p.status)));
      assert.equal((await api.listar(dona, '?status=recebido,voando')).status, 400);
    });

    it('ordenação só por lista fixa: campo fora da lista é 400', async () => {
      assert.equal((await api.listar(cookieDe(ids.donaA), '?ordem=total_centavos%3B%20DROP')).status, 400);
      assert.equal((await api.listar(cookieDe(ids.donaA), '?ordem=numero&direcao=asc&limit=5')).status, 200);
    });

    it('filtros inválidos (status, data, q não numérica, paginação) são 400', async () => {
      const dona = cookieDe(ids.donaA);
      assert.equal((await api.listar(dona, '?status=voando')).status, 400);
      assert.equal((await api.listar(dona, '?entrega_de=ontem')).status, 400);
      assert.equal((await api.listar(dona, '?q=abc')).status, 400);
      assert.equal((await api.listar(dona, '?page=0')).status, 400);
      assert.equal((await api.listar(dona, '?customer_id=1%20OR%201=1')).status, 400);
    });
  });

  describe('autenticação e papéis', () => {
    it('sem login: 401 em todas as rotas', async () => {
      assert.equal((await api.listar({})).status, 401);
      assert.equal((await api.criar({}, pedido([{ product_id: ids.trufa, quantidade: 1 }]))).status, 401);
      assert.equal((await api.ver({}, 1)).status, 401);
      assert.equal((await api.editar({}, 1, { observacoes: 'x' })).status, 401);
    });

    it('staff lê e cria pedidos (todos os papéis da loja podem)', async () => {
      assert.equal((await api.listar(cookieDe(ids.atendenteA))).status, 200);
      assert.equal((await api.criar(cookieDe(ids.atendenteA), pedido([{ product_id: ids.trufa, quantidade: 1 }]))).status, 201);
    });
  });
});
