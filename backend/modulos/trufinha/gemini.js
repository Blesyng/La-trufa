'use strict';
/**
 * Chamada ao Gemini com function calling para a Trufinha. Reaproveita chave, modelo e mimes de
 * áudio do módulo ia (header x-goog-api-key, nunca na URL). fetchImpl injetável nos testes.
 */
const iaServico = require('../ia/servico');
const { regraDeNegocio } = require('../../utils/http');

const TIMEOUT_MS = 30_000;
const TIMEOUT_AUDIO_MS = 45_000;
const MSG_SEM_CHAVE = 'A Trufinha ainda não foi ligada: falta a chave do Gemini.';
const MSG_FALHA = 'A Trufinha não conseguiu responder agora. Tente de novo em instantes.';

const TRANSITORIO = new Set([429, 500, 502, 503, 504]);
const ESPERA_RETENTATIVA_MS = 1500;

/** Uma nova tentativa em falha passageira do Gemini (sobrecarga, 5xx, rede); erro de pedido não repete. */
async function chamarGemini(opcoes) {
  try {
    return await chamarGeminiUmaVez(opcoes);
  } catch (erro) {
    const passageira = erro && (TRANSITORIO.has(erro.statusHttp) || erro.name === 'TypeError');
    if (!passageira) throw erro;
    await new Promise((r) => setTimeout(r, opcoes.esperaMs ?? ESPERA_RETENTATIVA_MS));
    return chamarGeminiUmaVez(opcoes);
  }
}

async function chamarGeminiUmaVez({ apiKey, modelo, fetchImpl, corpo, audio = false }) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch indisponível no runtime.');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`;
  const resposta = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(audio ? TIMEOUT_AUDIO_MS : TIMEOUT_MS),
  });
  if (!resposta || !resposta.ok) {
    const erro = new Error('Resposta HTTP inválida do Gemini.');
    erro.statusHttp = resposta ? resposta.status : null;
    throw erro;
  }
  return resposta.json();
}

function partesDa(dados) {
  const partes = dados?.candidates?.[0]?.content?.parts;
  return Array.isArray(partes) ? partes : [];
}

function exigirChave() {
  const apiKey = iaServico.obterChaveGemini();
  if (!apiKey) throw regraDeNegocio(MSG_SEM_CHAVE, 503);
  return apiKey;
}

module.exports = { chamarGemini, partesDa, exigirChave, MSG_SEM_CHAVE, MSG_FALHA };
