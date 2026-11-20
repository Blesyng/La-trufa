'use strict';
/**
 * Regra de negócio da LGPD: documento vigente, aceite versionado, exclusão (anonimização)
 * da conta e exportação dos dados do titular. Sem Express: recebe o pool e devolve dados.
 *
 * Princípios:
 * - user_consents é append-only (trigger na 0001): este serviço só faz INSERT.
 * - A exclusão NÃO apaga linhas: anonimiza o usuário (id preservado), para que pedidos,
 *   financeiro, consentimentos e logs continuem coerentes sem nenhum dado pessoal.
 * - Nenhuma função devolve senha_hash.
 */
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');

// Erro de negócio com status HTTP. A rota converte; qualquer outro erro vira 500 genérico.
class ErroLgpd extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.name = 'ErroLgpd';
    this.status = status;
  }
}

const NOME_ANONIMO = 'Usuário anonimizado';
const DOMINIO_ANONIMO = 'anonimizado.invalid';
const MENSAGEM_NAO_AUTENTICADO = 'Não autenticado';
const MENSAGEM_SENHA = 'Não foi possível confirmar a exclusão. Verifique a senha e tente novamente.';
const MENSAGEM_UNICO_DONO =
  'Você é o único dono ativo desta loja. Transfira a titularidade para outro dono ou encerre a loja antes de excluir sua conta.';
const MENSAGEM_NAO_ENCONTRADO = 'Usuário não encontrado';
const LIMITE_ULTIMOS_ACESSOS = 50;

/** Documento vigente do tipo: maior vigente_desde <= agora. Null se não houver. */
async function obterDocumentoVigente(pool, tipo, agora = new Date()) {
  const { rows } = await pool.query(
    `SELECT tipo, versao, conteudo, vigente_desde
       FROM legal_documents
      WHERE tipo = $1 AND vigente_desde <= $2
      ORDER BY vigente_desde DESC, id DESC
      LIMIT 1`,
    [tipo, agora]
  );
  return rows[0] || null;
}

/**
 * Grava o aceite do usuário. O documento e a versão precisam existir em legal_documents e já
 * estar em vigor. Em uma só instrução: a checagem e o INSERT não se separam.
 * Devolve o consentimento criado, ou null se o par (documento, versão) não for válido.
 */
async function registrarConsentimento(pool, { userId, documento, versao, ip = null, agora = new Date() }) {
  const { rows } = await pool.query(
    `INSERT INTO user_consents (user_id, documento, versao, ip)
     SELECT $1, ld.tipo, ld.versao, $4
       FROM legal_documents ld
      WHERE ld.tipo = $2 AND ld.versao = $3 AND ld.vigente_desde <= $5
     RETURNING id, documento, versao, aceito_em`,
    [userId, documento, versao, ip, agora]
  );
  return rows[0] || null;
}

/** Aceites do próprio usuário, do mais recente para o mais antigo. */
async function listarConsentimentos(pool, userId) {
  const { rows } = await pool.query(
    `SELECT id, documento, versao, aceito_em
       FROM user_consents
      WHERE user_id = $1
      ORDER BY aceito_em DESC, id DESC`,
    [userId]
  );
  return rows;
}

/** Senha de anonimização: texto aleatório que não é bcrypt. bcrypt.compare devolve false para ele. */
function senhaInvalida() {
  return `!${crypto.randomBytes(32).toString('hex')}`;
}

/** E-mail único e não identificável (domínio reservado .invalid, sufixo aleatório). */
function emailAnonimo(userId) {
  return `anonimizado-${userId}-${crypto.randomBytes(8).toString('hex')}@${DOMINIO_ANONIMO}`;
}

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

/**
 * Exclui (anonimiza) a conta do próprio usuário. Exige a senha atual.
 * - Recusa com 409 se for o único dono ativo da loja.
 * - Anonimiza nome, e-mail e senha, marca ativo=false e anonimizado_em.
 * - Revoga os tokens informados (access e refresh atuais) na token_blacklist.
 * - Registra o pedido em data_subject_requests e a ação em activity_logs (sem dado pessoal).
 * `tokens` é a lista de payloads já verificados ({ jti, exp }).
 */
async function excluirConta(pool, { userId, senha, tokens = [], agora = new Date() }) {
  const { rows: consulta } = await pool.query(
    'SELECT organization_id, senha_hash, ativo, anonimizado_em FROM users WHERE id = $1',
    [userId]
  );
  const conta = consulta[0];
  if (!conta || !conta.ativo || conta.anonimizado_em) {
    throw new ErroLgpd(401, MENSAGEM_NAO_AUTENTICADO);
  }
  const senhaConfere = await bcrypt.compare(senha, conta.senha_hash);
  if (!senhaConfere) {
    throw new ErroLgpd(401, MENSAGEM_SENHA);
  }

  const organizationId = Number(conta.organization_id);
  await emTransacao(pool, async (cliente) => {
    // Trava a equipe da loja em ordem de id (mesma ordem do módulo de equipe): sem deadlock e
    // com a contagem de donos ativos estável durante a exclusão.
    const { rows: equipe } = await cliente.query(
      'SELECT id, papel, ativo, anonimizado_em FROM users WHERE organization_id = $1 ORDER BY id FOR UPDATE',
      [organizationId]
    );
    const eu = equipe.find((u) => Number(u.id) === userId);
    if (!eu || !eu.ativo || eu.anonimizado_em) {
      throw new ErroLgpd(401, MENSAGEM_NAO_AUTENTICADO);
    }
    if (eu.papel === 'owner') {
      const donosAtivos = equipe.filter((u) => u.papel === 'owner' && u.ativo).length;
      if (donosAtivos <= 1) {
        throw new ErroLgpd(409, MENSAGEM_UNICO_DONO);
      }
    }

    await cliente.query(
      `UPDATE users
          SET nome = $2, email = $3, senha_hash = $4, ativo = false, anonimizado_em = $5
        WHERE id = $1 AND anonimizado_em IS NULL`,
      [userId, NOME_ANONIMO, emailAnonimo(userId), senhaInvalida(), agora]
    );

    await cliente.query(
      `INSERT INTO data_subject_requests (organization_id, user_id, tipo, status, atendido_em)
       VALUES ($1, $2, 'exclusao', 'atendido', $3)`,
      [organizationId, userId, agora]
    );

    for (const token of tokens) {
      await cliente.query(
        'INSERT INTO token_blacklist (jti, expira_em) VALUES ($1, $2) ON CONFLICT (jti) DO NOTHING',
        [token.jti, new Date(token.exp * 1000)]
      );
    }

    await cliente.query(
      "INSERT INTO activity_logs (organization_id, user_id, acao, detalhes) VALUES ($1, $2, 'conta_anonimizada', '{}'::jsonb)",
      [organizationId, userId]
    );
  });

  return { ok: true };
}

/**
 * Exportação dos dados do próprio usuário. Campos listados um a um: senha_hash nunca sai.
 * Os acessos são os últimos registros de access_logs (IP e navegador, dados do próprio titular).
 */
async function exportarDados(pool, userId, agora = new Date()) {
  const { rows: perfilRows } = await pool.query(
    `SELECT id, nome, email, papel, organization_id, ativo, created_at, anonimizado_em
       FROM users WHERE id = $1`,
    [userId]
  );
  const perfil = perfilRows[0];
  if (!perfil) throw new ErroLgpd(404, MENSAGEM_NAO_ENCONTRADO);

  const consentimentos = await listarConsentimentos(pool, userId);
  const { rows: acessos } = await pool.query(
    `SELECT rota, ip, user_agent, criado_em
       FROM access_logs
      WHERE user_id = $1
      ORDER BY criado_em DESC, id DESC
      LIMIT $2`,
    [userId, LIMITE_ULTIMOS_ACESSOS]
  );

  return {
    gerado_em: agora,
    perfil: {
      id: Number(perfil.id),
      nome: perfil.nome,
      email: perfil.email,
      papel: perfil.papel,
      organization_id: Number(perfil.organization_id),
      ativo: perfil.ativo,
      criado_em: perfil.created_at,
      conta_anonimizada: perfil.anonimizado_em !== null,
    },
    consentimentos: consentimentos.map((c) => ({
      documento: c.documento,
      versao: c.versao,
      aceito_em: c.aceito_em,
    })),
    ultimos_acessos: acessos.map((a) => ({
      rota: a.rota,
      ip: a.ip,
      user_agent: a.user_agent,
      criado_em: a.criado_em,
    })),
  };
}

module.exports = {
  ErroLgpd,
  obterDocumentoVigente,
  registrarConsentimento,
  listarConsentimentos,
  excluirConta,
  exportarDados,
};
