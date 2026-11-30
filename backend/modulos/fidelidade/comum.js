'use strict';

const crypto = require('node:crypto');

// Alfabeto legível sem ambiguidade (sem 0, O, 1, I, L) -> 31 caracteres.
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

function gerarTexto(tamanho) {
  let out = '';
  for (let i = 0; i < tamanho; i++) out += ALFABETO[crypto.randomInt(0, ALFABETO.length)];
  return out;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || ''), 'utf8').digest('hex');
}

function novoToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function idPositivo(valor, mensagem) {
  const n = Number(valor);
  if (!Number.isSafeInteger(n) || n <= 0) throw new ErroFidelidade(mensagem, 400);
  return n;
}

module.exports = { ALFABETO, ErroFidelidade, normalizarWhatsapp, gerarTexto, hashToken, novoToken, idPositivo };
