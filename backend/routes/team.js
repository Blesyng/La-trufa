'use strict';
/**
 * Equipe da loja: listar, criar e editar usuários da PRÓPRIA organização.
 *
 * Acesso: owner e manager (staff recebe 403). Todo SQL recebe organization_id de escopo(req).
 * Usuário de outra organização responde 404, igual a um id que não existe: não revela existência.
 * Papel e organização nunca são lidos do corpo (o corpo só alimenta nome, e-mail, senha,
 * papel na criação e nome/ativo na edição).
 */
const express = require('express');
const bcrypt = require('bcrypt');
const { criarExigeLogin, exigePapel } = require('../middlewares/auth');
const { escopo, idDoParametro } = require('../middlewares/tenant');

const CUSTO_BCRYPT = 12;
const TAMANHO_MIN_SENHA = 10;
const TAMANHO_MAX_SENHA = 200;
const TAMANHO_MAX_NOME = 120;
const TAMANHO_MAX_EMAIL = 254;
const FORMATO_EMAIL = /^[^\s@]+@[^\s@]+$/;
// Só estes papéis podem ser criados pela equipe. 'owner' nunca é criado aqui.
const PAPEIS_CRIAVEIS = ['manager', 'staff'];
const CODIGO_UNIQUE_VIOLATION = '23505';

const MENSAGEM_DADOS = 'Dados inválidos';
const MENSAGEM_NAO_ENCONTRADO = 'Usuário não encontrado';
const MENSAGEM_PERMISSAO = 'Permissão insuficiente';
const MENSAGEM_EMAIL_EM_USO = 'Não foi possível cadastrar com este e-mail.';
const MENSAGEM_AUTO_DESATIVACAO = 'Você não pode desativar a sua própria conta.';
const MENSAGEM_ULTIMO_DONO = 'Não é possível desativar o último dono ativo da loja.';

// Colunas devolvidas pela API. senha_hash nunca entra aqui.
const COLUNAS = 'id, nome, email, papel, ativo, created_at';

function montarUsuario(linha) {
  return {
    id: Number(linha.id),
    nome: linha.nome,
    email: linha.email,
    papel: linha.papel,
    ativo: linha.ativo,
    created_at: linha.created_at,
  };
}

/** Corpo como objeto simples, ou null (array, texto, ausente). */
function objetoSimples(valor) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  return valor;
}

function validarNome(valor) {
  if (typeof valor !== 'string') return null;
  const nome = valor.trim();
  return nome.length > 0 && nome.length <= TAMANHO_MAX_NOME ? nome : null;
}

function validarEmail(valor) {
  if (typeof valor !== 'string') return null;
  const email = valor.trim().toLowerCase();
  if (!email || email.length > TAMANHO_MAX_EMAIL || !FORMATO_EMAIL.test(email)) return null;
  return email;
}

function validarSenha(valor) {
  if (typeof valor !== 'string') return null;
  if (valor.length < TAMANHO_MIN_SENHA || valor.length > TAMANHO_MAX_SENHA) return null;
  return valor;
}

async function registrarAtividade(pool, { organizationId, userId, acao, detalhes }) {
  await pool.query(
    'INSERT INTO activity_logs (organization_id, user_id, acao, detalhes) VALUES ($1, $2, $3, $4::jsonb)',
    [organizationId, userId, acao, JSON.stringify(detalhes)]
  );
}

/**
 * Roda `trabalho(cliente)` numa transação. `trabalho` devolve { status, corpo } para
 * responder sem erro (a transação é desfeita) ou { ok: valor } para confirmar.
 */
async function emTransacao(pool, trabalho) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await trabalho(cliente);
    if (resultado.ok !== undefined) {
      await cliente.query('COMMIT');
    } else {
      await cliente.query('ROLLBACK');
    }
    return resultado;
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw erro;
  } finally {
    cliente.release();
  }
}

function criarRotasTeam({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasTeam({ pool }): informe o pool do Postgres');
  }
  const exigeLogin = criarExigeLogin(pool);
  const somenteGestao = exigePapel('owner', 'manager');
  const router = express.Router();

  router.use(exigeLogin, somenteGestao);

  router.get('/', async (req, res) => {
    const { organizationId } = escopo(req);
    const { rows } = await pool.query(
      `SELECT ${COLUNAS} FROM users WHERE organization_id = $1 ORDER BY id`,
      [organizationId]
    );
    return res.status(200).json({ users: rows.map(montarUsuario) });
  });

  router.post('/', async (req, res) => {
    const { organizationId } = escopo(req);
    const corpo = objetoSimples(req.body);
    if (!corpo) return res.status(400).json({ error: MENSAGEM_DADOS });

    const nome = validarNome(corpo.nome);
    const email = validarEmail(corpo.email);
    const senha = validarSenha(corpo.senha);
    const papel = corpo.papel;
    if (!nome || !email || !senha || !PAPEIS_CRIAVEIS.includes(papel)) {
      return res.status(400).json({ error: MENSAGEM_DADOS });
    }
    // Só o dono cria gerente. Gerente cria só atendente.
    if (papel === 'manager' && req.user.papel !== 'owner') {
      return res.status(403).json({ error: MENSAGEM_PERMISSAO });
    }

    const senhaHash = await bcrypt.hash(senha, CUSTO_BCRYPT);
    let novo;
    try {
      const { rows } = await pool.query(
        // email_confirmado_em = now(): quem cadastra é o dono/gerente logado, que se responsabiliza
        // pelo e-mail. Sem isso o membro novo ficaria barrado no login (exige e-mail confirmado).
        // Um fluxo de convite por e-mail fica registrado em docs/registro-pendencias.md (R-040).
        `INSERT INTO users (organization_id, email, senha_hash, nome, papel, email_confirmado_em)
         VALUES ($1, $2, $3, $4, $5, now())
         RETURNING ${COLUNAS}`,
        [organizationId, email, senhaHash, nome, papel]
      );
      novo = rows[0];
    } catch (erro) {
      // E-mail único sem diferenciar caixa (índice em lower(email)). Mensagem genérica.
      if (erro && erro.code === CODIGO_UNIQUE_VIOLATION) {
        return res.status(409).json({ error: MENSAGEM_EMAIL_EM_USO });
      }
      throw erro;
    }

    await registrarAtividade(pool, {
      organizationId,
      userId: req.user.id,
      acao: 'usuario_criado',
      detalhes: { usuario_id: Number(novo.id), papel },
    });
    return res.status(201).json({ user: montarUsuario(novo) });
  });

  router.patch('/:id', async (req, res) => {
    const { organizationId } = escopo(req);
    const alvoId = idDoParametro(req.params.id);
    if (alvoId === null) return res.status(400).json({ error: MENSAGEM_DADOS });

    const corpo = objetoSimples(req.body);
    if (!corpo) return res.status(400).json({ error: MENSAGEM_DADOS });

    // Só nome e ativo mudam por aqui. Outros campos do corpo (papel, organization_id) são ignorados.
    const mudancas = {};
    if ('nome' in corpo) {
      const nome = validarNome(corpo.nome);
      if (!nome) return res.status(400).json({ error: MENSAGEM_DADOS });
      mudancas.nome = nome;
    }
    if ('ativo' in corpo) {
      if (typeof corpo.ativo !== 'boolean') return res.status(400).json({ error: MENSAGEM_DADOS });
      mudancas.ativo = corpo.ativo;
    }
    if (Object.keys(mudancas).length === 0) return res.status(400).json({ error: MENSAGEM_DADOS });

    const resultado = await emTransacao(pool, async (cliente) => {
      // Trava todos os usuários da org em ordem de id (mesma ordem em todas as transações: sem
      // deadlock). Assim a contagem de donos ativos não muda por outra requisição concorrente.
      const { rows: equipe } = await cliente.query(
        'SELECT id, papel, ativo FROM users WHERE organization_id = $1 ORDER BY id FOR UPDATE',
        [organizationId]
      );
      const alvo = equipe.find((u) => Number(u.id) === alvoId);
      // Outra organização cai aqui também: a lista é só desta org.
      if (!alvo) return { status: 404, corpo: { error: MENSAGEM_NAO_ENCONTRADO } };

      // Gerente mexe só em atendente. Dono e outro gerente ficam fora do alcance dele.
      if (req.user.papel === 'manager' && alvo.papel !== 'staff') {
        return { status: 403, corpo: { error: MENSAGEM_PERMISSAO } };
      }

      if (mudancas.ativo === false) {
        if (alvoId === req.user.id) {
          return { status: 409, corpo: { error: MENSAGEM_AUTO_DESATIVACAO } };
        }
        const donosAtivos = equipe.filter((u) => u.papel === 'owner' && u.ativo).length;
        if (alvo.papel === 'owner' && alvo.ativo && donosAtivos <= 1) {
          return { status: 409, corpo: { error: MENSAGEM_ULTIMO_DONO } };
        }
      }

      const { rows } = await cliente.query(
        `UPDATE users
            SET nome = COALESCE($1::text, nome),
                ativo = COALESCE($2::boolean, ativo)
          WHERE id = $3 AND organization_id = $4
        RETURNING ${COLUNAS}`,
        [mudancas.nome ?? null, mudancas.ativo ?? null, alvoId, organizationId]
      );
      return { ok: rows[0] };
    });

    if (resultado.ok === undefined) {
      return res.status(resultado.status).json(resultado.corpo);
    }

    let acao = 'usuario_atualizado';
    if (mudancas.ativo === false) acao = 'usuario_desativado';
    if (mudancas.ativo === true) acao = 'usuario_reativado';
    await registrarAtividade(pool, {
      organizationId,
      userId: req.user.id,
      acao,
      detalhes: { usuario_id: alvoId, campos: Object.keys(mudancas) },
    });
    return res.status(200).json({ user: montarUsuario(resultado.ok) });
  });

  // Erros inesperados sobem ao handler central de index.js (500 genérico, detalhe só no log).
  return router;
}

module.exports = { criarRotasTeam };
