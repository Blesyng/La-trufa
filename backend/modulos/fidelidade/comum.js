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

/**
 * WhatsApp público da loja (opcional): null ou vazio grava null; 10-11 dígitos recebem prefixo 55;
 * exige formato final ^55[0-9]{10,11}$.
 */
function normalizarWhatsappLoja(valor) {
  if (valor === null) return null;
  if (typeof valor !== 'string') {
    throw new ErroFidelidade('WhatsApp da loja inválido. Use DDD + número (ex.: 11999998888).', 400);
  }
  const limpo = valor.trim();
  if (!limpo) return null;
  const digitos = limpo.replace(/\D/g, '');
  if (!digitos) {
    throw new ErroFidelidade('WhatsApp da loja inválido. Use DDD + número (ex.: 11999998888).', 400);
  }
  const comDdi = (digitos.length === 10 || digitos.length === 11) ? `55${digitos}` : digitos;
  if (!/^55[0-9]{10,11}$/.test(comDdi)) {
    throw new ErroFidelidade('WhatsApp da loja inválido. Use DDD + número (ex.: 11999998888).', 400);
  }
  return comDdi;
}

/** Instagram público da loja (opcional): remove '@' iniciais extras; até 60 caracteres; vazio -> null. */
function normalizarInstagramLoja(valor) {
  if (valor === null) return null;
  if (typeof valor !== 'string') {
    throw new ErroFidelidade('Instagram da loja inválido (use texto de até 60 caracteres).', 400);
  }
  const bruto = valor.trim();
  if (!bruto) return null;
  const limpo = bruto.replace(/^@+/, '').trim();
  if (!limpo) {
    if (bruto.length > 60) {
      throw new ErroFidelidade('Instagram da loja deve ter no máximo 60 caracteres.', 400);
    }
    return null;
  }
  if (limpo.length > 60) {
    throw new ErroFidelidade('Instagram da loja deve ter no máximo 60 caracteres.', 400);
  }
  return limpo;
}

/** Texto público opcional com limite de caracteres. null ou vazio -> null. */
function normalizarTextoOpcional(valor, maximo, rotulo) {
  if (valor === null) return null;
  if (typeof valor !== 'string') {
    throw new ErroFidelidade(`${rotulo} inválido (use texto de até ${maximo} caracteres).`, 400);
  }
  const texto = valor.trim();
  if (!texto) return null;
  if (texto.length > maximo) {
    throw new ErroFidelidade(`${rotulo} deve ter no máximo ${maximo} caracteres.`, 400);
  }
  return texto;
}

module.exports = {
  ALFABETO,
  ErroFidelidade,
  normalizarWhatsapp,
  normalizarWhatsappLoja,
  normalizarInstagramLoja,
  normalizarTextoOpcional,
  gerarTexto,
  hashToken,
  novoToken,
  idPositivo,
};
