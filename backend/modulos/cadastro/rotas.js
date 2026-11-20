'use strict';
/**
 * Rotas do cadastro (A8). Montadas em /api/ pelo módulo (ver index.js), com subcaminhos:
 *
 *   POST /api/cadastro                 cria loja + dono (202, resposta igual exista o e-mail ou não)
 *   POST /api/cadastro/confirmar       confirma o e-mail pelo token (uso único, 24 h)
 *   POST /api/cadastro/reenviar        novo link de confirmação (202 sempre igual)
 *   POST /api/cadastro/senha/esqueci   envia código de 6 dígitos (202 sempre igual)
 *   POST /api/cadastro/senha/redefinir troca a senha com o código e revoga as sessões
 *
 * Respostas de sucesso não dizem se a conta existe. Erros internos viram 500 'Erro interno'
 * pelo handler central de index.js. O envio de e-mail é disparado depois do COMMIT e não
 * segura a resposta (falha de SMTP não derruba a requisição).
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = require('express-rate-limit');
const bcrypt = require('bcrypt');
const logger = require('../../utils/logger');
const { normalizarEmail } = require('../../middlewares/limiters');
const { criarServicoEmail, configurarEmailDoAmbiente, registrarNoBanco } = require('../../servicos/email');
const {
  CUSTO_BCRYPT,
  validarCadastro,
  senhaValida,
  emailValido,
  cadastrar,
  confirmarEmail,
  reenviarConfirmacao,
  pedirCodigoRedefinicao,
  redefinirSenha,
} = require('./servico');
const { atribuirPlanoInicial } = require('../planos/servico');

const HORA_MS = 60 * 60 * 1000;
const QUINZE_MIN_MS = 15 * 60 * 1000;
const MENSAGEM_DADOS = 'Dados inválidos';
const MENSAGEM_429 = { error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' };
const MENSAGEM_CADASTRO = 'Se os dados estiverem corretos, enviamos um e-mail de confirmação.';
const MENSAGEM_REENVIO = 'Se o e-mail estiver aguardando confirmação, enviamos um novo link.';
const MENSAGEM_ESQUECI = 'Se o e-mail estiver cadastrado, enviamos um código de redefinição.';
const MENSAGEM_CONFIRMADO = 'E-mail confirmado. Já pode entrar.';
const MENSAGEM_TOKEN_INVALIDO = 'Link inválido ou expirado. Peça um novo e-mail de confirmação.';
const MENSAGEM_CODIGO_INVALIDO = 'Código inválido ou expirado.';
const MENSAGEM_REDEFINIDA = 'Senha redefinida. Entre com a nova senha.';

/** E-mail do corpo já normalizado, ou null. Usado pelos limitadores por e-mail. */
function emailDoCorpo(req) {
  return normalizarEmail(req.body && req.body.email);
}

/** Limite por IP. Conta todas as requisições. */
function limitarPorIp({ max, janelaMs }) {
  return rateLimit({
    windowMs: janelaMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `ip:${ipKeyGenerator(req.ip)}`,
    message: MENSAGEM_429,
  });
}

/** Limite por e-mail normalizado. Sem e-mail válido no corpo, não se aplica (a rota responde por conta própria). */
function limitarPorEmail({ max, janelaMs }) {
  return rateLimit({
    windowMs: janelaMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => emailDoCorpo(req) === null,
    keyGenerator: (req) => `email:${emailDoCorpo(req)}`,
    message: MENSAGEM_429,
  });
}

/**
 * Dispara o envio sem esperar por ele. O serviço de e-mail já não lança por falha de envio;
 * este catch cobre só erro de programação, para não virar rejeição sem tratamento.
 */
function despachar(servicoEmail, dados) {
  if (!dados) return;
  Promise.resolve()
    .then(() => servicoEmail.enviar(dados))
    .catch((erro) => logger.error('Erro inesperado no envio de e-mail', { template: dados.template, erro: erro && erro.name }));
}

function criarRotasCadastro({ pool, limites, email, atribuirPlano = atribuirPlanoInicial } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasCadastro({ pool }): informe o pool do Postgres');
  }
  const servicoEmail = email || criarServicoEmail({
    ...configurarEmailDoAmbiente(process.env),
    registrar: registrarNoBanco(pool),
  });
  const cfg = (chave, padrao) => (limites && limites[chave] !== undefined ? limites[chave] : padrao);

  const cadastroIp = limitarPorIp({ max: cfg('cadastroIpMax', 5), janelaMs: HORA_MS });
  const cadastroEmail = limitarPorEmail({ max: cfg('cadastroEmailMax', 3), janelaMs: HORA_MS });
  const confirmarIp = limitarPorIp({ max: cfg('confirmarIpMax', 30), janelaMs: QUINZE_MIN_MS });
  const reenviarIp = limitarPorIp({ max: cfg('reenviarIpMax', 5), janelaMs: HORA_MS });
  const reenviarEmail = limitarPorEmail({ max: cfg('reenviarEmailMax', 3), janelaMs: HORA_MS });
  const esqueciIp = limitarPorIp({ max: cfg('esqueciIpMax', 10), janelaMs: HORA_MS });
  const esqueciEmail = limitarPorEmail({ max: cfg('esqueciEmailMax', 3), janelaMs: HORA_MS });
  const redefinirIp = limitarPorIp({ max: cfg('redefinirIpMax', 20), janelaMs: QUINZE_MIN_MS });
  const redefinirEmail = limitarPorEmail({ max: cfg('redefinirEmailMax', 10), janelaMs: QUINZE_MIN_MS });

  const router = express.Router();

  router.post('/cadastro', cadastroIp, cadastroEmail, async (req, res) => {
    const dados = validarCadastro(req.body);
    if (!dados) return res.status(400).json({ error: MENSAGEM_DADOS });

    // bcrypt roda dentro de cadastrar() nos dois caminhos (novo e duplicado): o tempo não revela a conta.
    const resultado = await cadastrar({ pool, dados, atribuirPlano });
    if (resultado.duplicado) {
      // Conta já existe: nada é criado; o dono recebe um aviso neutro.
      despachar(servicoEmail, {
        para: resultado.duplicado.email,
        template: 'cadastro_duplicado',
        dados: {},
        organizationId: resultado.duplicado.organization_id,
      });
    } else {
      despachar(servicoEmail, {
        para: dados.email,
        template: 'confirmacao_email',
        dados: { nome: dados.nome, token: resultado.criado.token },
        organizationId: resultado.criado.organizationId,
      });
    }
    return res.status(202).json({ mensagem: MENSAGEM_CADASTRO });
  });

  router.post('/cadastro/confirmar', confirmarIp, async (req, res) => {
    const token = req.body && typeof req.body === 'object' ? req.body.token : undefined;
    const ok = await confirmarEmail({ pool, token });
    if (!ok) return res.status(400).json({ error: MENSAGEM_TOKEN_INVALIDO });
    return res.status(200).json({ mensagem: MENSAGEM_CONFIRMADO });
  });

  router.post('/cadastro/reenviar', reenviarIp, reenviarEmail, async (req, res) => {
    const para = emailDoCorpo(req);
    if (para && emailValido(para)) {
      const envio = await reenviarConfirmacao({ pool, para });
      despachar(servicoEmail, envio && { ...envio });
    }
    return res.status(202).json({ mensagem: MENSAGEM_REENVIO });
  });

  router.post('/cadastro/senha/esqueci', esqueciIp, esqueciEmail, async (req, res) => {
    const para = emailDoCorpo(req);
    if (para && emailValido(para)) {
      const envio = await pedirCodigoRedefinicao({ pool, para });
      despachar(servicoEmail, envio && { ...envio });
    }
    return res.status(202).json({ mensagem: MENSAGEM_ESQUECI });
  });

  router.post('/cadastro/senha/redefinir', redefinirIp, redefinirEmail, async (req, res) => {
    const corpo = req.body && typeof req.body === 'object' ? req.body : {};
    const para = emailValido(corpo.email);
    const codigo = typeof corpo.codigo === 'string' && /^\d{6}$/.test(corpo.codigo) ? corpo.codigo : null;
    if (!para || !codigo || !senhaValida(corpo.novaSenha)) {
      return res.status(400).json({ error: MENSAGEM_DADOS });
    }
    const senhaHash = await bcrypt.hash(corpo.novaSenha, CUSTO_BCRYPT);
    const envio = await redefinirSenha({ pool, para, codigo, senhaHash });
    if (!envio) return res.status(400).json({ error: MENSAGEM_CODIGO_INVALIDO });
    despachar(servicoEmail, envio);
    return res.status(200).json({ mensagem: MENSAGEM_REDEFINIDA });
  });

  return router;
}

module.exports = { criarRotasCadastro };
