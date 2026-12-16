'use strict';
const { regraDeNegocio } = require('../../utils/http');

const MAX_LINHAS = 100;
const MAX_TEXTO_CAMPO = 500;
// Nunca vai para o modelo: segredos, tokens, hashes e dados do sistema (foto pesada incluída).
const CHAVE_PROIBIDA = /(hash|token|senha|password|secret|segredo|refresh|api_?key|^foto$|ip_?address|user_?agent)/i;

/** Copia profunda para o modelo: remove chaves sensíveis, corta textos e listas longas. */
function paraOModelo(valor, profundidade = 0) {
  if (profundidade > 8) return null;
  if (Array.isArray(valor)) return valor.slice(0, MAX_LINHAS).map((v) => paraOModelo(v, profundidade + 1));
  if (valor instanceof Date) return valor.toISOString();
  if (valor && typeof valor === 'object') {
    const saida = {};
    for (const [k, v] of Object.entries(valor)) {
      if (CHAVE_PROIBIDA.test(k)) continue;
      saida[k] = paraOModelo(v, profundidade + 1);
    }
    return saida;
  }
  if (typeof valor === 'string' && valor.length > MAX_TEXTO_CAMPO) return `${valor.slice(0, MAX_TEXTO_CAMPO)}...`;
  return valor;
}

/** 1250 -> "12,50". Dinheiro entra sempre em centavos inteiros; os serviços leem reais como texto. */
function centavosParaReais(centavos, nome = 'Valor') {
  if (!Number.isSafeInteger(centavos) || centavos < 0) {
    throw regraDeNegocio(`${nome} inválido: informe centavos inteiros (ex.: 1250 para R$ 12,50).`);
  }
  return `${Math.floor(centavos / 100)},${String(centavos % 100).padStart(2, '0')}`;
}

function dinheiro(centavos) {
  if (centavos === null || centavos === undefined) return null;
  const n = Number(centavos);
  return `R$ ${Math.floor(n / 100).toLocaleString('pt-BR')},${String(n % 100).padStart(2, '0')}`;
}

/** Retrato da linha para o antes/desfazer. A imagem do produto fica de fora: a Trufinha não mexe nela e ela é pesada. */
async function fotoDaLinha(q, tabela, organizationId, id, { travar = false } = {}) {
  const { rows } = await q.query(
    `SELECT to_jsonb(t) - 'foto' AS foto FROM ${tabela} t WHERE t.id = $1 AND t.organization_id = $2${travar ? ' FOR UPDATE' : ''}`,
    [id, organizationId]
  );
  return rows[0] ? rows[0].foto : null;
}

/** Restaura as colunas da foto (tipos corretos via jsonb_populate_record). Só colunas do próprio banco. */
/** updated_at também volta ao valor de antes: o cadastro fica idêntico ao que era (e o desfazer da criação continua possível). */
async function restaurarLinha(q, tabela, organizationId, id, foto, fora = ['id', 'organization_id', 'created_at']) {
  const colunas = Object.keys(foto).filter((c) => /^[a-z_0-9]+$/.test(c) && !fora.includes(c));
  if (colunas.length === 0) return;
  const sets = colunas.map((c) => `${c} = r.${c}`).join(', ');
  await q.query(
    `UPDATE ${tabela} t SET ${sets} FROM jsonb_populate_record(NULL::${tabela}, $3::jsonb) r
      WHERE t.id = $1 AND t.organization_id = $2`,
    [id, organizationId, JSON.stringify(foto)]
  );
}

function mesmoInstante(a, b) {
  return Boolean(a) && Boolean(b) && String(a) === String(b);
}

const MSG_MUDOU_DEPOIS = 'Não dá para desfazer: esse cadastro foi alterado depois. Ajuste direto na tela.';
const MSG_USADO_DEPOIS = 'Não dá para desfazer: esse cadastro já foi usado em outros registros. Ajuste direto na tela.';

/** DELETE que vira recusa clara se algo já depende da linha (violação de chave estrangeira). */
async function apagarCriado(q, sql, params) {
  try {
    return await q.query(sql, params);
  } catch (erro) {
    if (erro && erro.code === '23503') throw regraDeNegocio(MSG_USADO_DEPOIS, 409);
    throw erro;
  }
}

/** Erro de alteração posterior: a tela pode oferecer "restaurar mesmo assim" (forcar). */
function erroMudouDepois() {
  const erro = regraDeNegocio(MSG_MUDOU_DEPOIS, 409);
  erro.codigo = 'mudou_depois';
  return erro;
}

/** Erro que a usuária pode entender: regra de negócio, nome repetido ou cadastro em uso. Outros: null (defeito). */
function comoRegra(erro) {
  if (erro && erro.isRegraDeNegocio) return erro;
  if (erro && erro.code === '23505') return regraDeNegocio('Já existe outro cadastro com esse nome ou dado.', 409);
  if (erro && erro.code === '23503') return regraDeNegocio(MSG_USADO_DEPOIS, 409);
  return null;
}

module.exports = {
  erroMudouDepois,
  comoRegra,
  MAX_LINHAS,
  paraOModelo,
  centavosParaReais,
  dinheiro,
  fotoDaLinha,
  restaurarLinha,
  mesmoInstante,
  apagarCriado,
  MSG_MUDOU_DEPOIS,
  MSG_USADO_DEPOIS,
};
