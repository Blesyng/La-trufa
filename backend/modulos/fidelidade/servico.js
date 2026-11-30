'use strict';

const crypto = require('node:crypto');

// Alfabeto legível sem ambiguidade (sem 0, O, 1, I, L) -> 31 caracteres = 923.521 combinações
const ALFABETO = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

class ErroFidelidade extends Error {
  constructor(mensagem, status = 400) {
    super(mensagem);
    this.status = status;
  }
}

function normalizarWhatsapp(valor) {
  const digitos = String(valor || '').replace(/\D/g, '');
  if (!digitos) throw new ErroFidelidade('Informe um WhatsApp válido com DDD.', 400);
  const comDdi = digitos.startsWith('55') && digitos.length >= 12 ? digitos : `55${digitos}`;
  if (!/^55[0-9]{10,11}$/.test(comDdi)) {
    throw new ErroFidelidade('WhatsApp inválido. Use DDD + número (ex.: 11999998888).', 400);
  }
  return comDdi;
}

function gerarCodigo4() {
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += ALFABETO[crypto.randomInt(0, ALFABETO.length)];
  }
  return out;
}

async function obterOrganizacaoPadrao(pool) {
  const { rows } = await pool.query(
    'SELECT id FROM organizations WHERE ativa = true ORDER BY id ASC LIMIT 1'
  );
  if (rows.length === 0) {
    throw new ErroFidelidade('Nenhuma loja ativa configurada.', 404);
  }
  return Number(rows[0].id);
}

async function obterOuCriarConfig(pool, organizationId) {
  await pool.query(
    `INSERT INTO fidelidade_config (organization_id)
     VALUES ($1)
     ON CONFLICT (organization_id) DO NOTHING`,
    [organizationId]
  );
  const { rows } = await pool.query(
    `SELECT nome_promocao, selos_necessarios, descricao_premio, validade_codigo_dias, ativo, updated_at
     FROM fidelidade_config
     WHERE organization_id = $1`,
    [organizationId]
  );
  return rows[0];
}

async function atualizarConfig(pool, organizationId, dados) {
  const atual = await obterOuCriarConfig(pool, organizationId);
  const nomePromocao = dados.nome_promocao !== undefined ? String(dados.nome_promocao).trim() : atual.nome_promocao;
  const selosNecessarios = dados.selos_necessarios !== undefined ? Number(dados.selos_necessarios) : atual.selos_necessarios;
  const descricaoPremio = dados.descricao_premio !== undefined ? String(dados.descricao_premio).trim() : atual.descricao_premio;
  const validadeCodigoDias = dados.validade_codigo_dias !== undefined ? Number(dados.validade_codigo_dias) : atual.validade_codigo_dias;
  const ativo = dados.ativo !== undefined ? Boolean(dados.ativo) : atual.ativo;

  if (!nomePromocao) throw new ErroFidelidade('Nome da promoção é obrigatório.', 400);
  if (!Number.isInteger(selosNecessarios) || selosNecessarios < 1 || selosNecessarios > 100) {
    throw new ErroFidelidade('Selos necessários deve estar entre 1 e 100.', 400);
  }
  if (!descricaoPremio) throw new ErroFidelidade('Descrição do prêmio é obrigatória.', 400);
  if (!Number.isInteger(validadeCodigoDias) || validadeCodigoDias < 1 || validadeCodigoDias > 365) {
    throw new ErroFidelidade('Validade do código deve estar entre 1 e 365 dias.', 400);
  }

  const { rows } = await pool.query(
    `UPDATE fidelidade_config
     SET nome_promocao = $2,
         selos_necessarios = $3,
         descricao_premio = $4,
         validade_codigo_dias = $5,
         ativo = $6,
         updated_at = now()
     WHERE organization_id = $1
     RETURNING nome_promocao, selos_necessarios, descricao_premio, validade_codigo_dias, ativo, updated_at`,
    [organizationId, nomePromocao, selosNecessarios, descricaoPremio, validadeCodigoDias, ativo]
  );
  return rows[0];
}

async function gerarCodigos(pool, organizationId, { quantidade = 1, observacao = null } = {}) {
  const qtd = Number(quantidade);
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > 50) {
    throw new ErroFidelidade('Quantidade deve ser um inteiro entre 1 e 50.', 400);
  }
  const config = await obterOuCriarConfig(pool, organizationId);
  const obs = observacao ? String(observacao).trim().slice(0, 120) : null;
  const criados = [];

  for (let i = 0; i < qtd; i++) {
    let inserido = null;
    for (let tentativa = 0; tentativa < 10; tentativa++) {
      const codigo = gerarCodigo4();
      const { rows } = await pool.query(
        `INSERT INTO fidelidade_codigos (organization_id, codigo, expira_em, observacao)
         VALUES ($1, $2, now() + ($3 || ' days')::interval, $4)
         ON CONFLICT (organization_id, codigo) DO NOTHING
         RETURNING id, codigo, gerado_em, expira_em, observacao`,
        [organizationId, codigo, String(config.validade_codigo_dias), obs]
      );
      if (rows.length === 1) {
        inserido = rows[0];
        break;
      }
    }
    if (!inserido) throw new ErroFidelidade('Não foi possível gerar código único. Tente novamente.', 500);
    criados.push(inserido);
  }
  return criados;
}

async function listarCodigos(pool, organizationId) {
  const { rows } = await pool.query(
    `SELECT c.id, c.codigo, c.gerado_em, c.expira_em, c.usado_em, c.observacao,
            cl.nome AS usado_por_nome, cl.whatsapp AS usado_por_whatsapp
     FROM fidelidade_codigos c
     LEFT JOIN fidelidade_clientes cl ON cl.id = c.usado_por_cliente_id
     WHERE c.organization_id = $1
     ORDER BY c.gerado_em DESC
     LIMIT 100`,
    [organizationId]
  );
  return rows;
}

async function listarLeads(pool, organizationId) {
  const { rows } = await pool.query(
    `SELECT id, nome, whatsapp, selos_atuais, total_selos_historico, total_resgates, ultima_pontuacao_em, created_at
     FROM fidelidade_clientes
     WHERE organization_id = $1
     ORDER BY selos_atuais DESC, ultima_pontuacao_em DESC NULLS LAST, created_at DESC`,
    [organizationId]
  );
  return rows;
}

async function consultarCartaoPublico(pool, whatsappBruto) {
  const organizationId = await obterOrganizacaoPadrao(pool);
  const whatsapp = normalizarWhatsapp(whatsappBruto);
  const config = await obterOuCriarConfig(pool, organizationId);
  const { rows } = await pool.query(
    `SELECT id, nome, whatsapp, selos_atuais, total_selos_historico, total_resgates, ultima_pontuacao_em
     FROM fidelidade_clientes
     WHERE organization_id = $1 AND whatsapp = $2`,
    [organizationId, whatsapp]
  );
  return {
    config,
    cliente: rows[0] || null,
  };
}

async function pontuarPublico(pool, { nome, whatsapp, codigo }) {
  const organizationId = await obterOrganizacaoPadrao(pool);
  const config = await obterOuCriarConfig(pool, organizationId);
  if (!config.ativo) {
    throw new ErroFidelidade('A promoção de fidelidade está temporariamente pausada.', 403);
  }

  const nomeLimpo = String(nome || '').trim();
  if (nomeLimpo.length < 2 || nomeLimpo.length > 120) {
    throw new ErroFidelidade('Informe seu nome (mínimo 2 caracteres).', 400);
  }
  const whatsappNorm = normalizarWhatsapp(whatsapp);
  const codigoNorm = String(codigo || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(codigoNorm)) {
    throw new ErroFidelidade('Código inválido. Digite os 4 caracteres da embalagem.', 400);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Cria ou atualiza o lead pelo WhatsApp
    const { rows: clientesRows } = await client.query(
      `INSERT INTO fidelidade_clientes (organization_id, nome, whatsapp)
       VALUES ($1, $2, $3)
       ON CONFLICT (organization_id, whatsapp)
       DO UPDATE SET nome = EXCLUDED.nome
       RETURNING id, nome, whatsapp, selos_atuais, total_selos_historico, total_resgates`,
      [organizationId, nomeLimpo, whatsappNorm]
    );
    const cliente = clientesRows[0];

    // Validação e queima atômica do código (impede uso duplicado)
    const { rows: codigoRows } = await client.query(
      `UPDATE fidelidade_codigos
       SET usado_em = now(), usado_por_cliente_id = $3
       WHERE organization_id = $1
         AND codigo = $2
         AND usado_em IS NULL
         AND expira_em > now()
       RETURNING id, codigo`,
      [organizationId, codigoNorm, cliente.id]
    );

    if (codigoRows.length === 0) {
      await client.query('ROLLBACK');
      throw new ErroFidelidade('Código inválido, já utilizado ou expirado.', 400);
    }

    const { rows: atualizadoRows } = await client.query(
      `UPDATE fidelidade_clientes
       SET selos_atuais = selos_atuais + 1,
           total_selos_historico = total_selos_historico + 1,
           ultima_pontuacao_em = now()
       WHERE id = $1
       RETURNING id, nome, whatsapp, selos_atuais, total_selos_historico, total_resgates, ultima_pontuacao_em`,
      [cliente.id]
    );

    await client.query(
      `INSERT INTO fidelidade_movimentos (organization_id, cliente_id, tipo, quantidade, codigo_id)
       VALUES ($1, $2, 'ganho', 1, $3)`,
      [organizationId, cliente.id, codigoRows[0].id]
    );

    await client.query('COMMIT');
    return {
      config,
      cliente: atualizadoRows[0],
      premio_disponivel: atualizadoRows[0].selos_atuais >= config.selos_necessarios,
    };
  } catch (erro) {
    await client.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    client.release();
  }
}

async function resgatarPremio(pool, organizationId, clienteId) {
  const id = Number(clienteId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ErroFidelidade('Cliente inválido.', 400);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const config = await obterOuCriarConfig(client, organizationId);

    const { rows } = await client.query(
      `SELECT id, nome, whatsapp, selos_atuais, total_resgates
       FROM fidelidade_clientes
       WHERE id = $1 AND organization_id = $2
       FOR UPDATE`,
      [id, organizationId]
    );
    if (rows.length === 0) {
      throw new ErroFidelidade('Lead não encontrado.', 404);
    }
    const cliente = rows[0];
    if (cliente.selos_atuais < config.selos_necessarios) {
      throw new ErroFidelidade(
        `Cliente possui ${cliente.selos_atuais}/${config.selos_necessarios} selos.`,
        409
      );
    }

    const { rows: atualizado } = await client.query(
      `UPDATE fidelidade_clientes
       SET selos_atuais = selos_atuais - $2,
           total_resgates = total_resgates + 1
       WHERE id = $1
       RETURNING id, nome, whatsapp, selos_atuais, total_selos_historico, total_resgates, ultima_pontuacao_em`,
      [id, config.selos_necessarios]
    );

    await client.query(
      `INSERT INTO fidelidade_movimentos (organization_id, cliente_id, tipo, quantidade)
       VALUES ($1, $2, 'resgate', $3)`,
      [organizationId, id, -config.selos_necessarios]
    );

    await client.query('COMMIT');
    return atualizado[0];
  } catch (erro) {
    await client.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    client.release();
  }
}

module.exports = {
  ErroFidelidade,
  obterOuCriarConfig,
  atualizarConfig,
  gerarCodigos,
  listarCodigos,
  listarLeads,
  consultarCartaoPublico,
  pontuarPublico,
  resgatarPremio,
};
