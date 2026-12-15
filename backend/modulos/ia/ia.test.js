'use strict';
/**
 * Testes do módulo de IA (/api/ia):
 *  - Parser local determinístico para os 4 tipos (insumo, receita, sabor, gasto) em PT-BR;
 *  - Modo Gemini via fetchImpl mockado, sanitização estrita e fallback explícito;
 *  - Rotas HTTP reais montadas por backend/index.js: autenticação (401), papéis (403/200),
 *    validação (400), isolamento multi-tenant entre duas lojas e limite de requisições (429).
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const cookieParser = require('cookie-parser');
const {
  LIMITE_ALTO,
  criarBanco,
  subir,
  chamar,
  criarOrganizacao,
  criarUsuario,
} = require('../../tests/tenant/ambiente');
const { criarApp } = require('../../index');
const { emitirAccess } = require('../../utils/tokens');
const servico = require('./servico');
const { criarRotasIa } = require('./rotas');

const AGORA_FIXO = new Date('2026-12-10T15:00:00Z'); // 2026-12-10 12:00 em America/Sao_Paulo

/** Executa `fn` com variáveis GEMINI temporárias e restaura o ambiente no fim. */
async function comEnvGemini({ apiKey, modelo }, fn) {
  const antigaChave = process.env.GEMINI_API_KEY;
  const antigoModelo = process.env.GEMINI_MODEL;
  if (apiKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = apiKey;
  if (modelo === undefined) delete process.env.GEMINI_MODEL;
  else process.env.GEMINI_MODEL = modelo;
  try {
    return await fn();
  } finally {
    if (antigaChave === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = antigaChave;
    if (antigoModelo === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = antigoModelo;
  }
}

/** Pool falso em memória para testes unitários do serviço sem depender de rede ou Postgres. */
function criarPoolMock({ insumos = [], receitas = [] } = {}) {
  return {
    async query(sql) {
      if (sql.includes('FROM ingredients')) return { rows: insumos };
      if (sql.includes('FROM recipes')) return { rows: receitas };
      return { rows: [] };
    },
  };
}

function respostaGeminiOk(objetoJson, { comMarkdown = false } = {}) {
  const texto = comMarkdown
    ? `\`\`\`json\n${JSON.stringify(objetoJson)}\n\`\`\``
    : JSON.stringify(objetoJson);
  return {
    ok: true,
    status: 200,
    async json() {
      return {
        candidates: [{ content: { parts: [{ text: texto }] } }],
      };
    },
  };
}

// ===========================================================================
// 1. Parser local — insumo
// ===========================================================================

describe('ia: parser local — insumo', () => {
  it('extrai ingrediente com peso em g, preço com R$ e alérgeno leite', () => {
    const s = servico.parsearInsumoLocal('Leite condensado 395g R$ 6,90');
    assert.deepEqual(s, {
      nome: 'Leite condensado',
      tipo: 'ingrediente',
      quantidade_embalagem: 395,
      unidade: 'g',
      preco_centavos: 690,
      estoque_inicial: null,
      alergenos: ['leite'],
    });
  });

  it('extrai preço decimal com ponto e estoque inicial ("tenho 3")', () => {
    const s = servico.parsearInsumoLocal('Leite condensado Moça 395g 6.90, tenho 3');
    assert.equal(s.nome, 'Leite condensado Moça');
    assert.equal(s.tipo, 'ingrediente');
    assert.equal(s.quantidade_embalagem, 395);
    assert.equal(s.unidade, 'g');
    assert.equal(s.preco_centavos, 690);
    assert.equal(s.estoque_inicial, 3);
    assert.deepEqual(s.alergenos, ['leite']);
  });

  it('extrai volume em L, preço "por 5,49" e estoque "comprei 6"', () => {
    const s = servico.parsearInsumoLocal('Leite integral 1L por 5,49 comprei 6');
    assert.equal(s.nome, 'Leite integral');
    assert.equal(s.tipo, 'ingrediente');
    assert.equal(s.quantidade_embalagem, 1);
    assert.equal(s.unidade, 'L');
    assert.equal(s.preco_centavos, 549);
    assert.equal(s.estoque_inicial, 6);
  });

  it('não confunde "comprei 500g" com estoque inicial 500 e detecta trigo/glúten', () => {
    const s = servico.parsearInsumoLocal('Comprei 500g de farinha de trigo por 4,50');
    assert.equal(s.nome, 'Farinha de trigo');
    assert.equal(s.tipo, 'ingrediente');
    assert.equal(s.quantidade_embalagem, 500);
    assert.equal(s.unidade, 'g');
    assert.equal(s.preco_centavos, 450);
    assert.equal(s.estoque_inicial, null);
    assert.deepEqual(s.alergenos, ['trigo', 'gluten']);
  });

  it('não marca alérgeno leite em leite de coco', () => {
    const s = servico.parsearInsumoLocal('Leite de coco 500ml por 8 reais');
    assert.equal(s.nome, 'Leite de coco');
    assert.equal(s.quantidade_embalagem, 500);
    assert.equal(s.unidade, 'ml');
    assert.equal(s.preco_centavos, 800);
    assert.deepEqual(s.alergenos, []);
  });

  it('classifica embalagens corretamente (saquinho, pote descartável, palito caixa com 20)', () => {
    const saquinho = servico.parsearInsumoLocal('Saquinho de dindin 5x23 100 un R$ 4,50');
    assert.equal(saquinho.nome, 'Saquinho de dindin 5x23');
    assert.equal(saquinho.tipo, 'embalagem');
    assert.equal(saquinho.quantidade_embalagem, 100);
    assert.equal(saquinho.unidade, 'un');
    assert.equal(saquinho.preco_centavos, 450);
    assert.deepEqual(saquinho.alergenos, []);

    const poteDesc = servico.parsearInsumoLocal('Pote descartável 250ml caixa com 50 por 28 reais');
    assert.equal(poteDesc.tipo, 'embalagem');
    assert.equal(poteDesc.quantidade_embalagem, 50);
    assert.equal(poteDesc.unidade, 'un');
    assert.equal(poteDesc.preco_centavos, 2800);
    assert.equal(poteDesc.estoque_inicial, null);

    const palito = servico.parsearInsumoLocal('Palito de picolé caixa com 20 por 12 reais, comprei 5');
    assert.equal(palito.nome, 'Palito de picolé');
    assert.equal(palito.tipo, 'embalagem');
    assert.equal(palito.quantidade_embalagem, 20);
    assert.equal(palito.unidade, 'un');
    assert.equal(palito.preco_centavos, 1200);
    assert.equal(palito.estoque_inicial, 5);
  });

  it('classifica utensílios corretamente (forma, espátula, saco de confeitar)', () => {
    const forma = servico.parsearInsumoLocal('Forma de silicone para trufa por 25 reais, comprei 2');
    assert.equal(forma.nome, 'Forma de silicone para trufa');
    assert.equal(forma.tipo, 'utensilio');
    assert.equal(forma.quantidade_embalagem, 1);
    assert.equal(forma.unidade, 'un');
    assert.equal(forma.preco_centavos, 2500);
    assert.equal(forma.estoque_inicial, 2);

    const espatula = servico.parsearInsumoLocal('Espátula de silicone R$ 15,90');
    assert.equal(espatula.nome, 'Espátula de silicone');
    assert.equal(espatula.tipo, 'utensilio');
    assert.equal(espatula.preco_centavos, 1590);

    const saco = servico.parsearInsumoLocal('Saco de confeitar descartável 50 un R$ 22');
    assert.equal(saco.tipo, 'utensilio');
    assert.equal(saco.quantidade_embalagem, 50);
    assert.equal(saco.unidade, 'un');
    assert.equal(saco.preco_centavos, 2200);
  });
});

// ===========================================================================
// 2. Parser local — receita
// ===========================================================================

describe('ia: parser local — receita', () => {
  const despensa = [
    { id: 10, nome: 'Leite integral', unidade_base: 'ml' },
    { id: 11, nome: 'Leite Condensado Moça', unidade_base: 'g' },
    { id: 12, nome: 'Leite em pó Ninho', unidade_base: 'g' },
    { id: 13, nome: 'Creme de Leite', unidade_base: 'g' },
  ];

  it('extrai nome, categoria, rendimento, tempo e casa itens com a despensa sem acentos/case', () => {
    const texto = 'Dindin de Ninho com Nutella, rende 15 unidades, 40 min. '
      + 'Ingredientes: 1L leite, 395g leite condensado, 100g leite ninho, 200g creme de leite, 150g nutella';
    const s = servico.parsearReceitaLocal(texto, despensa);

    assert.equal(s.nome, 'Dindin de Ninho com Nutella');
    assert.equal(s.categoria, 'Dindins — Especiais');
    assert.equal(s.rendimento_unidades, 15);
    assert.equal(s.tempo_minutos, 40);
    assert.equal(s.itens.length, 5);

    assert.deepEqual(s.itens[0], {
      nome: 'Leite', quantidade: 1, unidade: 'L', ingredient_id: 10, ingredient_nome: 'Leite integral',
    });
    assert.deepEqual(s.itens[1], {
      nome: 'Leite condensado', quantidade: 395, unidade: 'g', ingredient_id: 11, ingredient_nome: 'Leite Condensado Moça',
    });
    assert.deepEqual(s.itens[2], {
      nome: 'Leite ninho', quantidade: 100, unidade: 'g', ingredient_id: 12, ingredient_nome: 'Leite em pó Ninho',
    });
    assert.deepEqual(s.itens[3], {
      nome: 'Creme de leite', quantidade: 200, unidade: 'g', ingredient_id: 13, ingredient_nome: 'Creme de Leite',
    });
    assert.deepEqual(s.itens[4], {
      nome: 'Nutella', quantidade: 150, unidade: 'g', ingredient_id: null, ingredient_nome: null,
    });
  });

  it('preserva vírgula decimal nos itens e interpreta 1 hora / 1h30', () => {
    const bolo = servico.parsearReceitaLocal(
      'Bolo de cenoura rende 12 fatias 1 hora: 1,5kg cenoura, 3 ovos, 250g farinha de trigo',
      []
    );
    assert.equal(bolo.nome, 'Bolo de cenoura');
    assert.equal(bolo.categoria, 'Bolos e bolos de pote');
    assert.equal(bolo.rendimento_unidades, 12);
    assert.equal(bolo.tempo_minutos, 60);
    assert.equal(bolo.itens.length, 3);
    assert.equal(bolo.itens[0].quantidade, 1.5);
    assert.equal(bolo.itens[0].unidade, 'kg');
    assert.equal(bolo.itens[1].quantidade, 3);
    assert.equal(bolo.itens[1].unidade, 'un');
    assert.equal(bolo.itens[2].quantidade, 250);
    assert.equal(bolo.itens[2].unidade, 'g');

    const trufa = servico.parsearReceitaLocal('Trufa de maracujá 20 unidades 1h30: 500g chocolate', []);
    assert.equal(trufa.categoria, 'Trufas e bombons');
    assert.equal(trufa.rendimento_unidades, 20);
    assert.equal(trufa.tempo_minutos, 90);
  });

  it('classifica categorias oficiais e evita falso positivo de unidade incompatível no casamento', () => {
    assert.equal(servico.parsearReceitaLocal('Dindin tradicional de coco: 1L leite', []).categoria, 'Dindins — Tradicionais');
    assert.equal(servico.parsearReceitaLocal('Dindin esquimó de chocolate: 1L leite', []).categoria, 'Dindins — Esquimós');
    assert.equal(servico.parsearReceitaLocal('Sorvete de creme: 1L leite', []).categoria, 'Sorvetes e outros');
    assert.equal(servico.parsearReceitaLocal('Brigadeiro de festa: 395g leite condensado', []).categoria, 'Outros');

    // Com apenas "Leite condensado" (g) na despensa, "1L leite" (ml) NÃO pode casar por engano.
    const soCondensado = [{ id: 11, nome: 'Leite condensado', unidade_base: 'g' }];
    const r = servico.parsearReceitaLocal('Dindin de coco: 1L leite, 395g leite condensado', soCondensado);
    assert.equal(r.itens[0].ingredient_id, null);
    assert.equal(r.itens[1].ingredient_id, 11);
  });
});

// ===========================================================================
// 3. Parser local — sabor
// ===========================================================================

describe('ia: parser local — sabor', () => {
  it('extrai nome, categoria, preços WhatsApp e 99Food e descrição curta', () => {
    const s = servico.parsearSaborLocal(
      'Dindin de Ninho com Nutella, 8 reais no whats e 11 na 99, super cremoso com Nutella pura',
      []
    );
    assert.equal(s.nome, 'Dindin de Ninho com Nutella');
    assert.equal(s.categoria, 'Dindins — Especiais');
    assert.equal(s.preco_whatsapp_centavos, 800);
    assert.equal(s.preco_99_centavos, 1100);
    assert.equal(s.descricao, 'Super cremoso com Nutella pura');
    assert.equal(s.receita_id, null);
  });

  it('aceita ordem invertida de canais e valores com centavos', () => {
    const s = servico.parsearSaborLocal(
      'Dindin tradicional de morango: R$ 9,50 na 99food e R$ 6,50 no whatsapp',
      []
    );
    assert.equal(s.nome, 'Dindin tradicional de morango');
    assert.equal(s.categoria, 'Dindins — Tradicionais');
    assert.equal(s.preco_whatsapp_centavos, 650);
    assert.equal(s.preco_99_centavos, 950);
  });

  it('usa preço único no WhatsApp e casa receita da loja sem diferenciar acento', () => {
    const receitas = [{ id: 7, nome: 'Trufa de Maracujá', categoria: 'Trufas e bombons' }];
    const s = servico.parsearSaborLocal('Trufa de maracuja R$ 5,00', receitas);
    assert.equal(s.nome, 'Trufa de maracuja');
    assert.equal(s.categoria, 'Trufas e bombons');
    assert.equal(s.preco_whatsapp_centavos, 500);
    assert.equal(s.preco_99_centavos, null);
    assert.equal(s.receita_id, 7);
    assert.equal(s.receita_nome, 'Trufa de Maracujá');
  });
});

// ===========================================================================
// 4. Parser local — gasto
// ===========================================================================

describe('ia: parser local — gasto', () => {
  it('extrai data relativa ("ontem", "hoje"), dd/mm, dd/mm/aaaa e padrão hoje em TZ=UTC', () => {
    const ontem = servico.parsearGastoLocal('Comprei botijão de gás ontem por R$ 115,00', AGORA_FIXO);
    assert.deepEqual(ontem, {
      descricao: 'Botijão de gás',
      valor_centavos: 11500,
      data: '2026-12-09',
      categoria: 'Gás, luz e água',
    });

    const ddmm = servico.parsearGastoLocal('Conta de luz R$ 280,50 dia 05/12', AGORA_FIXO);
    assert.deepEqual(ddmm, {
      descricao: 'Conta de luz',
      valor_centavos: 28050,
      data: '2026-12-05',
      categoria: 'Gás, luz e água',
    });

    const completa = servico.parsearGastoLocal('Aluguel do espaço 1.200 reais em 01/11/2026', AGORA_FIXO);
    assert.deepEqual(completa, {
      descricao: 'Aluguel do espaço',
      valor_centavos: 120000,
      data: '2026-11-01',
      categoria: 'Aluguel',
    });

    const hoje = servico.parsearGastoLocal('Impulsionamento no Instagram R$ 50 hoje', AGORA_FIXO);
    assert.equal(hoje.data, '2026-12-10');
    assert.equal(hoje.valor_centavos, 5000);
    assert.equal(hoje.categoria, 'Divulgação');

    const semData = servico.parsearGastoLocal('Saquinhos e adesivos 45,90', AGORA_FIXO);
    assert.equal(semData.data, '2026-12-10');
    assert.equal(semData.valor_centavos, 4590);
    assert.equal(semData.categoria, 'Embalagem');

    const dataInvalida = servico.parsearGastoLocal('Conserto do freezer 200 reais dia 31/02', AGORA_FIXO);
    assert.equal(dataInvalida.data, '2026-12-10');
    assert.equal(dataInvalida.valor_centavos, 20000);
    assert.equal(dataInvalida.categoria, 'Outros');
  });

  it('classifica categorias Utensílios e Insumos corretamente', () => {
    const utensilio = servico.parsearGastoLocal('Batedeira planetária por 450', AGORA_FIXO);
    assert.equal(utensilio.categoria, 'Utensílios');
    assert.equal(utensilio.valor_centavos, 45000);

    const insumo = servico.parsearGastoLocal('Compra de leite condensado no atacadão R$ 189,40', AGORA_FIXO);
    assert.equal(insumo.categoria, 'Insumos');
    assert.equal(insumo.valor_centavos, 18940);
  });
});

// ===========================================================================
// 5. Modo Gemini, sanitização e fallback explícito (sem rede)
// ===========================================================================

describe('ia: modo Gemini, sanitização e fallback explícito', () => {
  it('obterStatus informa provedor e modelo e nunca expõe GEMINI_API_KEY', async () => {
    await comEnvGemini({ apiKey: undefined, modelo: undefined }, () => {
      assert.deepEqual(servico.obterStatus(), {
        provedor: 'local',
        configurado: false,
        voz: false,
        modelo: 'local',
      });
    });

    await comEnvGemini({ apiKey: 'chave-ficticia-nao-vazar', modelo: undefined }, () => {
      const status = servico.obterStatus();
      assert.deepEqual(status, {
        provedor: 'gemini',
        configurado: true,
        modelo: 'gemini-3.5-flash-lite',
        voz: true,
      });
      assert.equal(JSON.stringify(status).includes('chave-ficticia'), false);
    });

    // Modelo com caracteres inválidos cai no padrão seguro.
    await comEnvGemini({ apiKey: 'chave-ficticia', modelo: '../hack?x=1' }, () => {
      assert.equal(servico.obterStatus().modelo, 'gemini-3.5-flash-lite');
    });
  });

  it('sem GEMINI_API_KEY usa modo local com aviso explícito e não chama fetch', async () => {
    let chamouFetch = false;
    await comEnvGemini({ apiKey: undefined, modelo: undefined }, async () => {
      const res = await servico.preencher(
        criarPoolMock(),
        1,
        { tipo: 'insumo', texto: 'Leite condensado 395g R$ 6,90' },
        {
          fetchImpl: async () => {
            chamouFetch = true;
            throw new Error('não deveria chamar rede');
          },
          agora: AGORA_FIXO,
        }
      );
      assert.equal(chamouFetch, false);
      assert.equal(res.modo, 'local');
      assert.equal(res.aviso, servico.AVISO_LOCAL);
      assert.equal(res.sugestao.preco_centavos, 690);
    });
  });

  it('com GEMINI_API_KEY envia chave apenas no header x-goog-api-key e sanitiza a resposta', async () => {
    const pool = criarPoolMock({
      insumos: [
        { id: 10, nome: 'Leite integral', unidade_base: 'ml' },
        { id: 11, nome: 'Leite condensado', unidade_base: 'g' },
      ],
    });
    let chamada = null;

    await comEnvGemini({ apiKey: 'chave-ficticia-header', modelo: 'gemini-2.5-flash-lite' }, async () => {
      const res = await servico.preencher(
        pool,
        1,
        { tipo: 'receita', texto: 'Dindin gourmet de ninho rende 15, 40 min, 1L leite, 395g leite condensado' },
        {
          agora: AGORA_FIXO,
          fetchImpl: async (url, init) => {
            chamada = { url, init };
            return respostaGeminiOk(
              {
                nome: 'Dindin de Ninho',
                categoria: 'Dindin Gourmet', // apelido -> normaliza para categoria oficial
                rendimento_unidades: 15,
                tempo_minutos: 40,
                itens: [
                  { nome: 'Leite', quantidade: 1, unidade: 'L', ingredient_id: 99999 }, // ID de outra loja -> bloqueado e recasado!
                  { nome: 'Leite condensado', quantidade: 395, unidade: 'g', ingredient_id: 11 },
                  { nome: 'Item inválido', quantidade: 5, unidade: 'colheres', ingredient_id: null }, // unidade fora da lista -> descartado!
                ],
              },
              { comMarkdown: true }
            );
          },
        }
      );

      assert.ok(chamada);
      assert.equal(
        chamada.url,
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent'
      );
      assert.equal(chamada.url.includes('chave-ficticia-header'), false);
      assert.equal(chamada.init.headers['x-goog-api-key'], 'chave-ficticia-header');
      const bodyEnviado = JSON.parse(chamada.init.body);
      assert.deepEqual(bodyEnviado.generationConfig, {
        responseMimeType: 'application/json',
        temperature: 0.2,
      });

      assert.equal(res.modo, 'gemini');
      assert.equal(res.aviso, null);
      assert.equal(res.sugestao.nome, 'Dindin de Ninho');
      assert.equal(res.sugestao.categoria, 'Dindins — Especiais');
      assert.equal(res.sugestao.itens.length, 2);
      // ID alucinado 99999 foi bloqueado e substituído pelo insumo real da loja (id 10).
      assert.equal(res.sugestao.itens[0].ingredient_id, 10);
      assert.equal(res.sugestao.itens[1].ingredient_id, 11);
    });
  });

  it('sanitização recusa float em centavos, alérgeno desconhecido, unidade inválida e data inválida', () => {
    const insumo = servico.sanitizarSugestaoGemini('insumo', {
      nome: 'Leite condensado',
      tipo: 'desconhecido',
      quantidade_embalagem: 395,
      unidade: 'tonelada',
      preco_centavos: 6.9, // float proibido
      estoque_inicial: 3,
      alergenos: ['leite', 'peixe', 'LEITE'],
    });
    assert.equal(insumo.tipo, 'ingrediente');
    assert.equal(insumo.unidade, 'un');
    assert.equal(insumo.preco_centavos, null);
    assert.deepEqual(insumo.alergenos, ['leite']);

    const gasto = servico.sanitizarSugestaoGemini(
      'gasto',
      {
        descricao: 'Gás da cozinha',
        valor_centavos: 115.5, // float proibido
        data: '2026-02-31', // data inválida
        categoria: 'Ingredientes',
      },
      {},
      AGORA_FIXO
    );
    assert.equal(gasto.valor_centavos, null);
    assert.equal(gasto.data, '2026-12-10');
    assert.equal(gasto.categoria, 'Insumos');
  });

  it('faz fallback explícito para o assistente local quando Gemini falha (HTTP 500, rede ou JSON inválido)', async () => {
    const cenarios = [
      {
        rotulo: 'HTTP 500',
        fetchImpl: async () => ({ ok: false, status: 500, async json() { return {}; } }),
      },
      {
        rotulo: 'erro de rede',
        fetchImpl: async () => { throw new Error('falha de rede simulada'); },
      },
      {
        rotulo: 'JSON malformado',
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          async json() {
            return { candidates: [{ content: { parts: [{ text: '{ quebrado' }] } }] };
          },
        }),
      },
      {
        rotulo: 'JSON sem nome obrigatório',
        fetchImpl: async () => respostaGeminiOk({ preco_centavos: 690 }),
      },
    ];

    await comEnvGemini({ apiKey: 'chave-ficticia-fallback', modelo: undefined }, async () => {
      for (const cenario of cenarios) {
        const res = await servico.preencher(
          criarPoolMock(),
          1,
          { tipo: 'insumo', texto: 'Leite condensado 395g R$ 6,90' },
          { fetchImpl: cenario.fetchImpl, agora: AGORA_FIXO }
        );
        assert.equal(res.modo, 'local', `cenário ${cenario.rotulo} deveria cair para modo local`);
        assert.equal(res.aviso, servico.AVISO_FALLBACK_GEMINI, `cenário ${cenario.rotulo} deve avisar fallback`);
        assert.equal(res.sugestao.nome, 'Leite condensado');
        assert.equal(res.sugestao.preco_centavos, 690);
      }
    });
  });
});

// ===========================================================================
// 6. Rotas HTTP /api/ia — autenticação, papéis, validação, isolamento e 429
// ===========================================================================

describe('ia: rotas HTTP /api/ia', () => {
  const ids = {};
  let banco;
  let base;
  let fechar;
  const servidoresExtras = [];

  function cookieDe(id) {
    return { ladoces_access: emitirAccess({ id }) };
  }

  async function subirRotasIsoladas(opcoes) {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/ia', criarRotasIa(opcoes));
    app.use((_erro, _req, res, _next) => res.status(500).json({ error: 'Erro interno' }));
    const srv = await subir(app);
    servidoresExtras.push(srv);
    return srv.base;
  }

  before(async () => {
    banco = await criarBanco('ia');
    const { pool } = banco;

    ids.orgA = await criarOrganizacao(pool, { nome: 'La Truffa A', slug: 'la-truffa-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Doces B', slug: 'doces-b-ia' });
    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@ia-a.test', papel: 'owner', nome: 'Dona A' });
    ids.gerenteA = await criarUsuario(pool, { org: ids.orgA, email: 'gerente@ia-a.test', papel: 'manager', nome: 'Gerente A' });
    ids.staffA = await criarUsuario(pool, { org: ids.orgA, email: 'staff@ia-a.test', papel: 'staff', nome: 'Staff A' });
    ids.donoB = await criarUsuario(pool, { org: ids.orgB, email: 'dono@ia-b.test', papel: 'owner', nome: 'Dono B' });

    const rIngA = await pool.query(
      `INSERT INTO ingredients (organization_id, nome, unidade_base, tamanho_embalagem_base, preco_embalagem_centavos)
       VALUES ($1, 'Leite condensado', 'g', 395, 690) RETURNING id`,
      [ids.orgA]
    );
    ids.ingA = Number(rIngA.rows[0].id);

    const rIngB = await pool.query(
      `INSERT INTO ingredients (organization_id, nome, unidade_base, tamanho_embalagem_base, preco_embalagem_centavos)
       VALUES ($1, 'Pistache siciliano', 'g', 500, 8900) RETURNING id`,
      [ids.orgB]
    );
    ids.ingB = Number(rIngB.rows[0].id);

    const rRecA = await pool.query(
      `INSERT INTO recipes (organization_id, nome, rendimento_unidades, categoria)
       VALUES ($1, 'Dindin de Ninho', 15, 'Dindins — Especiais') RETURNING id`,
      [ids.orgA]
    );
    ids.recA = Number(rRecA.rows[0].id);

    const rRecB = await pool.query(
      `INSERT INTO recipes (organization_id, nome, rendimento_unidades, categoria)
       VALUES ($1, 'Dindin de Pistache', 15, 'Dindins — Especiais') RETURNING id`,
      [ids.orgB]
    );
    ids.recB = Number(rRecB.rows[0].id);

    const app = criarApp({ pool, limites: { ...LIMITE_ALTO, iaMax: 100 } });
    ({ base, fechar } = await subir(app));
  });

  after(async () => {
    for (const srv of servidoresExtras) await srv.fechar();
    if (fechar) await fechar();
    if (banco) await banco.derrubar();
  });

  it('rejeita usuário deslogado (401) e papel staff (403) em /status e /preencher', async () => {
    assert.equal((await chamar(base, 'GET', '/api/ia/status')).status, 401);
    assert.equal((await chamar(base, 'POST', '/api/ia/preencher', { corpo: { tipo: 'insumo', texto: 'Leite 1L' } })).status, 401);

    assert.equal((await chamar(base, 'GET', '/api/ia/status', { cookies: cookieDe(ids.staffA) })).status, 403);
    assert.equal(
      (await chamar(base, 'POST', '/api/ia/preencher', {
        cookies: cookieDe(ids.staffA),
        corpo: { tipo: 'insumo', texto: 'Leite 1L R$ 5,50' },
      })).status,
      403
    );
  });

  it('owner e manager acessam GET /api/ia/status sem vazar GEMINI_API_KEY', async () => {
    await comEnvGemini({ apiKey: undefined, modelo: undefined }, async () => {
      const rOwner = await chamar(base, 'GET', '/api/ia/status', { cookies: cookieDe(ids.donaA) });
      assert.equal(rOwner.status, 200);
      assert.deepEqual(rOwner.json, { provedor: 'local', configurado: false, modelo: 'local', voz: false });

      const rManager = await chamar(base, 'GET', '/api/ia/status', { cookies: cookieDe(ids.gerenteA) });
      assert.equal(rManager.status, 200);
      assert.equal(rManager.json.provedor, 'local');
    });

    await comEnvGemini({ apiKey: 'segredo-ficticio-status', modelo: undefined }, async () => {
      const r = await chamar(base, 'GET', '/api/ia/status', { cookies: cookieDe(ids.donaA) });
      assert.equal(r.status, 200);
      assert.deepEqual(r.json, { provedor: 'gemini', configurado: true, modelo: 'gemini-3.5-flash-lite', voz: true });
      assert.equal(r.texto.includes('segredo-ficticio-status'), false);
    });
  });

  it('valida corpo de POST /api/ia/preencher retornando 400 para entradas inválidas', async () => {
    const invalidos = [
      {},
      { tipo: 'pedido', texto: 'Dindin 10 un' },
      { tipo: 'insumo' },
      { tipo: 'insumo', texto: 12345 },
      { tipo: 'insumo', texto: 'a' },
      { tipo: 'insumo', texto: '   ' },
      { tipo: 'insumo', texto: 'x'.repeat(1001) },
      ['insumo', 'Leite 1L'],
    ];

    for (const corpo of invalidos) {
      const r = await chamar(base, 'POST', '/api/ia/preencher', {
        cookies: cookieDe(ids.donaA),
        corpo,
      });
      assert.equal(r.status, 400, `deveria retornar 400 para ${JSON.stringify(corpo)}`);
      assert.equal(typeof r.json.error, 'string');
    }
  });

  it('owner e manager preenchem os 4 tipos com sucesso e com isolamento entre lojas', async () => {
    await comEnvGemini({ apiKey: undefined, modelo: undefined }, async () => {
      // Dona A tenta incluir organization_id da orgB no corpo (deve ser ignorado!)
      // e cita insumo da orgA + insumo exclusivo da orgB.
      const rReceita = await chamar(base, 'POST', '/api/ia/preencher', {
        cookies: cookieDe(ids.donaA),
        corpo: {
          tipo: 'receita',
          texto: 'Dindin de Pistache rende 12: 395g leite condensado, 100g pistache siciliano',
          organization_id: ids.orgB,
        },
      });
      assert.equal(rReceita.status, 200);
      assert.equal(rReceita.json.modo, 'local');
      assert.equal(rReceita.json.sugestao.itens.length, 2);
      assert.equal(rReceita.json.sugestao.itens[0].ingredient_id, ids.ingA);
      // Pistache siciliano pertence à orgB -> NÃO pode aparecer para orgA!
      assert.equal(rReceita.json.sugestao.itens[1].ingredient_id, null);

      // Dona A busca sabor com nome de receita da orgB -> receita_id deve ser null.
      const rSaborOutro = await chamar(base, 'POST', '/api/ia/preencher', {
        cookies: cookieDe(ids.donaA),
        corpo: { tipo: 'sabor', texto: 'Dindin de Pistache, 10 reais no whats e 13 na 99' },
      });
      assert.equal(rSaborOutro.status, 200);
      assert.equal(rSaborOutro.json.sugestao.receita_id, null);
      assert.equal(rSaborOutro.json.sugestao.preco_whatsapp_centavos, 1000);
      assert.equal(rSaborOutro.json.sugestao.preco_99_centavos, 1300);

      // Dona A busca sabor com receita própria -> casa receita_id da orgA.
      const rSaborProprio = await chamar(base, 'POST', '/api/ia/preencher', {
        cookies: cookieDe(ids.gerenteA),
        corpo: { tipo: 'sabor', texto: 'Dindin de Ninho 8 reais no whats' },
      });
      assert.equal(rSaborProprio.status, 200);
      assert.equal(rSaborProprio.json.sugestao.receita_id, ids.recA);

      // Dono B enxerga Pistache da orgB e NÃO enxerga Leite condensado da orgA.
      const rReceitaB = await chamar(base, 'POST', '/api/ia/preencher', {
        cookies: cookieDe(ids.donoB),
        corpo: { tipo: 'receita', texto: 'Dindin de Pistache: 395g leite condensado, 100g pistache siciliano' },
      });
      assert.equal(rReceitaB.status, 200);
      assert.equal(rReceitaB.json.sugestao.itens[0].ingredient_id, null);
      assert.equal(rReceitaB.json.sugestao.itens[1].ingredient_id, ids.ingB);

      // Insumo e gasto também funcionam via HTTP.
      const rInsumo = await chamar(base, 'POST', '/api/ia/preencher', {
        cookies: cookieDe(ids.donaA),
        corpo: { tipo: 'insumo', texto: 'Forma de silicone por 24 reais' },
      });
      assert.equal(rInsumo.status, 200);
      assert.equal(rInsumo.json.sugestao.tipo, 'utensilio');
      assert.equal(rInsumo.json.sugestao.preco_centavos, 2400);

      const rGasto = await chamar(base, 'POST', '/api/ia/preencher', {
        cookies: cookieDe(ids.donaA),
        corpo: { tipo: 'gasto', texto: 'Botijão de gás R$ 110,00' },
      });
      assert.equal(rGasto.status, 200);
      assert.equal(rGasto.json.sugestao.categoria, 'Gás, luz e água');
      assert.equal(rGasto.json.sugestao.valor_centavos, 11000);
    });
  });

  it('bloqueia ID de outra loja mesmo se Gemini retornar esse ID no JSON (HTTP + fetchImpl)', async () => {
    const baseGemini = await subirRotasIsoladas({
      pool: banco.pool,
      limites: { iaMax: 50 },
      fetchImpl: async () => respostaGeminiOk({
        nome: 'Dindin de Pistache',
        categoria: 'Dindins — Especiais',
        rendimento_unidades: 12,
        tempo_minutos: 30,
        itens: [
          { nome: 'Pistache siciliano', quantidade: 100, unidade: 'g', ingredient_id: ids.ingB },
        ],
      }),
    });

    await comEnvGemini({ apiKey: 'chave-ficticia-http', modelo: undefined }, async () => {
      const r = await chamar(baseGemini, 'POST', '/api/ia/preencher', {
        cookies: cookieDe(ids.donaA),
        corpo: { tipo: 'receita', texto: 'Dindin de Pistache 100g pistache siciliano' },
      });
      assert.equal(r.status, 200);
      assert.equal(r.json.modo, 'gemini');
      assert.equal(r.json.sugestao.itens[0].ingredient_id, null);
    });
  });

  it('aplica rate limit em POST /api/ia/preencher retornando 429 ao estourar', async () => {
    const baseLimitada = await subirRotasIsoladas({
      pool: banco.pool,
      limites: { iaMax: 2 },
    });

    await comEnvGemini({ apiKey: undefined, modelo: undefined }, async () => {
      const r1 = await chamar(baseLimitada, 'POST', '/api/ia/preencher', {
        cookies: cookieDe(ids.donaA),
        corpo: { tipo: 'gasto', texto: 'Gás R$ 100' },
      });
      const r2 = await chamar(baseLimitada, 'POST', '/api/ia/preencher', {
        cookies: cookieDe(ids.donaA),
        corpo: { tipo: 'gasto', texto: 'Luz R$ 200' },
      });
      const r3 = await chamar(baseLimitada, 'POST', '/api/ia/preencher', {
        cookies: cookieDe(ids.donaA),
        corpo: { tipo: 'gasto', texto: 'Água R$ 80' },
      });
      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 429);
      assert.equal(typeof r3.json.error, 'string');
    });
  });
});

// ===========================================================================
// Voz (POST /preencher-audio), tipo 'encomenda', status.voz e modelo padrão
// ===========================================================================

describe('ia: voz e encomenda', () => {
  const ids = {};
  let banco;
  const servidores = [];
  // Quarta-feira 2026-12-16 12:00 em America/Sao_Paulo.
  const AGORA_QUA = new Date('2026-12-16T15:00:00Z');
  const AUDIO = Buffer.from('bytes-de-audio-falsos');

  function cookieDe(id) {
    return { ladoces_access: emitirAccess({ id }) };
  }

  async function subirRotas(opcoes) {
    const app = express();
    app.use(express.json({ limit: '100kb' }));
    app.use(cookieParser());
    app.use('/api/ia', criarRotasIa(opcoes));
    app.use((_erro, _req, res, _next) => res.status(500).json({ error: 'Erro interno' }));
    const srv = await subir(app);
    servidores.push(srv);
    return srv.base;
  }

  async function postarAudio(base, tipo, { corpo = AUDIO, mime = 'audio/webm;codecs=opus', usuario = ids.donaA } = {}) {
    const res = await fetch(`${base}/api/ia/preencher-audio${tipo === undefined ? '' : `?tipo=${tipo}`}`, {
      method: 'POST',
      headers: {
        'content-type': mime,
        cookie: `ladoces_access=${emitirAccess({ id: usuario })}`,
      },
      body: corpo,
    });
    const texto = await res.text();
    let json = null;
    try { json = JSON.parse(texto); } catch { json = null; }
    return { status: res.status, json };
  }

  before(async () => {
    banco = await criarBanco('ia_voz');
    const { pool } = banco;
    ids.orgA = await criarOrganizacao(pool, { nome: 'Voz A', slug: 'voz-a' });
    ids.orgB = await criarOrganizacao(pool, { nome: 'Voz B', slug: 'voz-b' });
    ids.donaA = await criarUsuario(pool, { org: ids.orgA, email: 'dona@voz-a.test', papel: 'owner', nome: 'Dona A' });
    ids.staffA = await criarUsuario(pool, { org: ids.orgA, email: 'staff@voz-a.test', papel: 'staff', nome: 'Staff A' });
    const prod = async (org, nome, ativo = true) => Number((await pool.query(
      'INSERT INTO products (organization_id, nome, preco_centavos, ativo) VALUES ($1, $2, 500, $3) RETURNING id',
      [org, nome, ativo]
    )).rows[0].id);
    ids.prodA = await prod(ids.orgA, 'Trufa de Maracujá');
    ids.prodB = await prod(ids.orgB, 'Trufa de Pistache');
    ids.prodInativo = await prod(ids.orgA, 'Trufa antiga', false);
    const cli = async (org, nome, telefone) => Number((await pool.query(
      'INSERT INTO customers (organization_id, nome, telefone) VALUES ($1, $2, $3) RETURNING id',
      [org, nome, telefone]
    )).rows[0].id);
    ids.cliTel = await cli(ids.orgA, 'Maria Souza', '5511987654321');
    ids.cliNome = await cli(ids.orgA, 'João Pereira', null);
    await cli(ids.orgA, 'Ana Lima', null);
    await cli(ids.orgA, 'ana  lima', null);
    ids.cliOutraLoja = await cli(ids.orgB, 'Carla Dias', '5521999998888');
  });

  after(async () => {
    for (const srv of servidores) await srv.fechar();
    if (banco) await banco.derrubar();
  });

  it('modelo padrão é gemini-3.5-flash-lite e GEMINI_MODEL sobrescreve', async () => {
    assert.equal(servico.MODELO_PADRAO, 'gemini-3.5-flash-lite');
    await comEnvGemini({ apiKey: 'k', modelo: undefined }, async () => {
      assert.equal(servico.obterStatus().modelo, 'gemini-3.5-flash-lite');
    });
    await comEnvGemini({ apiKey: 'k', modelo: 'gemini-x-y' }, async () => {
      assert.equal(servico.obterStatus().modelo, 'gemini-x-y');
    });
  });

  it('status.voz é true com chave e false sem chave, mantendo os campos atuais', async () => {
    await comEnvGemini({ apiKey: 'k', modelo: undefined }, async () => {
      assert.deepEqual(servico.obterStatus(), { provedor: 'gemini', configurado: true, modelo: 'gemini-3.5-flash-lite', voz: true });
    });
    await comEnvGemini({ apiKey: undefined, modelo: undefined }, async () => {
      assert.deepEqual(servico.obterStatus(), { provedor: 'local', configurado: false, modelo: 'local', voz: false });
    });
  });

  it('áudio: manda inline_data com mime base (mp4 vira m4a), chave só no header e sanitiza a transcrição', async () => {
    const chamadas = [];
    const base = await subirRotas({
      pool: banco.pool,
      limites: { iaMax: 100 },
      fetchImpl: async (url, init) => {
        chamadas.push({ url, init });
        return respostaGeminiOk({
          descricao: 'Gás',
          valor_centavos: 10000,
          data: '2026-12-10',
          categoria: 'Gás, luz e água',
          transcricao: `  gastei\n cem\treais ${'x'.repeat(2000)}`,
        });
      },
    });
    await comEnvGemini({ apiKey: 'chave-secreta-voz', modelo: undefined }, async () => {
      const r = await postarAudio(base, 'gasto', { mime: 'audio/mp4; codecs=mp4a.40.2' });
      assert.equal(r.status, 200);
      assert.equal(r.json.modo, 'gemini');
      assert.equal(r.json.sugestao.valor_centavos, 10000);
      assert.ok(r.json.transcricao.length <= 1000);
      assert.ok(r.json.transcricao.startsWith('gastei cem reais'));
      assert.equal(chamadas.length, 1);
      const { url, init } = chamadas[0];
      assert.ok(url.includes('gemini-3.5-flash-lite:generateContent'));
      assert.ok(!url.includes('chave-secreta-voz'));
      assert.equal(init.headers['x-goog-api-key'], 'chave-secreta-voz');
      const corpo = JSON.parse(init.body);
      const partes = corpo.contents[0].parts;
      const inline = partes.find((p) => p.inline_data);
      assert.equal(inline.inline_data.mime_type, 'audio/m4a');
      assert.equal(inline.inline_data.data, AUDIO.toString('base64'));
      assert.ok(partes[0].text.includes('transcricao'));
      assert.ok(!init.body.includes('chave-secreta-voz'));

      const r2 = await postarAudio(base, 'gasto', { mime: 'audio/ogg;codecs=opus' });
      assert.equal(r2.status, 200);
      assert.equal(JSON.parse(chamadas[1].init.body).contents[0].parts[1].inline_data.mime_type, 'audio/ogg');
    });
  });

  it('áudio: 503 sem chave, 413 acima de 1 MB, 400 para mime ou tipo inválido, 502 se o Gemini falhar', async () => {
    let chamou = 0;
    const base = await subirRotas({
      pool: banco.pool,
      limites: { iaMax: 100 },
      fetchImpl: async () => { chamou += 1; return { ok: false, status: 500, async json() { return {}; } }; },
    });
    await comEnvGemini({ apiKey: undefined, modelo: undefined }, async () => {
      const r = await postarAudio(base, 'gasto');
      assert.equal(r.status, 503);
      assert.equal(r.json.error, 'O assistente por voz precisa da chave do Gemini. Peça para configurar.');
    });
    await comEnvGemini({ apiKey: 'k', modelo: undefined }, async () => {
      const grande = await postarAudio(base, 'gasto', { corpo: Buffer.alloc(1024 * 1024 + 1, 1) });
      assert.equal(grande.status, 413);
      assert.equal(grande.json.error, 'Áudio muito longo: grave até 1 minuto.');
      assert.equal((await postarAudio(base, 'gasto', { mime: 'video/mp4' })).status, 400);
      assert.equal((await postarAudio(base, 'gasto', { mime: 'application/json', corpo: '{}' })).status, 400);
      assert.equal((await postarAudio(base, 'xpto')).status, 400);
      assert.equal((await postarAudio(base, undefined)).status, 400);
      assert.equal((await postarAudio(base, 'gasto', { corpo: Buffer.alloc(0) })).status, 400);
      assert.equal(chamou, 0);
      const falha = await postarAudio(base, 'gasto');
      assert.equal(falha.status, 502);
      assert.equal(falha.json.error, 'Não consegui entender o áudio agora. Tente de novo ou escreva.');
    });
  });

  it('áudio: exige login (401) e papel owner/manager (403)', async () => {
    const base = await subirRotas({ pool: banco.pool, limites: { iaMax: 100 } });
    const semLogin = await fetch(`${base}/api/ia/preencher-audio?tipo=gasto`, {
      method: 'POST', headers: { 'content-type': 'audio/webm' }, body: AUDIO,
    });
    assert.equal(semLogin.status, 401);
    assert.equal((await postarAudio(base, 'gasto', { usuario: ids.staffA })).status, 403);
  });

  it('áudio: limita a 20/min por usuário por padrão', async () => {
    const base = await subirRotas({ pool: banco.pool, limites: { iaMax: 2 } });
    await comEnvGemini({ apiKey: undefined, modelo: undefined }, async () => {
      assert.equal((await postarAudio(base, 'gasto')).status, 503);
      assert.equal((await postarAudio(base, 'gasto')).status, 503);
      assert.equal((await postarAudio(base, 'gasto')).status, 429);
    });
  });

  it('encomenda por texto sem chave: sugestão vazia, aviso próprio, modo local e transcricao null', async () => {
    await comEnvGemini({ apiKey: undefined, modelo: undefined }, async () => {
      const r = await servico.preencher(banco.pool, ids.orgA, { tipo: 'encomenda', texto: '10 trufas para sexta' }, { agora: AGORA_QUA });
      assert.equal(r.modo, 'local');
      assert.equal(r.aviso, 'Para encomendas o assistente precisa da chave do Gemini.');
      assert.equal(r.transcricao, null);
      assert.deepEqual(r.sugestao.itens, []);
      assert.equal(r.sugestao.customer_id, null);
    });
  });

  it('texto de outros tipos devolve transcricao null', async () => {
    await comEnvGemini({ apiKey: undefined, modelo: undefined }, async () => {
      const r = await servico.preencher(banco.pool, ids.orgA, { tipo: 'gasto', texto: 'Gás R$ 100' }, { agora: AGORA_QUA });
      assert.equal(r.transcricao, null);
    });
  });

  it('encomenda: descarta product_id de outra loja/inativo, casa por nome e resolve "sexta" a partir de hoje', async () => {
    let corpoEnviado = '';
    const fetchImpl = async (_url, init) => {
      corpoEnviado = init.body;
      return respostaGeminiOk({
        cliente_nome: 'Maria Souza',
        cliente_telefone: '(11) 98765-4321',
        itens: [
          { product_id: ids.prodB, nome: 'Trufa de Pistache', quantidade: 5 },
          { product_id: ids.prodInativo, nome: 'Trufa antiga', quantidade: 2 },
          { product_id: null, nome: 'trufa de maracuja', quantidade: 10 },
          { product_id: ids.prodA, nome: 'Trufa de Maracujá', quantidade: 0 },
          { product_id: ids.prodA, nome: 'Trufa de Maracujá', quantidade: 3.5 },
        ],
        entrega_data: '2026-12-18', // sexta
        entrega_hora: '15:30',
        tipo_entrega: 'entrega',
        endereco: 'Rua A, 10',
        observacoes: null,
      });
    };
    await comEnvGemini({ apiKey: 'k', modelo: undefined }, async () => {
      const r = await servico.preencher(banco.pool, ids.orgA, { tipo: 'encomenda', texto: 'Maria quer 10 trufas de maracujá sexta às 15:30' }, { fetchImpl, agora: AGORA_QUA });
      assert.equal(r.modo, 'gemini');
      assert.equal(r.sugestao.entrega_data, '2026-12-18');
      assert.equal(r.sugestao.entrega_hora, '15:30');
      assert.equal(r.sugestao.cliente_telefone, '11987654321');
      assert.equal(r.sugestao.customer_id, ids.cliTel);
      assert.deepEqual(r.sugestao.itens, [
        { product_id: null, nome: 'Trufa de Pistache', quantidade: 5 },
        { product_id: null, nome: 'Trufa antiga', quantidade: 2 },
        { product_id: ids.prodA, nome: 'trufa de maracuja', quantidade: 10 },
      ]);
      // O prompt informa hoje + dia da semana e lista só os sabores ativos da loja.
      assert.ok(corpoEnviado.includes('quarta-feira'));
      assert.ok(corpoEnviado.includes('2026-12-16'));
      assert.ok(corpoEnviado.includes('Trufa de Maracujá'));
      assert.ok(!corpoEnviado.includes('Trufa de Pistache'));
      assert.ok(!corpoEnviado.includes('Trufa antiga'));
    });
  });

  it('encomenda: casa cliente por nome único, ignora nome ambíguo e cliente de outra loja; nunca envia clientes ao Gemini', async () => {
    const corpos = [];
    const respostas = [
      { cliente_nome: 'joão pereira', itens: [] },
      { cliente_nome: 'Ana Lima', itens: [] },
      { cliente_nome: 'Carla Dias', cliente_telefone: '21999998888', itens: [] },
    ];
    const fetchImpl = async (_url, init) => {
      corpos.push(init.body);
      return respostaGeminiOk(respostas[corpos.length - 1]);
    };
    await comEnvGemini({ apiKey: 'k', modelo: undefined }, async () => {
      const run = () => servico.preencher(banco.pool, ids.orgA, { tipo: 'encomenda', texto: 'pedido de teste' }, { fetchImpl, agora: AGORA_QUA });
      assert.equal((await run()).sugestao.customer_id, ids.cliNome);
      assert.equal((await run()).sugestao.customer_id, null);
      assert.equal((await run()).sugestao.customer_id, null);
    });
    for (const corpo of corpos) {
      for (const proibido of ['Maria Souza', 'João Pereira', 'Ana Lima', '5511987654321', 'Carla Dias']) {
        assert.ok(!corpo.includes(proibido), `corpo enviado não pode conter "${proibido}"`);
      }
    }
  });

  it('encomenda: data passada, > 365 dias ou inválida vira null; campos inválidos são limpos', async () => {
    const s = (entrega_data, extra = {}) => servico.sanitizarSugestaoGemini(
      'encomenda',
      { itens: [], entrega_data, ...extra },
      { sabores: [] },
      AGORA_QUA
    );
    assert.equal(s('2026-12-15').entrega_data, null);
    assert.equal(s('2026-12-16').entrega_data, '2026-12-16');
    assert.equal(s('2027-12-16').entrega_data, '2027-12-16');
    assert.equal(s('2027-12-17').entrega_data, null);
    assert.equal(s('2026-02-30').entrega_data, null);
    assert.equal(s('amanhã').entrega_data, null);
    const lixo = s('2026-12-20', { entrega_hora: '25:00', tipo_entrega: 'drone', cliente_telefone: '123', itens: 'x' });
    assert.equal(lixo.entrega_hora, null);
    assert.equal(lixo.tipo_entrega, null);
    assert.equal(lixo.cliente_telefone, null);
    assert.deepEqual(lixo.itens, []);
  });

  it('encomenda por voz: devolve transcricao e casa o cliente no servidor', async () => {
    const base = await subirRotas({
      pool: banco.pool,
      limites: { iaMax: 100 },
      fetchImpl: async () => respostaGeminiOk({
        cliente_nome: 'Maria Souza',
        cliente_telefone: '5511987654321',
        itens: [{ product_id: ids.prodA, nome: 'Trufa de Maracujá', quantidade: 12 }],
        entrega_data: null,
        entrega_hora: null,
        tipo_entrega: 'retirada',
        endereco: null,
        observacoes: null,
        transcricao: 'doze trufas de maracujá para a Maria',
      }),
    });
    await comEnvGemini({ apiKey: 'k', modelo: undefined }, async () => {
      const r = await postarAudio(base, 'encomenda');
      assert.equal(r.status, 200);
      assert.equal(r.json.transcricao, 'doze trufas de maracujá para a Maria');
      assert.equal(r.json.sugestao.customer_id, ids.cliTel);
      assert.deepEqual(r.json.sugestao.itens, [{ product_id: ids.prodA, nome: 'Trufa de Maracujá', quantidade: 12 }]);
    });
  });
});
