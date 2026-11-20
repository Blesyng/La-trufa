'use strict';
/**
 * Regra de negócio dos insumos (ingredientes). Não usa Express: recebe pool ou cliente
 * de transação, organizationId e dados já lidos da requisição.
 *
 * Quantidades: texto ou número com até 3 casas decimais, convertido para BigInt em
 * MILÉSIMOS da unidade (1,5 kg = 1500 g). kg e L são multiplicados por 1000 e a conversão
 * é exata. Nenhum float entra no cálculo de quantidade.
 *
 * Dinheiro: o preço chega em REAIS como texto ('12,50') e vira centavos inteiros por
 * utils/money.js. Número JSON é recusado para preço, para não entrar float no cálculo.
 *
 * Custo por unidade base (custo_por_unidade_base): texto decimal com 4 casas, em centavos
 * por g, ml ou un, arredondado meio para cima no último dígito. Exemplo: 1250 centavos por
 * 1500 g dá "0.8333". É texto para não perder precisão no JSON; o motor de preço (B2)
 * lê com a mesma escala de 4 casas.
 */
const { paraCentavos } = require('../../utils/money');
const { regraDeNegocio } = require('../../utils/http');

const CODIGO_UNIQUE_VIOLATION = '23505';

const MSG_DADOS = 'Dados inválidos';
const MSG_NAO_ENCONTRADO = 'Insumo não encontrado';
const MSG_NOME_EM_USO = 'Já existe um insumo com este nome.';
const MSG_UNIDADE_INCOMPATIVEL = 'Unidade incompatível com o insumo: massa (g, kg), volume (ml, L) e contagem (un) não se misturam.';
const MSG_EM_USO = 'Insumo em uso e não pode ser removido.';

const TAMANHO_MAX_NOME = 120;
const TAMANHO_MAX_BUSCA = 100;
const LIMITE_PADRAO = 20;
const LIMITE_TETO = 100;

/** Unidades que o cliente pode enviar, com a unidade base e o fator para milésimos da base. */
const UNIDADES_EMBALAGEM = {
  g: { unidade_base: 'g', fator: 1n },
  kg: { unidade_base: 'g', fator: 1000n },
  ml: { unidade_base: 'ml', fator: 1n },
  L: { unidade_base: 'ml', fator: 1000n },
  un: { unidade_base: 'un', fator: 1n },
};

/** Lista fechada de alérgenos (validada aqui, não no banco). */
const ALERGENOS = ['leite', 'ovos', 'soja', 'trigo', 'amendoim', 'castanhas', 'gluten', 'outros'];

/** Colunas que a listagem pode ordenar. Só estas chaves chegam ao SQL. */
const ORDENACOES = {
  nome: 'lower(nome)',
  preco: 'preco_embalagem_centavos',
  atualizado: 'updated_at',
  criado: 'created_at',
};

// numeric(14,3): até 11 dígitos inteiros na unidade base.
const LIMITE_MILESIMOS_BASE = 10n ** 14n - 1n;
const PADRAO_QUANTIDADE = /^(\d{1,11})(?:[.,](\d{1,3}))?$/;

// Colunas devolvidas pela API. organization_id nunca sai daqui.
const COLUNAS = [
  'id', 'nome', 'unidade_base', 'tamanho_embalagem_base', 'preco_embalagem_centavos',
  'alergenos', 'estoque_minimo_base', 'ativo', 'created_at', 'updated_at',
].join(', ');

// ---------------------------------------------------------------------------
// Conversões puras
// ---------------------------------------------------------------------------

/** Quantidade digitada ('1,5', '2', 0.5) em milésimos (BigInt), ou null se inválida. */
function quantidadeParaMilesimos(valor) {
  let texto;
  if (typeof valor === 'number' && Number.isFinite(valor)) texto = String(valor);
  else if (typeof valor === 'string') texto = valor.trim();
  else return null;
  const casamento = PADRAO_QUANTIDADE.exec(texto);
  if (!casamento) return null;
  const inteiro = BigInt(casamento[1]);
  const fracao = BigInt((casamento[2] ?? '').padEnd(3, '0'));
  return inteiro * 1000n + fracao;
}

/**
 * Quantidade na unidade de embalagem convertida para a unidade base:
 * { unidade_base, milesimos } ou null se a unidade não existe, a quantidade é inválida
 * ou o resultado não cabe no numeric(14,3).
 */
function converterParaBase(valor, unidade) {
  if (typeof unidade !== 'string' || !Object.hasOwn(UNIDADES_EMBALAGEM, unidade)) return null;
  const info = UNIDADES_EMBALAGEM[unidade];
  const milesimos = quantidadeParaMilesimos(valor);
  if (milesimos === null) return null;
  const naBase = milesimos * info.fator;
  if (naBase > LIMITE_MILESIMOS_BASE) return null;
  return { unidade_base: info.unidade_base, milesimos: naBase };
}

/** Preço em reais (texto) para centavos inteiros não negativos, ou null. */
function precoParaCentavos(texto) {
  if (typeof texto !== 'string' || texto.length > 20) return null;
  try {
    const centavos = paraCentavos(texto);
    return Number.isSafeInteger(centavos) && centavos >= 0 ? centavos : null;
  } catch {
    return null;
  }
}

/** Milésimos BigInt a partir do texto numeric(14,3) que o banco devolve ('1500.000'). */
function milesimosDeTexto(texto) {
  const [inteiro, fracao = ''] = String(texto).split('.');
  return BigInt(inteiro) * 1000n + BigInt(fracao.padEnd(3, '0').slice(0, 3));
}

/** Milésimos BigInt para o texto numeric(14,3) ('1500.000'). */
function formatarMilesimos(milesimos) {
  const inteiro = milesimos / 1000n;
  const fracao = milesimos % 1000n;
  return `${inteiro}.${String(fracao).padStart(3, '0')}`;
}

/**
 * Centavos por unidade base com 4 casas decimais, como texto.
 * custo = centavos * 10^4 / (tamanho_em_base) = centavos * 10^7 / tamanhoMilesimos.
 * Arredondamento meio para cima, uma vez só.
 */
function custoPorUnidadeBase(centavos, tamanhoMilesimos) {
  if (tamanhoMilesimos <= 0n) throw new RangeError('Tamanho da embalagem deve ser positivo');
  const numerador = BigInt(centavos) * 10_000_000n;
  const quociente = (2n * numerador + tamanhoMilesimos) / (2n * tamanhoMilesimos);
  const inteiro = quociente / 10000n;
  const fracao = quociente % 10000n;
  return `${inteiro}.${String(fracao).padStart(4, '0')}`;
}

/** Escapa %, _ e o próprio caractere de escape (!) para usar em ILIKE ... ESCAPE '!'. */
function escaparLike(texto) {
  return texto.replace(/[!%_]/g, (c) => `!${c}`);
}

// ---------------------------------------------------------------------------
// Validação de entrada (lança 400 via regraDeNegocio)
// ---------------------------------------------------------------------------

function objetoSimples(valor) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  return valor;
}

function validarNome(valor) {
  if (typeof valor !== 'string') return null;
  const nome = valor.trim();
  return nome.length > 0 && nome.length <= TAMANHO_MAX_NOME ? nome : null;
}

function validarEmbalagem(valor) {
  const obj = objetoSimples(valor);
  const conv = obj ? converterParaBase(obj.quantidade, obj.unidade) : null;
  if (!conv || conv.milesimos <= 0n) {
    throw regraDeNegocio('Embalagem inválida: informe quantidade maior que zero e unidade g, kg, ml, L ou un.');
  }
  return conv;
}

function validarPreco(valor) {
  if (typeof valor !== 'string') {
    throw regraDeNegocio('Preço inválido: informe em reais como texto, por exemplo "12,50".');
  }
  const centavos = precoParaCentavos(valor);
  if (centavos === null) throw regraDeNegocio('Preço inválido: informe em reais, por exemplo "12,50".');
  return centavos;
}

function validarEstoqueMinimo(valor) {
  const obj = objetoSimples(valor);
  const conv = obj ? converterParaBase(obj.quantidade, obj.unidade) : null;
  if (!conv) throw regraDeNegocio('Estoque mínimo inválido: informe quantidade e unidade g, kg, ml, L ou un.');
  return conv;
}

/** Alérgenos: lista de textos da lista fechada. Normaliza (trim, minúsculas) e remove repetidos. */
function validarAlergenos(valor) {
  if (!Array.isArray(valor) || valor.length > ALERGENOS.length) {
    throw regraDeNegocio('Alérgenos inválidos: envie uma lista.');
  }
  const escolhidos = new Set();
  for (const item of valor) {
    const alergeno = typeof item === 'string' ? item.trim().toLowerCase() : '';
    if (!ALERGENOS.includes(alergeno)) throw regraDeNegocio('Alérgeno fora da lista permitida.');
    escolhidos.add(alergeno);
  }
  return ALERGENOS.filter((a) => escolhidos.has(a));
}

/**
 * Corpo de criação (criacao = true: nome, embalagem e preço são obrigatórios) ou de edição
 * (só os campos enviados). Campos desconhecidos, como organization_id, são ignorados.
 */
function validarCorpo(corpo, { criacao }) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);

  const dados = {};
  if (criacao || 'nome' in obj) {
    const nome = validarNome(obj.nome);
    if (!nome) throw regraDeNegocio('Nome inválido: use de 1 a 120 caracteres.');
    dados.nome = nome;
  }
  if (criacao || 'embalagem' in obj) dados.embalagem = validarEmbalagem(obj.embalagem);
  if (criacao || 'preco' in obj) dados.preco_embalagem_centavos = validarPreco(obj.preco);
  if ('alergenos' in obj) dados.alergenos = validarAlergenos(obj.alergenos);
  if ('estoque_minimo' in obj) dados.estoque_minimo = validarEstoqueMinimo(obj.estoque_minimo);
  if (!criacao && 'ativo' in obj) {
    if (typeof obj.ativo !== 'boolean') throw regraDeNegocio(MSG_DADOS);
    dados.ativo = obj.ativo;
  }
  if (!criacao && Object.keys(dados).length === 0) throw regraDeNegocio('Nada para alterar.');
  return dados;
}

function inteiroNaFaixa(valor, padrao, { maximoDigitos, minimo }) {
  if (valor === undefined) return padrao;
  if (typeof valor !== 'string' || !new RegExp(`^\\d{1,${maximoDigitos}}$`).test(valor)) {
    throw regraDeNegocio('Parâmetro de paginação inválido.');
  }
  const numero = Number(valor);
  if (numero < minimo) throw regraDeNegocio('Parâmetro de paginação inválido.');
  return numero;
}

/** Parâmetros da listagem, já validados. Ordenação só por chave de ORDENACOES. */
function validarConsulta(query = {}) {
  if (query.q !== undefined && typeof query.q !== 'string') throw regraDeNegocio('Busca inválida.');
  const q = (query.q ?? '').trim();
  if (q.length > TAMANHO_MAX_BUSCA) throw regraDeNegocio('Busca muito longa.');

  const page = inteiroNaFaixa(query.page, 1, { maximoDigitos: 6, minimo: 1 });
  const limite = inteiroNaFaixa(query.limit, LIMITE_PADRAO, { maximoDigitos: 4, minimo: 1 });

  let ordem = 'nome';
  if (query.ordem !== undefined) {
    if (typeof query.ordem !== 'string' || !Object.hasOwn(ORDENACOES, query.ordem)) {
      throw regraDeNegocio('Ordenação inválida.');
    }
    ordem = query.ordem;
  }

  let direcao = 'asc';
  if (query.direcao !== undefined) {
    if (query.direcao !== 'asc' && query.direcao !== 'desc') throw regraDeNegocio('Direção inválida.');
    direcao = query.direcao;
  }

  let incluirInativos = false;
  if (query.incluir_inativos !== undefined) {
    if (query.incluir_inativos !== 'true' && query.incluir_inativos !== 'false') {
      throw regraDeNegocio('Parâmetro incluir_inativos inválido.');
    }
    incluirInativos = query.incluir_inativos === 'true';
  }

  return {
    q: q || null,
    page,
    limit: Math.min(limite, LIMITE_TETO),
    ordem,
    direcao,
    incluirInativos,
  };
}

// ---------------------------------------------------------------------------
// Acesso ao banco
// ---------------------------------------------------------------------------

/**
 * Devolve true se o insumo aparece em alguma receita ATIVA da mesma loja (B3). Nesse caso o
 * insumo não pode ser desativado (409). Receita desativada não bloqueia.
 * organizationId é o terceiro argumento (opcional, mas sempre passado por atualizarInsumo):
 * o filtro por loja é obrigatório na consulta.
 */
async function insumoEmUso(cliente, id, organizationId) {
  const { rows } = await cliente.query(
    `SELECT 1
       FROM recipe_items ri
       JOIN recipes r ON r.id = ri.recipe_id AND r.organization_id = ri.organization_id
      WHERE ri.ingredient_id = $1
        AND ri.organization_id = $2
        AND r.ativo
      LIMIT 1`,
    [id, organizationId]
  );
  return rows.length > 0;
}

/** Montagem da resposta: campos explícitos, custo por unidade base calculado aqui. */
function montarIngrediente(linha) {
  const tamanhoMilesimos = milesimosDeTexto(linha.tamanho_embalagem_base);
  const precoCentavos = Number(linha.preco_embalagem_centavos);
  return {
    id: Number(linha.id),
    nome: linha.nome,
    unidade_base: linha.unidade_base,
    tamanho_embalagem_base: Number(linha.tamanho_embalagem_base),
    preco_embalagem_centavos: precoCentavos,
    custo_por_unidade_base: custoPorUnidadeBase(precoCentavos, tamanhoMilesimos),
    alergenos: [...linha.alergenos],
    estoque_minimo_base: Number(linha.estoque_minimo_base),
    ativo: linha.ativo,
    created_at: linha.created_at,
    updated_at: linha.updated_at,
  };
}

/** Roda trabalho(cliente) numa transação: COMMIT se ok, ROLLBACK se lançar erro. */
async function emTransacao(pool, trabalho) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await trabalho(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    cliente.release();
  }
}

async function registrarPreco(cliente, { organizationId, ingredienteId, precoCentavos, tamanhoMilesimos, usuarioId }) {
  await cliente.query(
    `INSERT INTO ingredient_price_history
       (organization_id, ingredient_id, preco_embalagem_centavos, tamanho_embalagem_base, alterado_por)
     VALUES ($1, $2, $3, $4, $5)`,
    [organizationId, ingredienteId, precoCentavos, formatarMilesimos(tamanhoMilesimos), usuarioId]
  );
}

async function registrarAtividade(cliente, { organizationId, usuarioId, acao, detalhes }) {
  await cliente.query(
    'INSERT INTO activity_logs (organization_id, user_id, acao, detalhes) VALUES ($1, $2, $3, $4::jsonb)',
    [organizationId, usuarioId, acao, JSON.stringify(detalhes)]
  );
}

/** Trava a linha do insumo da loja (FOR UPDATE). Outra loja ou id inexistente: 404. */
async function travarInsumo(cliente, organizationId, id) {
  const { rows } = await cliente.query(
    `SELECT ${COLUNAS} FROM ingredients WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
    [id, organizationId]
  );
  if (!rows[0]) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
  return rows[0];
}

function ehNomeDuplicado(erro) {
  return erro && erro.code === CODIGO_UNIQUE_VIOLATION;
}

/** Lista paginada. Devolve { items, total, page, limit }. */
async function listarInsumos(pool, organizationId, consulta) {
  const { q, page, limit, ordem, direcao, incluirInativos } = consulta;
  const padraoBusca = q ? `%${escaparLike(q)}%` : null;
  const filtro = `organization_id = $1
                  AND ($2::boolean OR ativo)
                  AND ($3::text IS NULL OR nome ILIKE $3 ESCAPE '!')`;
  const parametros = [organizationId, incluirInativos, padraoBusca];

  const { rows: contagem } = await pool.query(
    `SELECT count(*)::int AS total FROM ingredients WHERE ${filtro}`,
    parametros
  );
  // ORDENACOES[ordem] vem de uma lista fixa (validada em validarConsulta), nunca da entrada crua.
  const ordenacao = `${ORDENACOES[ordem]} ${direcao === 'desc' ? 'DESC' : 'ASC'}, id ASC`;
  const { rows } = await pool.query(
    `SELECT ${COLUNAS} FROM ingredients WHERE ${filtro}
     ORDER BY ${ordenacao}
     LIMIT $4 OFFSET $5`,
    [...parametros, limit, (page - 1) * limit]
  );
  return { items: rows.map(montarIngrediente), total: contagem[0].total, page, limit };
}

/** Um insumo da loja, ou null (outra loja também devolve null). */
async function buscarInsumo(pool, organizationId, id) {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS} FROM ingredients WHERE id = $1 AND organization_id = $2`,
    [id, organizationId]
  );
  return rows[0] ? montarIngrediente(rows[0]) : null;
}

/**
 * Cria o insumo. Base e unidade vêm da embalagem. Grava o preço inicial no histórico
 * na mesma transação.
 */
async function criarInsumo(pool, organizationId, corpo, usuarioId) {
  const dados = validarCorpo(corpo, { criacao: true });
  const unidadeBase = dados.embalagem.unidade_base;
  if (dados.estoque_minimo && dados.estoque_minimo.unidade_base !== unidadeBase) {
    throw regraDeNegocio(MSG_UNIDADE_INCOMPATIVEL);
  }
  const estoqueMilesimos = dados.estoque_minimo ? dados.estoque_minimo.milesimos : 0n;

  return emTransacao(pool, async (cliente) => {
    let linha;
    try {
      const { rows } = await cliente.query(
        `INSERT INTO ingredients
           (organization_id, nome, unidade_base, tamanho_embalagem_base,
            preco_embalagem_centavos, alergenos, estoque_minimo_base)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING ${COLUNAS}`,
        [
          organizationId,
          dados.nome,
          unidadeBase,
          formatarMilesimos(dados.embalagem.milesimos),
          dados.preco_embalagem_centavos,
          dados.alergenos ?? [],
          formatarMilesimos(estoqueMilesimos),
        ]
      );
      linha = rows[0];
    } catch (erro) {
      if (ehNomeDuplicado(erro)) throw regraDeNegocio(MSG_NOME_EM_USO, 409);
      throw erro;
    }

    await registrarPreco(cliente, {
      organizationId,
      ingredienteId: linha.id,
      precoCentavos: dados.preco_embalagem_centavos,
      tamanhoMilesimos: dados.embalagem.milesimos,
      usuarioId,
    });
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'insumo_criado',
      detalhes: { insumo_id: Number(linha.id) },
    });
    return montarIngrediente(linha);
  });
}

/**
 * Edição parcial. Não muda a unidade base (família de unidade): troca de massa para
 * volume ou contagem é recusada. Grava histórico só quando preço ou tamanho mudam.
 * Se nada mudou, não escreve nada.
 *
 * `emUso(cliente, id, organizationId)` decide se a desativação é permitida (padrão: insumoEmUso).
 */
async function atualizarInsumo(pool, organizationId, id, corpo, usuarioId, { emUso = insumoEmUso } = {}) {
  const dados = validarCorpo(corpo, { criacao: false });

  return emTransacao(pool, async (cliente) => {
    const atual = await travarInsumo(cliente, organizationId, id);
    const unidadeBase = atual.unidade_base;
    if (dados.embalagem && dados.embalagem.unidade_base !== unidadeBase) {
      throw regraDeNegocio(MSG_UNIDADE_INCOMPATIVEL);
    }
    if (dados.estoque_minimo && dados.estoque_minimo.unidade_base !== unidadeBase) {
      throw regraDeNegocio(MSG_UNIDADE_INCOMPATIVEL);
    }

    const tamanhoAtual = milesimosDeTexto(atual.tamanho_embalagem_base);
    const estoqueAtual = milesimosDeTexto(atual.estoque_minimo_base);
    const precoAtual = Number(atual.preco_embalagem_centavos);
    const novo = {
      nome: dados.nome ?? atual.nome,
      preco: dados.preco_embalagem_centavos ?? precoAtual,
      tamanho: dados.embalagem ? dados.embalagem.milesimos : tamanhoAtual,
      alergenos: dados.alergenos ?? atual.alergenos,
      estoque: dados.estoque_minimo ? dados.estoque_minimo.milesimos : estoqueAtual,
      ativo: dados.ativo ?? atual.ativo,
    };

    const campos = [];
    if (novo.nome !== atual.nome) campos.push('nome');
    if (novo.preco !== precoAtual) campos.push('preco_embalagem');
    if (novo.tamanho !== tamanhoAtual) campos.push('tamanho_embalagem');
    if ([...novo.alergenos].sort().join() !== [...atual.alergenos].sort().join()) campos.push('alergenos');
    if (novo.estoque !== estoqueAtual) campos.push('estoque_minimo');
    if (novo.ativo !== atual.ativo) campos.push('ativo');
    if (campos.length === 0) return montarIngrediente(atual);

    // Desativar insumo em uso é recusado (gancho da B3).
    if (atual.ativo && !novo.ativo && (await emUso(cliente, id, organizationId))) {
      throw regraDeNegocio(MSG_EM_USO, 409);
    }

    let linha;
    try {
      const { rows } = await cliente.query(
        `UPDATE ingredients
            SET nome = $1,
                preco_embalagem_centavos = $2,
                tamanho_embalagem_base = $3,
                alergenos = $4,
                estoque_minimo_base = $5,
                ativo = $6,
                updated_at = now()
          WHERE id = $7 AND organization_id = $8
        RETURNING ${COLUNAS}`,
        [
          novo.nome,
          novo.preco,
          formatarMilesimos(novo.tamanho),
          novo.alergenos,
          formatarMilesimos(novo.estoque),
          novo.ativo,
          id,
          organizationId,
        ]
      );
      linha = rows[0];
    } catch (erro) {
      if (ehNomeDuplicado(erro)) throw regraDeNegocio(MSG_NOME_EM_USO, 409);
      throw erro;
    }

    if (campos.includes('preco_embalagem') || campos.includes('tamanho_embalagem')) {
      await registrarPreco(cliente, {
        organizationId,
        ingredienteId: id,
        precoCentavos: novo.preco,
        tamanhoMilesimos: novo.tamanho,
        usuarioId,
      });
    }

    let acao = 'insumo_atualizado';
    if (campos.includes('ativo')) acao = novo.ativo ? 'insumo_reativado' : 'insumo_desativado';
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao,
      detalhes: { insumo_id: id, campos },
    });
    return montarIngrediente(linha);
  });
}

/**
 * DELETE: não apaga. Desativa (ativo = false). Idempotente: desativar de novo não faz nada.
 * Insumo em uso responde 409 (regraDeNegocio).
 */
async function desativarInsumo(pool, organizationId, id, usuarioId, opcoes) {
  return atualizarInsumo(pool, organizationId, id, { ativo: false }, usuarioId, opcoes);
}

module.exports = {
  // Conversões puras (testadas direto)
  quantidadeParaMilesimos,
  converterParaBase,
  precoParaCentavos,
  custoPorUnidadeBase,
  escaparLike,
  validarAlergenos,
  validarConsulta,
  validarCorpo,
  // Casos de uso
  listarInsumos,
  buscarInsumo,
  criarInsumo,
  atualizarInsumo,
  desativarInsumo,
  insumoEmUso,
  MSG_NAO_ENCONTRADO,
  ALERGENOS,
  UNIDADES_EMBALAGEM,
  MSG_DADOS,
};
