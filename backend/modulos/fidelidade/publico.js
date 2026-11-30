'use strict';
/**
 * Lado do cliente (QR da embalagem). Nada aqui devolve dado de alguém por WhatsApp digitado:
 * o aparelho recebe um token opaco no cadastro (só o hash fica no banco) e toda consulta,
 * validação de código e resgate exigem esse token. Loja resolvida por slug.
 * Limite: 5 tentativas ERRADAS por 15 min, por IP e por WhatsApp/cliente (só falhas contam).
 */
const { ErroFidelidade, normalizarWhatsapp, gerarTexto, hashToken, novoToken } = require('./comum');
const { obterOuCriarConfig } = require('./servico');

const MAX_FALHAS = 5;
const JANELA_MIN = 15;

// ---------------------------------------------------------------------------
// Loja e limite
// ---------------------------------------------------------------------------

/** slug -> organização ativa. Sem slug: a única loja ativa (ou FIDELIDADE_LOJA_PADRAO). */
async function resolverLoja(pool, slug) {
  const pedido = String(slug || process.env.FIDELIDADE_LOJA_PADRAO || '').trim().toLowerCase();
  if (pedido) {
    const { rows } = await pool.query(
      'SELECT id, nome, slug FROM organizations WHERE slug = $1 AND ativa = true',
      [pedido]
    );
    if (rows.length === 0) throw new ErroFidelidade('Loja não encontrada.', 404);
    return { id: Number(rows[0].id), nome: rows[0].nome, slug: rows[0].slug };
  }
  const { rows } = await pool.query('SELECT id, nome, slug FROM organizations WHERE ativa = true ORDER BY id LIMIT 2');
  if (rows.length === 0) throw new ErroFidelidade('Nenhuma loja ativa configurada.', 404);
  if (rows.length > 1) throw new ErroFidelidade('Loja não informada. Use o link do cartão da loja.', 400);
  return { id: Number(rows[0].id), nome: rows[0].nome, slug: rows[0].slug };
}

async function verificarLimite(pool, chaves) {
  for (const chave of chaves.filter(Boolean)) {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM fidelidade_tentativas
        WHERE chave = $1 AND criada_em > now() - make_interval(mins => $2)`,
      [chave, JANELA_MIN]
    );
    if (rows[0].n >= MAX_FALHAS) {
      throw new ErroFidelidade('Muitas tentativas erradas. Aguarde 15 minutos e tente de novo.', 429);
    }
  }
}

async function registrarFalha(pool, chaves) {
  for (const chave of chaves.filter(Boolean)) {
    await pool.query('INSERT INTO fidelidade_tentativas (chave) VALUES ($1)', [chave]);
  }
  await pool.query(`DELETE FROM fidelidade_tentativas WHERE criada_em < now() - interval '1 day'`);
}

function chavesIp(ip) {
  return [`ip:${ip || 'desconhecido'}`];
}

// ---------------------------------------------------------------------------
// Config, cadastro, cartão
// ---------------------------------------------------------------------------

function configPublica(config) {
  return {
    nome_promocao: config.nome_promocao,
    selos_necessarios: config.selos_necessarios,
    descricao_premio: config.descricao_premio,
    validade_codigo_dias: config.validade_codigo_dias,
    ativo: config.ativo,
  };
}

async function consultarConfig(pool, slug) {
  const loja = await resolverLoja(pool, slug);
  const config = await obterOuCriarConfig(pool, loja.id);
  return { loja: { nome: loja.nome, slug: loja.slug }, config: configPublica(config) };
}

async function garantirCustomer(db, organizationId, nome, whatsapp) {
  const { rows } = await db.query(
    `INSERT INTO customers (organization_id, nome, telefone)
     VALUES ($1, $2, $3)
     ON CONFLICT (organization_id, telefone) WHERE telefone IS NOT NULL AND anonimizado_em IS NULL
     DO UPDATE SET updated_at = now()
     RETURNING id`,
    [organizationId, nome, whatsapp]
  );
  return Number(rows[0].id);
}

function montarCartao(cliente, config, resgateAberto) {
  const faltam = Math.max(0, config.selos_necessarios - cliente.selos_atuais);
  return {
    cliente: {
      nome: cliente.nome,
      selos_atuais: cliente.selos_atuais,
      faltam,
      premio_disponivel: faltam === 0,
    },
    config: configPublica(config),
    resgate_aberto: resgateAberto
      ? { codigo: resgateAberto.codigo, gerado_em: resgateAberto.gerado_em, descricao_premio: resgateAberto.descricao_premio }
      : null,
  };
}

async function resgateEmAberto(db, clienteId) {
  const { rows } = await db.query(
    `SELECT codigo, gerado_em, descricao_premio FROM fidelidade_resgates
      WHERE cliente_id = $1 AND usado_em IS NULL ORDER BY gerado_em DESC LIMIT 1`,
    [clienteId]
  );
  return rows[0] || null;
}

async function cadastrar(pool, { slug, nome, whatsapp, ip }) {
  const loja = await resolverLoja(pool, slug);
  const config = await obterOuCriarConfig(pool, loja.id);
  if (!config.ativo) throw new ErroFidelidade('O Cartão Fidelidade está pausado no momento.', 403);

  const nomeLimpo = String(nome || '').trim();
  if (nomeLimpo.length < 2 || nomeLimpo.length > 120) throw new ErroFidelidade('Informe seu nome (mínimo 2 letras).', 400);
  const wa = normalizarWhatsapp(whatsapp);
  const chaves = [...chavesIp(ip), `wa:${loja.id}:${wa}`];
  await verificarLimite(pool, chaves);

  const token = novoToken();
  const customerId = await garantirCustomer(pool, loja.id, nomeLimpo, wa);
  const { rows } = await pool.query(
    `INSERT INTO fidelidade_clientes (organization_id, nome, whatsapp, token_hash, customer_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (organization_id, whatsapp) DO NOTHING
     RETURNING id, nome, selos_atuais`,
    [loja.id, nomeLimpo, wa, hashToken(token), customerId]
  );
  if (rows.length === 0) {
    // Já existe: nunca entrega token nem dados. A Camila gera um link de acesso no painel.
    await registrarFalha(pool, chaves);
    throw new ErroFidelidade(
      'Este WhatsApp já tem cadastro. Peça à loja o link de acesso do seu cartão.',
      409
    );
  }
  return { token, ...montarCartao(rows[0], config, null) };
}

/** Cliente pelo token (ou erro 401). Conta falha por IP quando o token não existe. */
async function clientePorToken(pool, token, ip) {
  const t = String(token || '').trim();
  if (t.length < 20 || t.length > 200) {
    throw new ErroFidelidade('Cadastro não encontrado neste aparelho. Cadastre-se de novo.', 401);
  }
  await verificarLimite(pool, chavesIp(ip));
  const { rows } = await pool.query(
    `SELECT id, organization_id, nome, whatsapp, selos_atuais, customer_id
       FROM fidelidade_clientes WHERE token_hash = $1`,
    [hashToken(t)]
  );
  if (rows.length === 0) {
    await registrarFalha(pool, chavesIp(ip));
    throw new ErroFidelidade('Cadastro não encontrado neste aparelho. Cadastre-se de novo.', 401);
  }
  return { ...rows[0], organization_id: Number(rows[0].organization_id) };
}

async function cartao(pool, token, ip) {
  const cliente = await clientePorToken(pool, token, ip);
  const config = await obterOuCriarConfig(pool, cliente.organization_id);
  return montarCartao(cliente, config, await resgateEmAberto(pool, cliente.id));
}

// ---------------------------------------------------------------------------
// Validar código (1 código = 1 selo) e resgatar prêmio
// ---------------------------------------------------------------------------

async function validarCodigo(pool, token, codigoBruto, ip) {
  const cliente = await clientePorToken(pool, token, ip);
  const config = await obterOuCriarConfig(pool, cliente.organization_id);
  if (!config.ativo) throw new ErroFidelidade('O Cartão Fidelidade está pausado no momento.', 403);

  const chaves = [...chavesIp(ip), `cli:${cliente.id}`];
  await verificarLimite(pool, chaves);

  const codigo = String(codigoBruto || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(codigo)) {
    await registrarFalha(pool, chaves);
    throw new ErroFidelidade('Código inválido. Digite os 4 caracteres anotados na sua compra.', 400);
  }

  const client = await pool.connect();
  let falha = null;
  try {
    await client.query('BEGIN');
    // Queima atômica: só um UPDATE vence, mesmo com requisições simultâneas.
    const { rows } = await client.query(
      `UPDATE fidelidade_codigos
          SET usado_em = now(), usado_por_cliente_id = $3
        WHERE organization_id = $1 AND codigo = $2
          AND usado_em IS NULL AND cancelado_em IS NULL AND expira_em > now()
        RETURNING id, pedido_id`,
      [cliente.organization_id, codigo, cliente.id]
    );
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      const { rows: motivo } = await pool.query(
        `SELECT usado_em, cancelado_em, expira_em <= now() AS expirado
           FROM fidelidade_codigos WHERE organization_id = $1 AND codigo = $2`,
        [cliente.organization_id, codigo]
      );
      let msg = 'Código não encontrado. Confira os 4 caracteres e tente de novo.';
      if (motivo[0]) {
        if (motivo[0].usado_em) msg = 'Este código já foi usado.';
        else if (motivo[0].cancelado_em) msg = 'Este código foi cancelado pela loja.';
        else if (motivo[0].expirado) msg = 'Este código expirou. A validade é de 15 dias.';
      }
      falha = new ErroFidelidade(msg, 400);
    } else {
      const pedidoId = rows[0].pedido_id;
      if (pedidoId) {
        // A venda passa a ser deste cliente (customers + orders.customer_id).
        let customerId = cliente.customer_id ? Number(cliente.customer_id) : null;
        if (!customerId) {
          customerId = await garantirCustomer(client, cliente.organization_id, cliente.nome, cliente.whatsapp);
          await client.query('UPDATE fidelidade_clientes SET customer_id = $2 WHERE id = $1', [cliente.id, customerId]);
        }
        await client.query(
          `UPDATE orders SET customer_id = $3, updated_at = now()
            WHERE id = $1 AND organization_id = $2 AND customer_id IS NULL`,
          [pedidoId, cliente.organization_id, customerId]
        );
      }
      await client.query(
        `UPDATE fidelidade_clientes
            SET selos_atuais = selos_atuais + 1, total_selos_historico = total_selos_historico + 1,
                ultima_pontuacao_em = now()
          WHERE id = $1`,
        [cliente.id]
      );
      await client.query(
        `INSERT INTO fidelidade_movimentos (organization_id, cliente_id, tipo, quantidade, codigo_id)
         VALUES ($1, $2, 'ganho', 1, $3)`,
        [cliente.organization_id, cliente.id, rows[0].id]
      );
      await client.query('COMMIT');
    }
  } catch (erro) {
    await client.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    client.release();
  }

  if (falha) {
    await registrarFalha(pool, chaves);
    throw falha;
  }
  return cartao(pool, token, ip);
}

async function resgatar(pool, token, ip) {
  const cliente = await clientePorToken(pool, token, ip);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const config = await obterOuCriarConfig(client, cliente.organization_id);
    const { rows } = await client.query(
      'SELECT id, selos_atuais FROM fidelidade_clientes WHERE id = $1 FOR UPDATE',
      [cliente.id]
    );
    if (rows[0].selos_atuais < config.selos_necessarios) {
      throw new ErroFidelidade(`Você tem ${rows[0].selos_atuais} de ${config.selos_necessarios} selos.`, 409);
    }
    let resgate = null;
    for (let i = 0; i < 20 && !resgate; i++) {
      const { rows: r } = await client.query(
        `INSERT INTO fidelidade_resgates (organization_id, cliente_id, codigo, selos_usados, descricao_premio)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (organization_id, codigo) DO NOTHING
         RETURNING codigo, gerado_em, descricao_premio`,
        [cliente.organization_id, cliente.id, gerarTexto(6), config.selos_necessarios, config.descricao_premio]
      );
      resgate = r[0] || null;
    }
    if (!resgate) throw new ErroFidelidade('Não foi possível gerar o código. Tente novamente.', 500);
    await client.query(
      `UPDATE fidelidade_clientes SET selos_atuais = selos_atuais - $2, total_resgates = total_resgates + 1
        WHERE id = $1`,
      [cliente.id, config.selos_necessarios]
    );
    await client.query(
      `INSERT INTO fidelidade_movimentos (organization_id, cliente_id, tipo, quantidade)
       VALUES ($1, $2, 'resgate', $3)`,
      [cliente.organization_id, cliente.id, -config.selos_necessarios]
    );
    await client.query('COMMIT');
    const atual = await cartao(pool, token, ip);
    return { ...atual, resgate };
  } catch (erro) {
    await client.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    client.release();
  }
}

module.exports = { resolverLoja, consultarConfig, cadastrar, cartao, validarCodigo, resgatar };
