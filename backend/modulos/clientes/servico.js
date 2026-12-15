'use strict';
/**
 * Regra de negócio dos clientes (quem compra da confeitaria). Sem Express: recebe o pool e a
 * organização (sempre vinda de escopo(req)) e devolve dados ou lança erro com status.
 *
 * Telefone: somente dígitos, sem zero à esquerda e sem o prefixo 55 (se houver), aceita 10 ou
 * 11 dígitos (DDD + número; celular tem 9 depois do DDD) e grava '55' + dígitos.
 *
 * LGPD: excluir cliente é ANONIMIZAR (nome vira 'Cliente removido', dados pessoais e endereços
 * são apagados, anonimizado_em é marcado). A linha continua existindo, sem dado pessoal.
 *
 * Dado pessoal não vai para log nem para activity_logs: lá só entram ids e nomes de campo.
 */
const { regraDeNegocio } = require('../../utils/http');
const { ErroCsv, parsearCsv, gerarCsv } = require('./csv');

const MSG_DADOS = 'Dados inválidos';
const MSG_NAO_ENCONTRADO = 'Cliente não encontrado';
const MSG_ENDERECO_NAO_ENCONTRADO = 'Endereço não encontrado';
const MSG_TELEFONE_EM_USO = 'Já existe um cliente com este telefone nesta loja.';
const NOME_ANONIMIZADO = 'Cliente removido';

const TAMANHO_MAX_NOME = 120;
const TAMANHO_MAX_EMAIL = 254;
const TAMANHO_MAX_OBSERVACOES = 1000;
const TAMANHO_MAX_BUSCA = 100;
const LIMITE_PADRAO = 20;
const LIMITE_TETO = 100;
const MAX_LINHAS_IMPORTACAO = 2000;
const MAX_BYTES_IMPORTACAO = 1024 * 1024;
const CODIGO_UNIQUE_VIOLATION = '23505';

/** Ordenações permitidas. Só estas chaves viram SQL (lista fixa, nunca a entrada crua). */
const ORDENACOES = {
  nome: 'lower(nome)',
  criado: 'created_at',
  atualizado: 'updated_at',
};

const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

// Colunas devolvidas pela API. Nunca SELECT * (organization_id e anonimizado_em não saem).
const COLUNAS_CLIENTE = `id, nome, telefone, email,
  to_char(data_nascimento, 'YYYY-MM-DD') AS data_nascimento,
  observacoes, aceita_marketing, ativo, created_at, updated_at`;

const COLUNAS_ENDERECO = `id, customer_id, apelido, logradouro, numero, complemento,
  bairro, cidade, uf, cep, principal, created_at, updated_at`;

const CABECALHO_EXPORTACAO = ['nome', 'telefone', 'email', 'data_nascimento', 'observacoes', 'aceita_marketing'];

// ---------------------------------------------------------------------------
// Normalização pura (sem banco). Devolvem o valor normalizado ou null se inválido.
// ---------------------------------------------------------------------------

/** Telefone brasileiro: '55' + DDD + número, ou null. */
function normalizarTelefone(texto) {
  if (typeof texto !== 'string' || texto.length > 40) return null;
  let digitos = texto.replace(/\D/g, '').replace(/^0+/, '');
  // Prefixo 55 só sai se o resto couber em 10 ou 11 dígitos (evita tirar o DDD 55 de um fixo).
  if ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith('55')) {
    digitos = digitos.slice(2);
  }
  if (digitos.length !== 10 && digitos.length !== 11) return null;
  if (Number(digitos.slice(0, 2)) < 11) return null;
  if (digitos.length === 11 && digitos[2] !== '9') return null;
  return `55${digitos}`;
}

/** E-mail: trim e minúsculas, formato simples, até 254 caracteres. Ou null. */
function normalizarEmail(texto) {
  if (typeof texto !== 'string') return null;
  const email = texto.trim().toLowerCase();
  if (email.length === 0 || email.length > TAMANHO_MAX_EMAIL) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** CEP: 8 dígitos (aceita máscara 01234-567). Ou null. */
function normalizarCep(texto) {
  if (typeof texto !== 'string') return null;
  const digitos = texto.replace(/\D/g, '');
  return digitos.length === 8 ? digitos : null;
}

/**
 * Data de nascimento: 'AAAA-MM-DD' ou 'DD/MM/AAAA'. Só dia, mês e ano (sem hora). Data real,
 * de 1900 até hoje. Devolve 'AAAA-MM-DD' ou null.
 */
function normalizarData(texto, hoje = new Date()) {
  if (typeof texto !== 'string') return null;
  const t = texto.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
  let ano;
  let mes;
  let dia;
  if (iso) {
    [ano, mes, dia] = iso.slice(1).map(Number);
  } else if (br) {
    [dia, mes, ano] = br.slice(1).map(Number);
  } else {
    return null;
  }
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  const real = data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia;
  if (!real || ano < 1900) return null;
  const iso8601 = `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  const hojeIso = hoje.toISOString().slice(0, 10);
  return iso8601 > hojeIso ? null : iso8601;
}

/** UF: uma das 27 siglas, em maiúsculas. Ou null. */
function normalizarUf(texto) {
  if (typeof texto !== 'string') return null;
  const uf = texto.trim().toUpperCase();
  return UFS.includes(uf) ? uf : null;
}

/** Escapa %, _ e o próprio '!' para usar em ILIKE ... ESCAPE '!'. */
function escaparLike(texto) {
  return texto.replace(/[!%_]/g, (c) => `!${c}`);
}

// ---------------------------------------------------------------------------
// Validação do corpo da API (lança 400)
// ---------------------------------------------------------------------------

function objetoSimples(valor) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  return valor;
}

function vazio(valor) {
  return valor === undefined || valor === null || (typeof valor === 'string' && valor.trim() === '');
}

/** Texto opcional: vazio vira null; não-texto ou acima do limite é 400. */
function textoOpcional(valor, maximo, rotulo) {
  if (vazio(valor)) return null;
  if (typeof valor !== 'string') throw regraDeNegocio(`${rotulo} inválido.`);
  const texto = valor.trim();
  if (texto.length > maximo) throw regraDeNegocio(`${rotulo}: use no máximo ${maximo} caracteres.`);
  return texto;
}

function textoObrigatorio(valor, maximo, rotulo) {
  if (typeof valor !== 'string' || valor.trim().length === 0 || valor.trim().length > maximo) {
    throw regraDeNegocio(`${rotulo} inválido: use de 1 a ${maximo} caracteres.`);
  }
  return valor.trim();
}

function campoTelefone(valor) {
  if (vazio(valor)) return null;
  const telefone = normalizarTelefone(valor);
  if (telefone === null) {
    throw regraDeNegocio('Telefone inválido: informe DDD e número, por exemplo (11) 99999-9999.');
  }
  return telefone;
}

function campoEmail(valor) {
  if (vazio(valor)) return null;
  const email = normalizarEmail(valor);
  if (email === null) throw regraDeNegocio('E-mail inválido.');
  return email;
}

function campoData(valor) {
  if (vazio(valor)) return null;
  const data = normalizarData(valor);
  if (data === null) throw regraDeNegocio('Data de nascimento inválida (use AAAA-MM-DD ou DD/MM/AAAA).');
  return data;
}

function campoBooleano(valor, rotulo) {
  if (typeof valor !== 'boolean') throw regraDeNegocio(`${rotulo} inválido: use verdadeiro ou falso.`);
  return valor;
}

/**
 * Corpo de criação (criacao = true) ou de edição (só os campos enviados). Campos
 * desconhecidos, como organization_id, id ou anonimizado_em, são ignorados.
 */
function validarDadosCliente(corpo, { criacao }) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);

  const dados = {};
  if (criacao || 'nome' in obj) {
    dados.nome = textoObrigatorio(obj.nome, TAMANHO_MAX_NOME, 'Nome');
  }
  if (criacao || 'telefone' in obj) dados.telefone = campoTelefone(obj.telefone);
  if (criacao || 'email' in obj) dados.email = campoEmail(obj.email);
  if (criacao || 'data_nascimento' in obj) dados.data_nascimento = campoData(obj.data_nascimento);
  if (criacao || 'observacoes' in obj) {
    dados.observacoes = textoOpcional(obj.observacoes, TAMANHO_MAX_OBSERVACOES, 'Observações');
  }
  if ('aceita_marketing' in obj) {
    dados.aceita_marketing = campoBooleano(obj.aceita_marketing, 'Aceita marketing');
  } else if (criacao) {
    dados.aceita_marketing = false;
  }
  if (!criacao && Object.keys(dados).length === 0) throw regraDeNegocio('Nada para alterar.');
  return dados;
}

/** Endereço: logradouro é obrigatório na criação; demais campos opcionais, validados quando vêm. */
function validarDadosEndereco(corpo, { criacao }) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);

  const dados = {};
  if (criacao || 'logradouro' in obj) {
    dados.logradouro = textoObrigatorio(obj.logradouro, 120, 'Logradouro');
  }
  if ('apelido' in obj) dados.apelido = textoOpcional(obj.apelido, 40, 'Apelido');
  if ('numero' in obj) dados.numero = textoOpcional(obj.numero, 20, 'Número');
  if ('complemento' in obj) dados.complemento = textoOpcional(obj.complemento, 60, 'Complemento');
  if ('bairro' in obj) dados.bairro = textoOpcional(obj.bairro, 80, 'Bairro');
  if ('cidade' in obj) dados.cidade = textoOpcional(obj.cidade, 80, 'Cidade');
  if ('uf' in obj) {
    if (vazio(obj.uf)) dados.uf = null;
    else {
      dados.uf = normalizarUf(obj.uf);
      if (dados.uf === null) throw regraDeNegocio('UF inválida.');
    }
  }
  if ('cep' in obj) {
    if (vazio(obj.cep)) dados.cep = null;
    else {
      dados.cep = normalizarCep(obj.cep);
      if (dados.cep === null) throw regraDeNegocio('CEP inválido: informe 8 dígitos.');
    }
  }
  if ('principal' in obj) dados.principal = campoBooleano(obj.principal, 'Principal');
  if (criacao && dados.principal === undefined) dados.principal = false;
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

/** Parâmetros da listagem já validados. Teto de 100 por página. */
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

  return {
    q: q || null,
    page,
    limit: Math.min(limite, LIMITE_TETO),
    ordem,
    direcao,
  };
}

// ---------------------------------------------------------------------------
// Acesso ao banco
// ---------------------------------------------------------------------------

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

/** Registra a ação sem dado pessoal: só ids e nomes de campo. */
async function registrarAtividade(executor, { organizationId, usuarioId, acao, detalhes }) {
  await executor.query(
    'INSERT INTO activity_logs (organization_id, user_id, acao, detalhes) VALUES ($1, $2, $3, $4::jsonb)',
    [organizationId, usuarioId, acao, JSON.stringify(detalhes)]
  );
}

function montarCliente(linha) {
  return {
    id: Number(linha.id),
    nome: linha.nome,
    telefone: linha.telefone,
    email: linha.email,
    data_nascimento: linha.data_nascimento,
    observacoes: linha.observacoes,
    aceita_marketing: linha.aceita_marketing,
    ativo: linha.ativo,
    created_at: linha.created_at,
    updated_at: linha.updated_at,
  };
}

function montarEndereco(linha) {
  return {
    id: Number(linha.id),
    customer_id: Number(linha.customer_id),
    apelido: linha.apelido,
    logradouro: linha.logradouro,
    numero: linha.numero,
    complemento: linha.complemento,
    bairro: linha.bairro,
    cidade: linha.cidade,
    uf: linha.uf,
    cep: linha.cep,
    principal: linha.principal,
    created_at: linha.created_at,
    updated_at: linha.updated_at,
  };
}

/** Trava a linha do cliente da loja (FOR UPDATE). Outra loja, inexistente ou anonimizado: 404. */
async function travarCliente(cliente, organizationId, id) {
  const { rows } = await cliente.query(
    `SELECT ${COLUNAS_CLIENTE} FROM customers
      WHERE id = $1 AND organization_id = $2 AND anonimizado_em IS NULL
      FOR UPDATE`,
    [id, organizationId]
  );
  if (!rows[0]) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
  return rows[0];
}

function ehTelefoneDuplicado(erro) {
  return erro && erro.code === CODIGO_UNIQUE_VIOLATION;
}

/** Lista paginada de clientes ativos (não anonimizados). Devolve { items, total, page, limit }. */
async function listarClientes(pool, organizationId, consulta) {
  const { q, page, limit, ordem, direcao } = consulta;
  const padraoBusca = q ? `%${escaparLike(q)}%` : null;
  const filtro = `organization_id = $1
                  AND anonimizado_em IS NULL
                  AND ($2::text IS NULL
                       OR nome ILIKE $2 ESCAPE '!'
                       OR telefone ILIKE $2 ESCAPE '!'
                       OR email ILIKE $2 ESCAPE '!')`;

  const { rows: contagem } = await pool.query(
    `SELECT count(*)::int AS total FROM customers WHERE ${filtro}`,
    [organizationId, padraoBusca]
  );
  // ORDENACOES[ordem] vem da lista fixa validada em validarConsulta.
  const ordenacao = `${ORDENACOES[ordem]} ${direcao === 'desc' ? 'DESC' : 'ASC'}, id ASC`;
  const { rows } = await pool.query(
    `SELECT ${COLUNAS_CLIENTE} FROM customers
      WHERE ${filtro}
      ORDER BY ${ordenacao}
      LIMIT $3 OFFSET $4`,
    [organizationId, padraoBusca, limit, (page - 1) * limit]
  );
  return { items: rows.map(montarCliente), total: contagem[0].total, page, limit };
}

async function listarEnderecos(executor, organizationId, clienteId) {
  const { rows } = await executor.query(
    `SELECT ${COLUNAS_ENDERECO} FROM customer_addresses
      WHERE customer_id = $1 AND organization_id = $2
      ORDER BY principal DESC, id ASC`,
    [clienteId, organizationId]
  );
  return rows.map(montarEndereco);
}

/** Cliente da loja com os endereços, ou null (outra loja e anonimizado também devolvem null). */
async function buscarCliente(pool, organizationId, id) {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS_CLIENTE} FROM customers
      WHERE id = $1 AND organization_id = $2 AND anonimizado_em IS NULL`,
    [id, organizationId]
  );
  if (!rows[0]) return null;
  return { ...montarCliente(rows[0]), enderecos: await listarEnderecos(pool, organizationId, id) };
}

/** Cria o cliente. Telefone repetido na loja (ativo) responde 409 com mensagem genérica. */
async function criarCliente(pool, organizationId, corpo, usuarioId) {
  const dados = validarDadosCliente(corpo, { criacao: true });
  return emTransacao(pool, async (cliente) => {
    let linha;
    try {
      const { rows } = await cliente.query(
        `INSERT INTO customers
           (organization_id, nome, telefone, email, data_nascimento, observacoes, aceita_marketing)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING ${COLUNAS_CLIENTE}`,
        [organizationId, dados.nome, dados.telefone, dados.email, dados.data_nascimento,
          dados.observacoes, dados.aceita_marketing]
      );
      linha = rows[0];
    } catch (erro) {
      if (ehTelefoneDuplicado(erro)) throw regraDeNegocio(MSG_TELEFONE_EM_USO, 409);
      throw erro;
    }
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'cliente_criado',
      detalhes: { cliente_id: Number(linha.id) },
    });
    return montarCliente(linha);
  });
}

/** Edição parcial. Grava e registra só quando algum campo muda de fato. */
async function atualizarCliente(pool, organizationId, id, corpo, usuarioId) {
  const dados = validarDadosCliente(corpo, { criacao: false });
  return emTransacao(pool, async (cliente) => {
    const atual = await travarCliente(cliente, organizationId, id);
    const escolher = (chave) => (Object.hasOwn(dados, chave) ? dados[chave] : atual[chave]);
    const novo = {
      nome: escolher('nome'),
      telefone: escolher('telefone'),
      email: escolher('email'),
      data_nascimento: escolher('data_nascimento'),
      observacoes: escolher('observacoes'),
      aceita_marketing: escolher('aceita_marketing'),
    };
    const campos = Object.keys(novo).filter((chave) => novo[chave] !== atual[chave]);
    if (campos.length === 0) return montarCliente(atual);

    let linha;
    try {
      const { rows } = await cliente.query(
        `UPDATE customers
            SET nome = $1, telefone = $2, email = $3, data_nascimento = $4,
                observacoes = $5, aceita_marketing = $6, updated_at = now()
          WHERE id = $7 AND organization_id = $8
        RETURNING ${COLUNAS_CLIENTE}`,
        [novo.nome, novo.telefone, novo.email, novo.data_nascimento, novo.observacoes,
          novo.aceita_marketing, id, organizationId]
      );
      linha = rows[0];
    } catch (erro) {
      if (ehTelefoneDuplicado(erro)) throw regraDeNegocio(MSG_TELEFONE_EM_USO, 409);
      throw erro;
    }
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'cliente_atualizado',
      detalhes: { cliente_id: id, campos },
    });
    return montarCliente(linha);
  });
}

/**
 * Anonimiza o cliente (LGPD). Apaga endereços e dados pessoais, marca anonimizado_em e
 * ativo = false. Idempotente: repetir a chamada não muda nada e responde o mesmo.
 * Cliente de outra loja ou inexistente: 404.
 */
async function anonimizarCliente(pool, organizationId, id, usuarioId) {
  return emTransacao(pool, async (cliente) => {
    const { rows } = await cliente.query(
      'SELECT id, anonimizado_em FROM customers WHERE id = $1 AND organization_id = $2 FOR UPDATE',
      [id, organizationId]
    );
    if (!rows[0]) throw regraDeNegocio(MSG_NAO_ENCONTRADO, 404);
    if (rows[0].anonimizado_em !== null) return { ok: true };

    await cliente.query(
      `UPDATE customers
          SET nome = $1, telefone = NULL, email = NULL, data_nascimento = NULL,
              observacoes = NULL, aceita_marketing = false, ativo = false,
              anonimizado_em = now(), updated_at = now()
        WHERE id = $2 AND organization_id = $3`,
      [NOME_ANONIMIZADO, id, organizationId]
    );
    await cliente.query(
      'DELETE FROM customer_addresses WHERE customer_id = $1 AND organization_id = $2',
      [id, organizationId]
    );
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'cliente_anonimizado',
      detalhes: { cliente_id: id },
    });
    return { ok: true };
  });
}

/** Cria endereço. Se vier principal, o anterior principal do cliente deixa de ser. */
async function criarEndereco(pool, organizationId, clienteId, corpo, usuarioId) {
  const dados = validarDadosEndereco(corpo, { criacao: true });
  return emTransacao(pool, async (cliente) => {
    await travarCliente(cliente, organizationId, clienteId);
    if (dados.principal) {
      await cliente.query(
        `UPDATE customer_addresses SET principal = false, updated_at = now()
          WHERE customer_id = $1 AND organization_id = $2 AND principal`,
        [clienteId, organizationId]
      );
    }
    const { rows } = await cliente.query(
      `INSERT INTO customer_addresses
         (organization_id, customer_id, apelido, logradouro, numero, complemento,
          bairro, cidade, uf, cep, principal)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING ${COLUNAS_ENDERECO}`,
      [organizationId, clienteId, dados.apelido ?? null, dados.logradouro, dados.numero ?? null,
        dados.complemento ?? null, dados.bairro ?? null, dados.cidade ?? null, dados.uf ?? null,
        dados.cep ?? null, dados.principal]
    );
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'cliente_endereco_alterado',
      detalhes: { cliente_id: clienteId, endereco_id: Number(rows[0].id), acao: 'criado' },
    });
    return montarEndereco(rows[0]);
  });
}

/** Edita endereço do cliente. Endereço de outro cliente ou de outra loja: 404. */
async function atualizarEndereco(pool, organizationId, clienteId, enderecoId, corpo, usuarioId) {
  const dados = validarDadosEndereco(corpo, { criacao: false });
  return emTransacao(pool, async (cliente) => {
    await travarCliente(cliente, organizationId, clienteId);
    const { rows: atuais } = await cliente.query(
      `SELECT ${COLUNAS_ENDERECO} FROM customer_addresses
        WHERE id = $1 AND customer_id = $2 AND organization_id = $3
        FOR UPDATE`,
      [enderecoId, clienteId, organizationId]
    );
    if (!atuais[0]) throw regraDeNegocio(MSG_ENDERECO_NAO_ENCONTRADO, 404);
    const atual = atuais[0];

    if (dados.principal === true) {
      await cliente.query(
        `UPDATE customer_addresses SET principal = false, updated_at = now()
          WHERE customer_id = $1 AND organization_id = $2 AND principal AND id <> $3`,
        [clienteId, organizationId, enderecoId]
      );
    }

    const escolher = (chave) => (Object.hasOwn(dados, chave) ? dados[chave] : atual[chave]);
    const { rows } = await cliente.query(
      `UPDATE customer_addresses
          SET apelido = $1, logradouro = $2, numero = $3, complemento = $4, bairro = $5,
              cidade = $6, uf = $7, cep = $8, principal = $9, updated_at = now()
        WHERE id = $10 AND customer_id = $11 AND organization_id = $12
        RETURNING ${COLUNAS_ENDERECO}`,
      [escolher('apelido'), escolher('logradouro'), escolher('numero'), escolher('complemento'),
        escolher('bairro'), escolher('cidade'), escolher('uf'), escolher('cep'), escolher('principal'),
        enderecoId, clienteId, organizationId]
    );
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'cliente_endereco_alterado',
      detalhes: { cliente_id: clienteId, endereco_id: enderecoId, acao: 'atualizado' },
    });
    return montarEndereco(rows[0]);
  });
}

/** Apaga endereço do cliente (exclusão física, é dado pessoal). 404 se não for do cliente da loja. */
async function removerEndereco(pool, organizationId, clienteId, enderecoId, usuarioId) {
  return emTransacao(pool, async (cliente) => {
    await travarCliente(cliente, organizationId, clienteId);
    const { rows } = await cliente.query(
      `DELETE FROM customer_addresses
        WHERE id = $1 AND customer_id = $2 AND organization_id = $3
        RETURNING id`,
      [enderecoId, clienteId, organizationId]
    );
    if (!rows[0]) throw regraDeNegocio(MSG_ENDERECO_NAO_ENCONTRADO, 404);
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'cliente_endereco_alterado',
      detalhes: { cliente_id: clienteId, endereco_id: enderecoId, acao: 'removido' },
    });
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// Importação e exportação CSV
// ---------------------------------------------------------------------------

/**
 * Lê uma linha do CSV. Devolve { dados } ou { motivo } (texto genérico, sem o dado da linha).
 * `indice(nome)` devolve a posição da coluna no cabeçalho, ou -1 se ela não existe.
 */
function lerLinhaImportacao(campos, indice, totalColunas) {
  const sobra = campos.slice(totalColunas);
  if (sobra.some((c) => c.trim() !== '')) {
    return { motivo: 'Número de colunas diferente do cabeçalho.' };
  }
  const valor = (nome) => {
    const posicao = indice(nome);
    return posicao < 0 ? '' : (campos[posicao] ?? '').trim();
  };

  const nome = valor('nome');
  if (nome === '' || nome.length > TAMANHO_MAX_NOME) {
    return { motivo: 'Nome obrigatório (até 120 caracteres).' };
  }

  let telefone = null;
  if (valor('telefone') !== '') {
    telefone = normalizarTelefone(valor('telefone'));
    if (telefone === null) return { motivo: 'Telefone inválido.' };
  }

  let email = null;
  if (valor('email') !== '') {
    email = normalizarEmail(valor('email'));
    if (email === null) return { motivo: 'E-mail inválido.' };
  }

  let dataNascimento = null;
  if (valor('data_nascimento') !== '') {
    dataNascimento = normalizarData(valor('data_nascimento'));
    if (dataNascimento === null) {
      return { motivo: 'Data de nascimento inválida (use AAAA-MM-DD ou DD/MM/AAAA).' };
    }
  }

  return { dados: { nome, telefone, email, data_nascimento: dataNascimento } };
}

/**
 * Importa clientes de um CSV em UM lote (uma transação). Linha com problema de dado é
 * ignorada e relatada por número de linha; erro do banco aborta o lote inteiro (nada gravado).
 * `simular = true` só relata o que seria criado, sem gravar.
 * Devolve { criados, ignorados: [{ linha, motivo }], simulado }.
 */
async function importarClientes(pool, organizationId, texto, { simular = false, usuarioId = null } = {}) {
  if (typeof texto !== 'string' || texto.trim() === '') throw regraDeNegocio('Arquivo vazio.');
  if (Buffer.byteLength(texto, 'utf8') > MAX_BYTES_IMPORTACAO) {
    throw regraDeNegocio('Arquivo maior que 1 MB.', 413);
  }

  let registros;
  try {
    registros = parsearCsv(texto);
  } catch (erro) {
    if (erro instanceof ErroCsv) throw regraDeNegocio('Arquivo CSV inválido: aspas não fechadas.');
    throw erro;
  }

  const [cabecalho, ...restante] = registros;
  const colunas = cabecalho ? cabecalho.campos.map((c) => c.trim().toLowerCase()) : [];
  if (!colunas.includes('nome')) {
    throw regraDeNegocio('Cabeçalho inválido: a primeira linha precisa ter a coluna nome (telefone, email e data_nascimento são opcionais).');
  }
  const indice = (nome) => colunas.indexOf(nome);

  const linhas = restante.filter((r) => r.campos.some((c) => c.trim() !== ''));
  if (linhas.length > MAX_LINHAS_IMPORTACAO) {
    throw regraDeNegocio(`Arquivo com mais de ${MAX_LINHAS_IMPORTACAO} linhas.`);
  }

  const ignorados = [];
  const aceitos = [];
  const telefonesDoArquivo = new Set();
  for (const registro of linhas) {
    const { dados, motivo } = lerLinhaImportacao(registro.campos, indice, colunas.length);
    if (motivo) {
      ignorados.push({ linha: registro.linha, motivo });
      continue;
    }
    if (dados.telefone !== null) {
      if (telefonesDoArquivo.has(dados.telefone)) {
        ignorados.push({ linha: registro.linha, motivo: 'Telefone repetido no arquivo.' });
        continue;
      }
      telefonesDoArquivo.add(dados.telefone);
    }
    aceitos.push({ linha: registro.linha, ...dados });
  }

  // Telefones que já existem na loja (ativos) são ignorados, não derrubam o lote.
  const telefones = aceitos.map((a) => a.telefone).filter((t) => t !== null);
  if (telefones.length > 0) {
    const { rows } = await pool.query(
      `SELECT telefone FROM customers
        WHERE organization_id = $1 AND anonimizado_em IS NULL AND telefone = ANY($2::text[])`,
      [organizationId, telefones]
    );
    const existentes = new Set(rows.map((r) => r.telefone));
    for (let i = aceitos.length - 1; i >= 0; i--) {
      if (aceitos[i].telefone !== null && existentes.has(aceitos[i].telefone)) {
        ignorados.push({ linha: aceitos[i].linha, motivo: 'Telefone já cadastrado nesta loja.' });
        aceitos.splice(i, 1);
      }
    }
  }
  ignorados.sort((a, b) => a.linha - b.linha);

  if (simular) return { criados: aceitos.length, ignorados, simulado: true };

  return emTransacao(pool, async (cliente) => {
    for (const aceito of aceitos) {
      try {
        await cliente.query(
          `INSERT INTO customers (organization_id, nome, telefone, email, data_nascimento)
           VALUES ($1, $2, $3, $4, $5)`,
          [organizationId, aceito.nome, aceito.telefone, aceito.email, aceito.data_nascimento]
        );
      } catch (erro) {
        if (ehTelefoneDuplicado(erro)) {
          throw regraDeNegocio('Conflito ao gravar a importação: tente de novo.', 409);
        }
        throw erro;
      }
    }
    await registrarAtividade(cliente, {
      organizationId,
      usuarioId,
      acao: 'clientes_importados',
      detalhes: { criados: aceitos.length, ignorados: ignorados.length },
    });
    return { criados: aceitos.length, ignorados, simulado: false };
  });
}

/** CSV dos clientes ativos da loja. Registra a exportação em activity_logs (sem os dados). */
async function exportarClientes(pool, organizationId, usuarioId) {
  const { rows } = await pool.query(
    `SELECT nome, telefone, email, to_char(data_nascimento, 'YYYY-MM-DD') AS data_nascimento,
            observacoes, aceita_marketing
       FROM customers
      WHERE organization_id = $1 AND anonimizado_em IS NULL
      ORDER BY id ASC`,
    [organizationId]
  );
  const linhas = rows.map((r) => [
    r.nome,
    r.telefone ?? '',
    r.email ?? '',
    r.data_nascimento ?? '',
    r.observacoes ?? '',
    r.aceita_marketing ? 'sim' : 'nao',
  ]);
  await registrarAtividade(pool, {
    organizationId,
    usuarioId,
    acao: 'clientes_exportados',
    detalhes: { quantidade: rows.length },
  });
  return gerarCsv(CABECALHO_EXPORTACAO, linhas, ';');
}

module.exports = {
  listarEnderecos,
  // Normalização pura (testada direto)
  normalizarTelefone,
  normalizarEmail,
  normalizarCep,
  normalizarData,
  normalizarUf,
  escaparLike,
  validarDadosCliente,
  validarDadosEndereco,
  validarConsulta,
  // Casos de uso
  listarClientes,
  buscarCliente,
  criarCliente,
  atualizarCliente,
  anonimizarCliente,
  criarEndereco,
  atualizarEndereco,
  removerEndereco,
  importarClientes,
  exportarClientes,
  // Constantes
  MSG_DADOS,
  MSG_NAO_ENCONTRADO,
  MSG_ENDERECO_NAO_ENCONTRADO,
  MSG_TELEFONE_EM_USO,
  NOME_ANONIMIZADO,
  MAX_LINHAS_IMPORTACAO,
  MAX_BYTES_IMPORTACAO,
  UFS,
};
