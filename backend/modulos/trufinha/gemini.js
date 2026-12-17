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
const MSG_COTA_MINUTO = 'A Trufinha recebeu pedidos demais em pouco tempo (limite do Google). Espere um minuto e envie de novo.';
const MSG_COTA_DIA = 'A cota de hoje da Trufinha no Google acabou. Para não parar mais, é preciso aumentar o limite da conta do Gemini.';
const MSG_OCUPADO = 'O Gemini está sobrecarregado agora. Espere um pouquinho e envie de novo.';
const MSG_DEMOROU = 'Esse pedido demorou demais. Tente dividir em partes menores.';

const TRANSITORIO = new Set([429, 500, 502, 503, 504]);
const ESPERAS_MS = [1500, 4000];
/** Tempo mínimo que ainda vale a pena para mais uma chamada. */
const FOLGA_MS = 5000;

/** Do corpo de erro do Google só interessam a cota estourada e a espera sugerida (nunca o texto enviado). */
async function lerErro(resposta) {
  const erro = new Error('Resposta HTTP inválida do Gemini.');
  erro.statusHttp = resposta ? resposta.status : null;
  if (!resposta) return erro;
  try {
    const detalhes = (await resposta.json())?.error?.details;
    for (const d of Array.isArray(detalhes) ? detalhes : []) {
      const cota = d?.violations?.[0]?.quotaId;
      if (typeof cota === 'string') erro.cota = cota.slice(0, 120);
      const espera = /^(\d+(?:\.\d+)?)s$/.exec(d?.retryDelay ?? '');
      if (espera) erro.esperaMs = Math.ceil(Number(espera[1]) * 1000);
    }
  } catch { /* corpo ilegível: fica só o status */ }
  return erro;
}

const ehCotaDiaria = (erro) => erro?.statusHttp === 429 && /PerDay/i.test(erro.cota ?? '');

/**
 * Até 3 tentativas em falha passageira (limite por minuto, sobrecarga, rede, demora), respeitando a
 * espera que o Google pede e o prazo da mensagem. Cota do dia e erro de pedido não repetem.
 */
async function chamarGemini(opcoes) {
  const prazo = opcoes.prazo ?? Infinity;
  for (let i = 0; ; i += 1) {
    try {
      return await chamarGeminiUmaVez(opcoes, prazo);
    } catch (erro) {
      const passageira = erro && (TRANSITORIO.has(erro.statusHttp) || erro.name === 'TypeError' || erro.name === 'TimeoutError');
      const espera = opcoes.esperaMs ?? erro?.esperaMs ?? ESPERAS_MS[i];
      if (!passageira || ehCotaDiaria(erro) || i >= ESPERAS_MS.length || Date.now() + espera + FOLGA_MS > prazo) throw erro;
      await new Promise((r) => setTimeout(r, espera));
    }
  }
}

async function chamarGeminiUmaVez({ apiKey, modelo, fetchImpl, corpo, audio = false }, prazo) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch indisponível no runtime.');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`;
  const limite = Math.max(1000, Math.min(audio ? TIMEOUT_AUDIO_MS : TIMEOUT_MS, prazo - Date.now()));
  const resposta = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(limite),
  });
  if (!resposta || !resposta.ok) throw await lerErro(resposta);
  return resposta.json();
}

/**
 * Motivo em português. Nunca usa 502/504 (proxies podem trocar o corpo pela página de erro deles)
 * nem 503 (a tela entende como "não foi ligada" e trava o campo).
 */
function erroParaUsuaria(erro) {
  if (ehCotaDiaria(erro)) return regraDeNegocio(MSG_COTA_DIA, 429);
  if (erro?.statusHttp === 429) return regraDeNegocio(MSG_COTA_MINUTO, 429);
  if (erro?.statusHttp === 503) return regraDeNegocio(MSG_OCUPADO, 500);
  if (erro?.name === 'TimeoutError' || erro?.statusHttp === 504) return regraDeNegocio(MSG_DEMOROU, 500);
  return regraDeNegocio(MSG_FALHA, 500);
}

const dadosDoErro = (erro) => ({ motivo: erro?.name ?? 'ErroDesconhecido', status: erro?.statusHttp ?? null, cota: erro?.cota ?? null });

function partesDa(dados) {
  const partes = dados?.candidates?.[0]?.content?.parts;
  return Array.isArray(partes) ? partes : [];
}

function exigirChave() {
  const apiKey = iaServico.obterChaveGemini();
  if (!apiKey) throw regraDeNegocio(MSG_SEM_CHAVE, 503);
  return apiKey;
}

module.exports = {
  chamarGemini, partesDa, exigirChave, erroParaUsuaria, dadosDoErro, FOLGA_MS,
  MSG_SEM_CHAVE, MSG_FALHA, MSG_COTA_MINUTO, MSG_COTA_DIA, MSG_DEMOROU,
};
