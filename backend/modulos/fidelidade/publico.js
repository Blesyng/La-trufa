'use strict';
/**
 * Lado do cliente (QR da embalagem). Nada aqui devolve dado de alguém por WhatsApp digitado:
 * o aparelho recebe um token opaco no cadastro (só o hash fica no banco) e toda consulta,
 * validação de código e resgate exigem esse token. Loja resolvida por slug.
 * Limite: 5 tentativas ERRADAS por 15 min, por IP e por WhatsApp/cliente (só falhas contam).
 */
const { ErroFidelidade, normalizarWhatsapp, gerarTexto, hashToken, novoToken } = require('./comum');
const { obterOuCriarConfig } = require('./servico');

const JANELA_MIN = 15;

// ---------------------------------------------------------------------------
// Loja e limite
// ---------------------------------------------------------------------------

/** slug -> organização ativa. Sem slug: a única loja ativa (ou FIDELIDADE_LOJA_PADRAO). */
async function resolverLoja(pool, slug) {
  if (slug !== undefined && slug !== null && typeof slug !== 'string') {
    throw new ErroFidelidade('Parâmetro de loja inválido.', 400);
  }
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

/** Cada balde é { chave, max }: motivos diferentes não dividem contador (CGNAT/Wi-Fi da loja não bloqueia todas). */
async function verificarLimite(pool, baldes) {
  for (const { chave, max } of baldes) {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM fidelidade_tentativas
        WHERE chave = $1 AND criada_em > now() - make_interval(mins => $2)`,
      [chave, JANELA_MIN]
    );
    if (rows[0].n >= max) {
      throw new ErroFidelidade('Muitas tentativas erradas seguidas. Por segurança, aguarde 15 minutos e tente de novo.', 429);
    }
  }
}

async function registrarFalha(pool, baldes) {
  for (const { chave } of baldes) {
    await pool.query('INSERT INTO fidelidade_tentativas (chave) VALUES ($1)', [chave]);
  }
  await pool.query(`DELETE FROM fidelidade_tentativas WHERE criada_em < now() - interval '1 day'`);
}

const ipDe = (ip) => ip || 'desconhecido';
const baldesToken = (ip) => [{ chave: `token:ip:${ipDe(ip)}`, max: 10 }];
const baldesCodigo = (clienteId, ip) => [
  { chave: `codigo:cli:${clienteId}`, max: 5 },
  { chave: `codigo:ip:${ipDe(ip)}`, max: 30 },
];
const baldesCadastro = (lojaId, wa, ip) => [
  { chave: `cadastro:ip:${ipDe(ip)}`, max: 10 },
  { chave: `wa:${lojaId}:${wa}`, max: 5 },
];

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
    whatsapp_loja: config.whatsapp_loja ?? null,
    instagram_loja: config.instagram_loja ?? null,
    avaliacao_google_url: config.avaliacao_google_url ?? null,
    horario_funcionamento: config.horario_funcionamento ?? null,
    mensagem_cliente: config.mensagem_cliente ?? null,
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

async function resgateEmAberto(db, clienteId, organizationId) {
  const { rows } = await db.query(
    `SELECT codigo, gerado_em, descricao_premio FROM fidelidade_resgates
      WHERE cliente_id = $1 AND organization_id = $2 AND usado_em IS NULL ORDER BY gerado_em DESC LIMIT 1`,
    [clienteId, organizationId]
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
  const chaves = baldesCadastro(loja.id, wa, ip);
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
  await verificarLimite(pool, baldesToken(ip));
  const { rows } = await pool.query(
    `SELECT id, organization_id, nome, whatsapp, selos_atuais, customer_id
       FROM fidelidade_clientes WHERE token_hash = $1`,
    [hashToken(t)]
  );
  if (rows.length === 0) {
    await registrarFalha(pool, baldesToken(ip));
    throw new ErroFidelidade('Cadastro não encontrado neste aparelho. Cadastre-se de novo.', 401);
  }
  return {
    ...rows[0],
    id: Number(rows[0].id),
    organization_id: Number(rows[0].organization_id),
    customer_id: rows[0].customer_id === null ? null : Number(rows[0].customer_id),
  };
}

async function cartao(pool, token, ip) {
  const cliente = await clientePorToken(pool, token, ip);
  const config = await obterOuCriarConfig(pool, cliente.organization_id);
  return montarCartao(cliente, config, await resgateEmAberto(pool, cliente.id, cliente.organization_id));
}

// ---------------------------------------------------------------------------
// Cardápio público e histórico de pedidos do cliente
// ---------------------------------------------------------------------------

/**
 * Cardápio público do portal do cliente.
 *
 * Regra de visibilidade: na v1.2, novos sabores cadastrados na tela de produtos nascem com
 * `publicado_loja = false` por padrão. Para que todos os sabores ativos com preço definidos
 * pela confeiteira apareçam no cardápio sem depender de um toggle manual de publicação, esta
 * consulta retorna todos os produtos com `ativo = true` e `preco_centavos > 0` da loja,
 * priorizando na ordenação os marcados com `publicado_loja = true`.
 *
 * Nenhum dado interno de custo, margem, receita ou canal externo é exposto.
 * `disponivel_agora` (saldo > 0, calculado a partir de `stock_movements`, item_tipo = 'produto'); o saldo exato não é exposto. Antes: soma dos movimentos em `stock_movements` (item_tipo = 'produto'), sempre >= 0.
 */
async function listarCardapio(pool, slug) {
  const loja = await resolverLoja(pool, slug);
  const config = await obterOuCriarConfig(pool, loja.id);
  const { rows } = await pool.query(
    `SELECT p.id, p.nome, p.descricao,
            COALESCE(NULLIF(r.categoria, 'Outros'), NULLIF(p.categoria, 'Outros'), r.categoria, p.categoria, 'Outros') AS categoria,
            p.preco_centavos, p.foto,
            FLOOR(GREATEST(0, COALESCE(sm.saldo_milesimos, 0)) / 1000)::int AS saldo_unidades
       FROM products p
       LEFT JOIN recipes r
         ON r.id = p.receita_id AND r.organization_id = p.organization_id
       LEFT JOIN (
         SELECT item_id, SUM(delta_milesimos) AS saldo_milesimos
           FROM stock_movements
          WHERE organization_id = $1 AND item_tipo = 'produto'
          GROUP BY item_id
       ) sm ON sm.item_id = p.id
      WHERE p.organization_id = $1 AND p.ativo = true AND p.preco_centavos > 0
      ORDER BY p.publicado_loja DESC, categoria ASC, lower(p.nome) ASC, p.id ASC`,
    [loja.id]
  );

  return {
    loja: loja.nome,
    config: {
      nome_promocao: config.nome_promocao,
      whatsapp_loja: config.whatsapp_loja ?? null,
      instagram_loja: config.instagram_loja ?? null,
      avaliacao_google_url: config.avaliacao_google_url ?? null,
      horario_funcionamento: config.horario_funcionamento ?? null,
      mensagem_cliente: config.mensagem_cliente ?? null,
    },
    produtos: rows.map((p) => ({
      id: Number(p.id),
      nome: p.nome,
      descricao: p.descricao ?? null,
      categoria: p.categoria,
      preco_centavos: Number(p.preco_centavos),
      foto: p.foto ?? null,
      disponivel_agora: Number(p.saldo_unidades) > 0,
    })),
  };
}

/**
 * Últimos 20 pedidos do cliente autenticado exclusivamente pelo token opaco.
 * Só pedidos ligados a códigos validados por ESTE cartão (usado_por_cliente_id). NÃO usa customer_id:
 * o WhatsApp digitado no cadastro pode ser de outra pessoa. Sempre restritos à `organization_id` do token. Nenhum dado de custo ou de outros clientes sai daqui.
 */
async function listarPedidosCliente(pool, token, ip) {
  const cliente = await clientePorToken(pool, token, ip);
  const { rows: pedidos } = await pool.query(
    `SELECT o.id, o.numero, o.created_at AS criado_em, o.status, o.canal, o.total_centavos
       FROM orders o
      WHERE o.organization_id = $1
        AND EXISTS (
          SELECT 1
            FROM fidelidade_codigos c
           WHERE c.organization_id = o.organization_id
             AND c.pedido_id = o.id
             AND c.usado_por_cliente_id = $2
        )
      ORDER BY o.created_at DESC, o.id DESC
      LIMIT 20`,
    [cliente.organization_id, cliente.id]
  );

  if (pedidos.length === 0) return { pedidos: [] };

  const ids = pedidos.map((p) => Number(p.id));
  const { rows: itens } = await pool.query(
    `SELECT order_id, nome_produto, quantidade, preco_unitario_centavos
       FROM order_items
      WHERE organization_id = $1 AND order_id = ANY($2::bigint[])
      ORDER BY order_id ASC, id ASC`,
    [cliente.organization_id, ids]
  );

  const itensPorPedido = new Map();
  for (const item of itens) {
    const orderId = Number(item.order_id);
    if (!itensPorPedido.has(orderId)) itensPorPedido.set(orderId, []);
    itensPorPedido.get(orderId).push({
      nome_produto: item.nome_produto,
      quantidade: Number(item.quantidade),
      preco_unitario_centavos: Number(item.preco_unitario_centavos),
    });
  }

  return {
    pedidos: pedidos.map((p) => {
      const id = Number(p.id);
      return {
        id,
        numero: Number(p.numero),
        criado_em: p.criado_em,
        status: p.status,
        canal: p.canal,
        total_centavos: Number(p.total_centavos),
        itens: itensPorPedido.get(id) || [],
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Validar código (1 código = 1 selo) e resgatar prêmio
// ---------------------------------------------------------------------------

const primeiroNome = (nome) => String(nome).trim().split(/\s+/)[0].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

async function validarCodigo(pool, token, codigoBruto, ip) {
  const cliente = await clientePorToken(pool, token, ip);
  const config = await obterOuCriarConfig(pool, cliente.organization_id);
  if (!config.ativo) throw new ErroFidelidade('O Cartão Fidelidade está pausado no momento.', 403);

  const chaves = baldesCodigo(cliente.id, ip);
  await verificarLimite(pool, chaves);

  const codigo = String(codigoBruto || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(codigo)) {
    await registrarFalha(pool, chaves);
    throw new ErroFidelidade('O código precisa ter 4 letras ou números (sem espaços ou símbolos). Confira o que está anotado na sua compra.', 400);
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
          AND NOT EXISTS (SELECT 1 FROM orders o
                           WHERE o.id = fidelidade_codigos.pedido_id AND o.organization_id = fidelidade_codigos.organization_id
                             AND o.status = 'cancelado')
        RETURNING id, pedido_id`,
      [cliente.organization_id, codigo, cliente.id]
    );
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      // Na mesma conexão: pedir outra ao pool segurando esta trava o servidor quando várias recusas coincidem.
      const { rows: motivo } = await client.query(
        `SELECT c.usado_em, c.cancelado_em, c.expira_em <= now() AS expirado,
                to_char(c.expira_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') AS expira_dia,
                EXISTS (SELECT 1 FROM orders o WHERE o.id = c.pedido_id AND o.organization_id = c.organization_id
                           AND o.status = 'cancelado') AS venda_cancelada
           FROM fidelidade_codigos c WHERE c.organization_id = $1 AND c.codigo = $2`,
        [cliente.organization_id, codigo]
      );
      let msg = 'Código não encontrado. Confira os 4 caracteres anotados na sua compra e tente de novo.';
      if (motivo[0]) {
        if (motivo[0].usado_em) msg = 'Este código já foi usado e não vale mais um selo. Cada código vale uma única vez.';
        else if (motivo[0].cancelado_em) msg = 'Este código foi cancelado pela loja. Fale com a loja se achar que é um engano.';
        else if (motivo[0].venda_cancelada) msg = 'Esta compra foi cancelada, então o código não vale selo. Fale com a loja se achar que é um engano.';
        else if (motivo[0].expirado) msg = `Este código expirou em ${motivo[0].expira_dia}. Fale com a loja se achar que é um engano.`;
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
        // Também troca o comprador anotado só pelo nome (sem telefone) quando o primeiro nome é o mesmo:
        // é a mesma pessoa, agora com o cadastro completo. Nome diferente (presente) fica como está.
        const { rows: anotado } = await client.query(
          `SELECT c.nome, c.telefone FROM orders o JOIN customers c ON c.id = o.customer_id AND c.organization_id = o.organization_id
            WHERE o.id = $1 AND o.organization_id = $2`,
          [pedidoId, cliente.organization_id]
        );
        const mesmo = anotado[0] && anotado[0].telefone === null
          && primeiroNome(anotado[0].nome) === primeiroNome(cliente.nome);
        if (!anotado[0] || mesmo) {
          await client.query(
            'UPDATE orders SET customer_id = $3, updated_at = now() WHERE id = $1 AND organization_id = $2',
            [pedidoId, cliente.organization_id, customerId]
          );
        }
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
  let resgatado;
  try {
    await client.query('BEGIN');
    const config = await obterOuCriarConfig(client, cliente.organization_id);
    const { rows } = await client.query(
      'SELECT id, selos_atuais FROM fidelidade_clientes WHERE id = $1 AND organization_id = $2 FOR UPDATE',
      [cliente.id, cliente.organization_id]
    );
    if (rows[0].selos_atuais < config.selos_necessarios) {
      throw new ErroFidelidade(`Você tem ${rows[0].selos_atuais} de ${config.selos_necessarios} selos.`, 409);
    }
    const aberto = await resgateEmAberto(client, cliente.id, cliente.organization_id);
    if (aberto) {
      throw new ErroFidelidade(
        `Você já tem um prêmio para retirar (código ${aberto.codigo}). Mostre esse código na loja; depois da baixa você pode resgatar o próximo.`,
        409
      );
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
    resgatado = resgate;
  } catch (erro) {
    await client.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    client.release();
  }
  return { ...(await cartao(pool, token, ip)), resgate: resgatado };
}

module.exports = {
  resolverLoja,
  consultarConfig,
  cadastrar,
  cartao,
  listarCardapio,
  listarPedidosCliente,
  validarCodigo,
  resgatar,
};
