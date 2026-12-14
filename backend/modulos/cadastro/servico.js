'use strict';
/**
 * Regra do cadastro com confirmação de e-mail e da recuperação de senha (A8). Sem HTTP.
 *
 * Segredos: tokens de confirmação e códigos de redefinição só existem em claro na resposta
 * ao serviço (para o e-mail). No banco ficam sempre como hash (sha256 para o token, HMAC-SHA256
 * com TOKEN_SECRET para o código).
 *
 * Funções que enviam e-mail NÃO enviam: devolvem os dados do envio e a rota despacha depois
 * do COMMIT. Assim, nenhum e-mail sai de uma transação que depois faz ROLLBACK.
 */
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const { atribuirPlanoInicial } = require('../planos/servico');
const { normalizarEmail } = require('../../middlewares/limiters');

const CUSTO_BCRYPT = 12;
const VALIDADE_CONFIRMACAO_HORAS = 24;
const VALIDADE_CODIGO_MINUTOS = 15;
const MAX_TENTATIVAS_CODIGO = 5;
const MAX_TENTATIVAS_SLUG = 3;
const MAX_SUFIXO_SLUG = 1000;
const LIMITE_NOME = 120;
const LIMITE_EMAIL = 254;
const SENHA_MIN = 10;
const SENHA_MAX = 200;
const FORMATO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FORMATO_TOKEN = /^[A-Za-z0-9_-]{20,100}$/;
const FORMATO_CODIGO = /^\d{6}$/;
const CODIGO_UNIQUE_VIOLATION = '23505';

/** Texto livre: sem espaços sobrando, não vazio, dentro do limite. Devolve string ou null. */
function limparTexto(valor) {
  if (typeof valor !== 'string') return null;
  const limpo = valor.replace(/\s+/g, ' ').trim();
  if (limpo.length === 0 || limpo.length > LIMITE_NOME) return null;
  return limpo;
}

function senhaValida(senha) {
  return typeof senha === 'string' && senha.length >= SENHA_MIN && senha.length <= SENHA_MAX;
}

/** E-mail normalizado e válido, ou null. */
function emailValido(valor) {
  const email = normalizarEmail(valor);
  if (!email || email.length > LIMITE_EMAIL || !FORMATO_EMAIL.test(email)) return null;
  return email;
}

/** Valida o corpo do cadastro. Devolve os dados limpos ou null (sem dizer o que faltou). */
function validarCadastro(corpo) {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return null;
  const nomeLoja = limparTexto(corpo.nomeLoja);
  const nome = limparTexto(corpo.nome);
  const email = emailValido(corpo.email);
  if (!nomeLoja || !nome || !email) return null;
  if (!senhaValida(corpo.senha)) return null;
  return { nomeLoja, nome, email, senha: corpo.senha };
}

/** Slug a partir do nome: sem acentos, minúsculas, a-z0-9 e hífen. Nunca vazio. */
function gerarSlugBase(nomeLoja) {
  const semAcento = String(nomeLoja).normalize('NFD').replace(/[̀-ͯ]/g, '');
  const slug = semAcento
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return slug || 'loja';
}

function sha256Hex(texto) {
  return crypto.createHash('sha256').update(texto, 'utf8').digest('hex');
}

/** Token de confirmação: 32 bytes aleatórios. Devolve o token (para o e-mail) e o hash (para o banco). */
function gerarTokenConfirmacao() {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, hash: sha256Hex(token) };
}

/** HMAC-SHA256 do código, com TOKEN_SECRET e o id do usuário (o código não serve para outra conta). */
function hmacCodigo(userId, codigo) {
  const chave = process.env.TOKEN_SECRET;
  if (!chave || !String(chave).trim()) throw new Error('TOKEN_SECRET não definido: não é possível gerar códigos');
  return crypto.createHmac('sha256', chave).update(`${userId}:${codigo}`, 'utf8').digest('hex');
}

/** Código de 6 dígitos com CSPRNG (crypto.randomInt), com zeros à esquerda. */
function gerarCodigo() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

/** Comparação em tempo constante de dois hex. Tamanhos diferentes = falso (sem exceção). */
function iguaisEmTempoConstante(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function buscarUsuarioPorEmail(cliente, email) {
  const { rows } = await cliente.query(
    `SELECT id, organization_id, nome, email, email_confirmado_em, ativo
       FROM users
      WHERE lower(email) = $1`,
    [email]
  );
  return rows[0] || null;
}

/** Slug livre a partir da base: base, base-2, base-3... Conflito de corrida é tratado pelo chamador. */
async function escolherSlug(cliente, base) {
  let candidato = base;
  for (let n = 2; ; n++) {
    const { rowCount } = await cliente.query('SELECT 1 FROM organizations WHERE slug = $1', [candidato]);
    if (rowCount === 0) return candidato;
    if (n > MAX_SUFIXO_SLUG) throw new Error('não foi possível gerar um slug livre');
    candidato = `${base}-${n}`;
  }
}

/**
 * Cadastro numa ÚNICA transação: organização, dono, assinatura de trial e token de confirmação.
 * Qualquer falha desfaz tudo (inclusive o plano). E-mail já existente não cria nada.
 *
 * Devolve { criado: { organizationId, userId, token } } ou { duplicado: { email, organization_id } }.
 * O bcrypt roda antes da transação e nos dois caminhos, para o tempo de resposta não revelar a conta.
 */
async function cadastrar({ pool, dados, atribuirPlano = atribuirPlanoInicial }) {
  const senhaHash = await bcrypt.hash(dados.senha, CUSTO_BCRYPT);
  const baseSlug = gerarSlugBase(dados.nomeLoja);

  for (let tentativa = 1; ; tentativa++) {
    const cliente = await pool.connect();
    try {
      await cliente.query('BEGIN');

      const existente = await buscarUsuarioPorEmail(cliente, dados.email);
      if (existente) {
        await cliente.query('COMMIT');
        return { duplicado: { email: existente.email, organization_id: Number(existente.organization_id) } };
      }

      const slug = await escolherSlug(cliente, baseSlug);
      const { rows: orgs } = await cliente.query(
        'INSERT INTO organizations (nome, slug) VALUES ($1, $2) RETURNING id',
        [dados.nomeLoja, slug]
      );
      const organizationId = Number(orgs[0].id);

      const { rows: usuarios } = await cliente.query(
        `INSERT INTO users (organization_id, email, senha_hash, nome, papel)
         VALUES ($1, $2, $3, $4, 'owner')
         RETURNING id`,
        [organizationId, dados.email, senhaHash, dados.nome]
      );
      const userId = Number(usuarios[0].id);

      await atribuirPlano(cliente, organizationId);

      const { token, hash } = gerarTokenConfirmacao();
      await cliente.query(
        `INSERT INTO email_verification_tokens (user_id, token_hash, expira_em)
         VALUES ($1, $2, now() + make_interval(hours => $3))`,
        [userId, hash, VALIDADE_CONFIRMACAO_HORAS]
      );

      await cliente.query(
        `INSERT INTO activity_logs (organization_id, user_id, acao, detalhes)
         VALUES ($1, $2, 'cadastro_criado', '{}'::jsonb)`,
        [organizationId, userId]
      );

      await cliente.query('COMMIT');
      return { criado: { organizationId, userId, token } };
    } catch (erro) {
      await cliente.query('ROLLBACK').catch(() => {});
      if (erro && erro.code === CODIGO_UNIQUE_VIOLATION) {
        // Corrida: outro cadastro levou o slug. Tenta de novo (até o limite).
        if (erro.constraint === 'organizations_slug_key' && tentativa < MAX_TENTATIVAS_SLUG) continue;
        // Corrida: outro cadastro levou o e-mail. Vira caminho de duplicado, sem criar nada.
        if (erro.constraint === 'users_email_lower_uq') {
          const existente = await buscarUsuarioPorEmail(cliente, dados.email);
          if (existente) {
            return { duplicado: { email: existente.email, organization_id: Number(existente.organization_id) } };
          }
        }
      }
      throw erro;
    } finally {
      cliente.release();
    }
  }
}

/**
 * Confirma o e-mail pelo token. Uso único e não expirado, na mesma transação que marca
 * email_confirmado_em. Devolve true ou false (sem dizer o motivo).
 */
async function confirmarEmail({ pool, token }) {
  if (typeof token !== 'string' || !FORMATO_TOKEN.test(token)) return false;
  const hash = sha256Hex(token);
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const { rows } = await cliente.query(
      `UPDATE email_verification_tokens
          SET usado_em = now()
        WHERE token_hash = $1 AND usado_em IS NULL AND expira_em > now()
        RETURNING user_id`,
      [hash]
    );
    if (!rows[0]) {
      await cliente.query('ROLLBACK');
      return false;
    }
    await cliente.query(
      'UPDATE users SET email_confirmado_em = COALESCE(email_confirmado_em, now()) WHERE id = $1',
      [rows[0].user_id]
    );
    await cliente.query('COMMIT');
    return true;
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    cliente.release();
  }
}

/**
 * Reenvio de confirmação. Só para conta ativa e ainda não confirmada: invalida os tokens
 * anteriores e cria um novo. Devolve os dados do envio ou null (nada a enviar).
 */
async function reenviarConfirmacao({ pool, para }) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const usuario = await buscarUsuarioPorEmail(cliente, para);
    if (!usuario || !usuario.ativo || usuario.email_confirmado_em) {
      await cliente.query('COMMIT');
      return null;
    }
    await cliente.query(
      `UPDATE email_verification_tokens SET usado_em = now()
        WHERE user_id = $1 AND usado_em IS NULL`,
      [usuario.id]
    );
    const { token, hash } = gerarTokenConfirmacao();
    await cliente.query(
      `INSERT INTO email_verification_tokens (user_id, token_hash, expira_em)
       VALUES ($1, $2, now() + make_interval(hours => $3))`,
      [usuario.id, hash, VALIDADE_CONFIRMACAO_HORAS]
    );
    await cliente.query('COMMIT');
    return {
      para: usuario.email,
      template: 'confirmacao_email',
      dados: { nome: usuario.nome, token },
      organizationId: Number(usuario.organization_id),
    };
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    cliente.release();
  }
}

/**
 * Pedido de código de redefinição. Só cria código para conta ativa; os códigos anteriores
 * da conta são invalidados. Devolve os dados do envio ou null.
 */
async function pedirCodigoRedefinicao({ pool, para }) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const usuario = await buscarUsuarioPorEmail(cliente, para);
    if (!usuario || !usuario.ativo) {
      await cliente.query('COMMIT');
      return null;
    }
    await cliente.query(
      'UPDATE password_reset_codes SET usado_em = now() WHERE user_id = $1 AND usado_em IS NULL',
      [usuario.id]
    );
    const codigo = gerarCodigo();
    await cliente.query(
      `INSERT INTO password_reset_codes (user_id, codigo_hash, expira_em)
       VALUES ($1, $2, now() + make_interval(mins => $3))`,
      [usuario.id, hmacCodigo(usuario.id, codigo), VALIDADE_CODIGO_MINUTOS]
    );
    await cliente.query('COMMIT');
    return {
      para: usuario.email,
      template: 'redefinicao_senha',
      dados: { nome: usuario.nome, codigo },
      organizationId: Number(usuario.organization_id),
    };
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    cliente.release();
  }
}

/**
 * Redefine a senha com o código. Erro de código, código expirado, usado ou com 5 tentativas
 * gastas devolve null (mesma resposta para todos). Em caso de sucesso: troca a senha, marca o
 * código como usado e revoga TODAS as sessões da conta.
 *
 * Revogação: JWT tem iat em segundos. Com sessoes_validas_desde = now() exato, um token emitido
 * no mesmo segundo do reset sobreviveria. Por isso o corte vai para o segundo seguinte: todo
 * token anterior ao reset tem iat menor e é recusado.
 */
async function redefinirSenha({ pool, para, codigo, senhaHash }) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    // FOR UPDATE: tentativas simultâneas no mesmo código são serializadas (não estouram o limite).
    const { rows } = await cliente.query(
      `SELECT u.id, u.organization_id, u.nome, u.email, c.id AS codigo_id, c.codigo_hash, c.tentativas
         FROM users u
         JOIN password_reset_codes c ON c.user_id = u.id
        WHERE lower(u.email) = $1
          AND u.ativo
          AND c.usado_em IS NULL
          AND c.expira_em > now()
        ORDER BY c.id DESC
        LIMIT 1
        FOR UPDATE OF c`,
      [para]
    );
    const linha = rows[0];
    if (!linha || linha.tentativas >= MAX_TENTATIVAS_CODIGO) {
      if (linha) {
        await cliente.query('UPDATE password_reset_codes SET usado_em = now() WHERE id = $1', [linha.codigo_id]);
      }
      await cliente.query('COMMIT');
      return null;
    }

    const confere = iguaisEmTempoConstante(hmacCodigo(linha.id, codigo), linha.codigo_hash);
    if (!confere) {
      const { rows: depois } = await cliente.query(
        'UPDATE password_reset_codes SET tentativas = tentativas + 1 WHERE id = $1 RETURNING tentativas',
        [linha.codigo_id]
      );
      if (depois[0].tentativas >= MAX_TENTATIVAS_CODIGO) {
        await cliente.query('UPDATE password_reset_codes SET usado_em = now() WHERE id = $1', [linha.codigo_id]);
      }
      await cliente.query('COMMIT');
      return null;
    }

    await cliente.query(
      'UPDATE password_reset_codes SET usado_em = now() WHERE user_id = $1 AND usado_em IS NULL',
      [linha.id]
    );
    await cliente.query(
      `UPDATE users
          SET senha_hash = $2,
              sessoes_validas_desde = date_trunc('second', now()) + interval '1 second',
              email_confirmado_em = COALESCE(email_confirmado_em, now())
        WHERE id = $1`,
      [linha.id, senhaHash]
    );
    await cliente.query(
      `INSERT INTO activity_logs (organization_id, user_id, acao, detalhes)
       VALUES ($1, $2, 'senha_redefinida', '{}'::jsonb)`,
      [linha.organization_id, linha.id]
    );
    await cliente.query('COMMIT');
    return {
      para: linha.email,
      template: 'senha_alterada',
      dados: { nome: linha.nome },
      organizationId: Number(linha.organization_id),
    };
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    cliente.release();
  }
}

module.exports = {
  CUSTO_BCRYPT,
  MAX_TENTATIVAS_CODIGO,
  VALIDADE_CODIGO_MINUTOS,
  VALIDADE_CONFIRMACAO_HORAS,
  validarCadastro,
  senhaValida,
  emailValido,
  gerarSlugBase,
  gerarTokenConfirmacao,
  hmacCodigo,
  gerarCodigo,
  iguaisEmTempoConstante,
  sha256Hex,
  cadastrar,
  confirmarEmail,
  reenviarConfirmacao,
  pedirCodigoRedefinicao,
  redefinirSenha,
};
