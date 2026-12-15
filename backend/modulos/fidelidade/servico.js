'use strict';
/**
 * Regras do painel da Camila: configuração, geração e cancelamento de códigos, ajuste de selos
 * e baixa de resgate. Toda query filtra organization_id. Dinheiro em centavos.
 */
const {
  ErroFidelidade,
  gerarTexto,
  idPositivo,
  normalizarWhatsappLoja,
  normalizarInstagramLoja,
  normalizarAvaliacaoGoogleUrl,
  normalizarTextoOpcional,
} = require('./comum');

const COLUNAS_CONFIG = `nome_promocao, selos_necessarios, descricao_premio, validade_codigo_dias,
  ativo, codigo_por, url_publica, whatsapp_loja, instagram_loja, avaliacao_google_url, horario_funcionamento, mensagem_cliente, updated_at`;

const MAX_HORARIO = 160;
const MAX_MENSAGEM = 300;

async function obterOuCriarConfig(pool, organizationId) {
  await pool.query(
    `INSERT INTO fidelidade_config (organization_id) VALUES ($1) ON CONFLICT (organization_id) DO NOTHING`,
    [organizationId]
  );
  const { rows } = await pool.query(
    `SELECT ${COLUNAS_CONFIG} FROM fidelidade_config WHERE organization_id = $1`,
    [organizationId]
  );
  return rows[0];
}

async function atualizarConfig(pool, organizationId, dados) {
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) {
    throw new ErroFidelidade('Dados inválidos.', 400);
  }
  const atual = await obterOuCriarConfig(pool, organizationId);

  let nomePromocao = atual.nome_promocao;
  if (dados.nome_promocao !== undefined) {
    if (typeof dados.nome_promocao !== 'string') {
      throw new ErroFidelidade('Nome da promoção é obrigatório.', 400);
    }
    nomePromocao = dados.nome_promocao.trim();
  }

  const selos = dados.selos_necessarios !== undefined ? Number(dados.selos_necessarios) : atual.selos_necessarios;

  let premio = atual.descricao_premio;
  if (dados.descricao_premio !== undefined) {
    if (typeof dados.descricao_premio !== 'string') {
      throw new ErroFidelidade('Descrição do prêmio é obrigatória.', 400);
    }
    premio = dados.descricao_premio.trim();
  }

  const validade = dados.validade_codigo_dias !== undefined
    ? Number(dados.validade_codigo_dias)
    : atual.validade_codigo_dias;

  let ativo = atual.ativo;
  if (dados.ativo !== undefined) {
    if (typeof dados.ativo !== 'boolean') {
      throw new ErroFidelidade('Campo ativo deve ser verdadeiro ou falso.', 400);
    }
    ativo = dados.ativo;
  }

  const codigoPor = dados.codigo_por !== undefined ? dados.codigo_por : atual.codigo_por;
  if (codigoPor !== 'venda' && codigoPor !== 'unidade') {
    throw new ErroFidelidade('Escolha se o código é por venda ou por unidade.', 400);
  }

  let url = atual.url_publica;
  if (dados.url_publica !== undefined) {
    if (typeof dados.url_publica !== 'string') {
      throw new ErroFidelidade('Informe uma URL pública válida (começando com https://).', 400);
    }
    url = dados.url_publica.trim();
  }

  if (!nomePromocao || nomePromocao.length > 120) {
    throw new ErroFidelidade('Nome da promoção é obrigatório (até 120 caracteres).', 400);
  }
  if (!Number.isInteger(selos) || selos < 1 || selos > 100) {
    throw new ErroFidelidade('Selos necessários deve estar entre 1 e 100.', 400);
  }
  if (!premio || premio.length > 160) {
    throw new ErroFidelidade('Descrição do prêmio é obrigatória (até 160 caracteres).', 400);
  }
  if (!Number.isInteger(validade) || validade < 1 || validade > 365) {
    throw new ErroFidelidade('Validade do código deve estar entre 1 e 365 dias.', 400);
  }
  if (!/^https?:\/\/[^\s]+$/i.test(url) || url.length > 300) {
    throw new ErroFidelidade('Informe uma URL pública válida (começando com https://).', 400);
  }

  const whatsappLoja = dados.whatsapp_loja !== undefined
    ? normalizarWhatsappLoja(dados.whatsapp_loja)
    : atual.whatsapp_loja;
  const instagramLoja = dados.instagram_loja !== undefined
    ? normalizarInstagramLoja(dados.instagram_loja)
    : atual.instagram_loja;
  const avaliacaoGoogleUrl = dados.avaliacao_google_url !== undefined
    ? normalizarAvaliacaoGoogleUrl(dados.avaliacao_google_url)
    : atual.avaliacao_google_url;
  const horarioFuncionamento = dados.horario_funcionamento !== undefined
    ? normalizarTextoOpcional(dados.horario_funcionamento, MAX_HORARIO, 'Horário de funcionamento')
    : atual.horario_funcionamento;
  const mensagemCliente = dados.mensagem_cliente !== undefined
    ? normalizarTextoOpcional(dados.mensagem_cliente, MAX_MENSAGEM, 'Mensagem ao cliente')
    : atual.mensagem_cliente;

  const { rows } = await pool.query(
    `UPDATE fidelidade_config
        SET nome_promocao = $2, selos_necessarios = $3, descricao_premio = $4,
            validade_codigo_dias = $5, ativo = $6, url_publica = $7,
            whatsapp_loja = $8, instagram_loja = $9, horario_funcionamento = $10,
            mensagem_cliente = $11, avaliacao_google_url = $12, codigo_por = $13, updated_at = now()
      WHERE organization_id = $1
      RETURNING ${COLUNAS_CONFIG}`,
    [
      organizationId,
      nomePromocao,
      selos,
      premio,
      validade,
      ativo,
      url,
      whatsappLoja,
      instagramLoja,
      horarioFuncionamento,
      mensagemCliente,
      avaliacaoGoogleUrl,
      codigoPor,
    ]
  );
  return rows[0];
}

async function inserirCodigoUnico(db, organizationId, validadeDias, observacao, pedidoId, loteId = null) {
  for (let tentativa = 0; tentativa < 20; tentativa++) {
    const { rows } = await db.query(
      `INSERT INTO fidelidade_codigos (organization_id, codigo, expira_em, observacao, pedido_id, lote_id)
       VALUES ($1, $2, now() + make_interval(days => $3), $4, $5, $6)
       ON CONFLICT (organization_id, codigo) DO NOTHING
       RETURNING id, codigo, gerado_em, expira_em, observacao, pedido_id`,
      [organizationId, gerarTexto(4), validadeDias, observacao, pedidoId, loteId]
    );
    if (rows.length === 1) return rows[0];
  }
  throw new ErroFidelidade('Não foi possível gerar código único. Tente novamente.', 500);
}

/**
 * Gera códigos. Com pedido_id: um código por venda (1 código = 1 selo); se a venda já tem
 * código válido, devolve o mesmo (idempotente). Se a loja usa código por unidade, a venda não gera
 * código (lista vazia): ele já está na etiqueta. Sem pedido: lote avulso (quantidade 1..50).
 */
async function gerarCodigos(pool, organizationId, corpo = {}) {
  const config = await obterOuCriarConfig(pool, organizationId);
  const obs = corpo.observacao ? String(corpo.observacao).trim().slice(0, 120) : null;

  if (corpo.pedido_id !== undefined && corpo.pedido_id !== null) {
    const pedidoId = idPositivo(corpo.pedido_id, 'pedido_id inválido.');
    const { rows: pedido } = await pool.query(
      'SELECT id, numero FROM orders WHERE id = $1 AND organization_id = $2',
      [pedidoId, organizationId]
    );
    if (pedido.length === 0) throw new ErroFidelidade('Pedido não encontrado.', 404);
    const { rows: existente } = await pool.query(
      `SELECT id, codigo, gerado_em, expira_em, observacao, pedido_id
         FROM fidelidade_codigos
        WHERE organization_id = $1 AND pedido_id = $2 AND cancelado_em IS NULL
          AND (usado_em IS NOT NULL OR expira_em > now())
        ORDER BY id DESC LIMIT 1`,
      [organizationId, pedidoId]
    );
    if (existente.length > 0) return existente;
    if (config.codigo_por === 'unidade') return [];
    const criado = await inserirCodigoUnico(
      pool, organizationId, config.validade_codigo_dias, obs || `Pedido #${pedido[0].numero}`, pedidoId
    );
    return [criado];
  }

  const qtd = Number(corpo.quantidade === undefined ? 1 : corpo.quantidade);
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > 50) {
    throw new ErroFidelidade('Quantidade deve ser um inteiro entre 1 e 50.', 400);
  }
  const criados = [];
  for (let i = 0; i < qtd; i++) {
    criados.push(await inserirCodigoUnico(pool, organizationId, config.validade_codigo_dias, obs, null));
  }
  return criados;
}

const MAX_CODIGOS_VINCULO = 300;

/**
 * Liga os códigos das etiquetas entregues à venda: a partir daí sabe-se lote, sabor, data da venda e
 * comprador sem depender de o cliente cadastrar. Tudo ou nada. Repetir o mesmo envio não muda nada.
 */
async function vincularCodigosAVenda(pool, organizationId, corpo = {}) {
  const pedidoId = idPositivo(corpo.pedido_id, 'pedido_id inválido.');
  if (!Array.isArray(corpo.codigos) || corpo.codigos.length === 0 || corpo.codigos.length > MAX_CODIGOS_VINCULO) {
    throw new ErroFidelidade('Informe os códigos das etiquetas.', 400);
  }
  const codigos = [...new Set(corpo.codigos.map((c) => String(c).trim().toUpperCase()))];
  const malEscrito = codigos.find((c) => !/^[A-Z0-9]{4}$/.test(c));
  if (malEscrito !== undefined) throw new ErroFidelidade('Cada código tem 4 letras ou números.', 400);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: pedido } = await client.query(
      'SELECT id, customer_id, status FROM orders WHERE id = $1 AND organization_id = $2 FOR UPDATE',
      [pedidoId, organizationId]
    );
    if (pedido.length === 0) throw new ErroFidelidade('Pedido não encontrado.', 404);
    if (pedido[0].status === 'cancelado') throw new ErroFidelidade('Esta venda foi cancelada.', 409);

    const { rows: achados } = await client.query(
      `SELECT c.id, c.codigo, c.cancelado_em, c.usado_por_cliente_id, c.pedido_id,
              (SELECT o.status FROM orders o WHERE o.id = c.pedido_id AND o.organization_id = c.organization_id) AS venda_status
         FROM fidelidade_codigos c
         JOIN lotes_producao lt ON lt.id = c.lote_id AND lt.organization_id = c.organization_id
        WHERE c.organization_id = $1 AND c.codigo = ANY($2::text[])
        ORDER BY c.id FOR UPDATE OF c`,
      [organizationId, codigos]
    );
    for (const codigo of codigos) {
      const c = achados.find((a) => a.codigo === codigo);
      if (!c) throw new ErroFidelidade(`O código ${codigo} não é de nenhuma etiqueta.`, 404);
      if (c.cancelado_em) throw new ErroFidelidade(`O código ${codigo} foi cancelado.`, 409);
      if (c.pedido_id !== null && Number(c.pedido_id) !== pedidoId && c.venda_status !== 'cancelado') {
        throw new ErroFidelidade(`O código ${codigo} já está em outra venda.`, 409);
      }
    }
    await client.query(
      'UPDATE fidelidade_codigos SET pedido_id = $2 WHERE organization_id = $1 AND id = ANY($3::bigint[])',
      [organizationId, pedidoId, achados.map((a) => a.id)]
    );
    // Não pode haver mais etiquetas de um sabor do que unidades vendidas dele.
    const { rows: sobra } = await client.query(
      `SELECT lt.sabor_nome FROM fidelidade_codigos c
         JOIN lotes_producao lt ON lt.id = c.lote_id AND lt.organization_id = c.organization_id
        WHERE c.organization_id = $1 AND c.pedido_id = $2
        GROUP BY lt.product_id, lt.sabor_nome
       HAVING count(*) > COALESCE((SELECT sum(i.quantidade) FROM order_items i
                                    WHERE i.organization_id = $1 AND i.order_id = $2 AND i.product_id = lt.product_id), 0)
        LIMIT 1`,
      [organizationId, pedidoId]
    );
    if (sobra.length > 0) {
      throw new ErroFidelidade(`Há mais etiquetas de ${sobra[0].sabor_nome} do que unidades nesta venda.`, 409);
    }
    // Etiqueta já cadastrada por um cliente: a venda sem comprador passa a ser dele.
    const usada = achados.find((a) => a.usado_por_cliente_id !== null);
    if (usada && pedido[0].customer_id === null) {
      await client.query(
        `UPDATE orders SET updated_at = now(), customer_id =
                (SELECT customer_id FROM fidelidade_clientes WHERE id = $3 AND organization_id = $1)
          WHERE id = $2 AND organization_id = $1`,
        [organizationId, pedidoId, usada.usado_por_cliente_id]
      );
    }
    await client.query('COMMIT');
    return { vinculados: codigos.length };
  } catch (erro) {
    await client.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    client.release();
  }
}

const STATUS_SQL = `CASE WHEN c.cancelado_em IS NOT NULL THEN 'cancelado'
                         WHEN c.usado_em IS NOT NULL THEN 'validado'
                         WHEN c.expira_em <= now() THEN 'expirado'
                         ELSE 'aberto' END`;

/** Lista códigos (gerados/validados/expirados/em aberto). Filtros: status, dia (AAAA-MM-DD). */
async function listarCodigos(pool, organizationId, { status, dia } = {}) {
  const params = [organizationId];
  let filtro = '';
  if (dia) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dia))) throw new ErroFidelidade('Dia inválido (use AAAA-MM-DD).', 400);
    params.push(String(dia));
    filtro += ` AND (c.gerado_em AT TIME ZONE 'America/Sao_Paulo')::date = $${params.length}::date`;
  }
  if (status) {
    if (!['aberto', 'validado', 'expirado', 'cancelado'].includes(status)) {
      throw new ErroFidelidade('Status inválido.', 400);
    }
    params.push(status);
    filtro += ` AND ${STATUS_SQL} = $${params.length}`;
  }
  const { rows } = await pool.query(
    `SELECT c.id, c.codigo, c.gerado_em, c.expira_em, c.usado_em, c.cancelado_em, c.observacao, c.pedido_id,
            ${STATUS_SQL} AS status,
            cl.nome AS usado_por_nome, cl.whatsapp AS usado_por_whatsapp,
            o.canal, CASE WHEN c.lote_id IS NULL THEN o.total_centavos END AS total_centavos, lt.codigo_lote,
            o.created_at AS vendido_em, cp.nome AS comprador_nome,
            COALESCE(lt.sabor_nome, (SELECT string_agg(i.quantidade || 'x ' || i.nome_produto, ', ' ORDER BY i.id)
               FROM order_items i WHERE i.order_id = c.pedido_id AND i.organization_id = c.organization_id)) AS sabores
       FROM fidelidade_codigos c
       LEFT JOIN fidelidade_clientes cl ON cl.id = c.usado_por_cliente_id
       LEFT JOIN orders o ON o.id = c.pedido_id AND o.organization_id = c.organization_id
       LEFT JOIN customers cp ON cp.id = o.customer_id AND cp.organization_id = o.organization_id
       LEFT JOIN lotes_producao lt ON lt.id = c.lote_id AND lt.organization_id = c.organization_id
      WHERE c.organization_id = $1 ${filtro}
      ORDER BY c.gerado_em DESC, c.id DESC
      LIMIT 200`,
    params
  );
  return rows;
}

async function cancelarCodigo(pool, organizationId, codigoId) {
  const id = idPositivo(codigoId, 'Código inválido.');
  const { rows } = await pool.query(
    `UPDATE fidelidade_codigos SET cancelado_em = now()
      WHERE id = $1 AND organization_id = $2 AND usado_em IS NULL AND cancelado_em IS NULL
      RETURNING id, codigo, cancelado_em`,
    [id, organizationId]
  );
  if (rows.length === 0) {
    throw new ErroFidelidade('Código não encontrado, já validado ou já cancelado.', 409);
  }
  return rows[0];
}

/** Ajuste manual de selos (+/-), com motivo obrigatório, registrado em fidelidade_movimentos. */
async function ajustarSelos(pool, organizationId, clienteId, { delta, motivo } = {}) {
  const id = idPositivo(clienteId, 'Cliente inválido.');
  const d = Number(delta);
  if (!Number.isInteger(d) || d === 0 || Math.abs(d) > 100) {
    throw new ErroFidelidade('Informe quantos selos dar ou tirar (inteiro diferente de zero).', 400);
  }
  const m = String(motivo || '').trim();
  if (m.length < 3) throw new ErroFidelidade('Informe o motivo do ajuste (mínimo 3 caracteres).', 400);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT id, selos_atuais FROM fidelidade_clientes WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
      [id, organizationId]
    );
    if (rows.length === 0) throw new ErroFidelidade('Cliente não encontrado.', 404);
    if (rows[0].selos_atuais + d < 0) {
      throw new ErroFidelidade(`O cliente tem só ${rows[0].selos_atuais} selos; não dá para tirar ${-d}.`, 409);
    }
    const { rows: atualizado } = await client.query(
      `UPDATE fidelidade_clientes SET selos_atuais = selos_atuais + $2 WHERE id = $1
       RETURNING id, nome, whatsapp, selos_atuais`,
      [id, d]
    );
    await client.query(
      `INSERT INTO fidelidade_movimentos (organization_id, cliente_id, tipo, quantidade, motivo)
       VALUES ($1, $2, 'ajuste', $3, $4)`,
      [organizationId, id, d, m.slice(0, 200)]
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

async function listarResgates(pool, organizationId) {
  const { rows } = await pool.query(
    `SELECT r.id, r.codigo, r.descricao_premio, r.gerado_em, r.usado_em, cl.nome, cl.whatsapp
       FROM fidelidade_resgates r JOIN fidelidade_clientes cl ON cl.id = r.cliente_id
      WHERE r.organization_id = $1
      ORDER BY (r.usado_em IS NULL) DESC, r.gerado_em DESC LIMIT 100`,
    [organizationId]
  );
  return rows;
}

/** Baixa de resgate pelo código (uso único, atômico). */
async function validarResgate(pool, organizationId, codigoBruto) {
  const codigo = String(codigoBruto || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(codigo)) throw new ErroFidelidade('O código de resgate tem 6 caracteres.', 400);
  const { rows } = await pool.query(
    `UPDATE fidelidade_resgates r SET usado_em = now()
       FROM fidelidade_clientes cl
      WHERE r.organization_id = $1 AND r.codigo = $2 AND r.usado_em IS NULL
        AND cl.id = r.cliente_id AND cl.organization_id = r.organization_id
      RETURNING r.id, r.codigo, r.descricao_premio, r.usado_em, cl.nome, cl.whatsapp`,
    [organizationId, codigo]
  );
  if (rows.length === 0) throw new ErroFidelidade('Código de resgate inválido ou já usado.', 404);
  return rows[0];
}

module.exports = {
  ErroFidelidade,
  obterOuCriarConfig,
  atualizarConfig,
  gerarCodigos,
  vincularCodigosAVenda,
  inserirCodigoUnico,
  listarCodigos,
  cancelarCodigo,
  ajustarSelos,
  listarResgates,
  validarResgate,
};
