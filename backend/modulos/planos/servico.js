'use strict';
/**
 * Regra do motor de planos (sem HTTP, testável direto com um pool ou cliente).
 *
 * - atribuirPlanoInicial: cria a assinatura de trial na transação do cadastro (A8).
 * - planoEfetivo: plano que vale AGORA para a loja. O trial vencido vira 'gratis' na
 *   própria consulta (sem job).
 * - criarExigeRecurso(pool): middleware que responde 402 quando o plano não inclui o recurso.
 * - contarLimite / verificarLimite: limites numéricos (ex.: receitas do plano Grátis).
 */
const { RECURSOS, LIMITES, temRecurso } = require('../../utils/planFeatures');
const { escopo } = require('../../middlewares/tenant');

const DIAS_TRIAL = 14;
// Trial de cadastro: o plano 'loja' completo. Ao expirar, cai para 'gratis'.
const PLANO_TRIAL = 'loja';
const PLANO_PADRAO = 'gratis';

const MENSAGEM_RECURSO = 'Recurso não disponível no seu plano';
const MENSAGEM_LIMITE = 'Limite do seu plano atingido';

// Índice parcial uma_vigente da migração 0002: o predicado precisa ser o mesmo para o ON CONFLICT.
const SQL_ATRIBUIR_TRIAL = `
  INSERT INTO subscriptions (organization_id, plan_id, status, trial_ate)
  VALUES ($1, $2, 'trial', now() + make_interval(days => $3))
  ON CONFLICT (organization_id) WHERE status IN ('trial', 'ativa', 'inadimplente')
  DO NOTHING`;

// A assinatura atual é a de maior id. Trial vencido é calculado aqui, com now() do banco.
const SQL_ASSINATURA_ATUAL = `
  SELECT p.codigo, p.nome, p.preco_centavos, p.limites, p.recursos,
         s.status, s.trial_ate,
         (s.status = 'trial' AND s.trial_ate <= now()) AS trial_expirado
    FROM subscriptions s
    JOIN plans p ON p.id = s.plan_id
   WHERE s.organization_id = $1
   ORDER BY s.id DESC
   LIMIT 1`;

const SQL_PLANO_POR_CODIGO = `
  SELECT codigo, nome, preco_centavos, limites, recursos
    FROM plans
   WHERE codigo = $1`;

function exigirIdOrganizacao(organizationId) {
  if (!Number.isSafeInteger(organizationId) || organizationId <= 0) {
    throw new TypeError('organizationId deve ser inteiro positivo');
  }
  return organizationId;
}

/**
 * Cria a assinatura de trial da loja dentro da transação do chamador.
 * `cliente` é um client do pg já em transação (o cadastro abre e fecha a transação).
 * Idempotente: se a loja já tem assinatura vigente, não cria outra. Devolve { criada }.
 */
async function atribuirPlanoInicial(cliente, organizationId) {
  if (!cliente || typeof cliente.query !== 'function') {
    throw new TypeError('atribuirPlanoInicial(cliente, organizationId): informe o client do pg');
  }
  const id = exigirIdOrganizacao(organizationId);
  const { rows } = await cliente.query('SELECT id FROM plans WHERE codigo = $1', [PLANO_TRIAL]);
  if (!rows[0]) throw new Error(`Plano "${PLANO_TRIAL}" ausente: migração 0002 não aplicada`);

  const resultado = await cliente.query(SQL_ATRIBUIR_TRIAL, [id, rows[0].id, DIAS_TRIAL]);
  return { criada: resultado.rowCount === 1 };
}

async function planoPadrao(pool, situacao, trialAte) {
  const { rows } = await pool.query(SQL_PLANO_POR_CODIGO, [PLANO_PADRAO]);
  if (!rows[0]) throw new Error(`Plano "${PLANO_PADRAO}" ausente: migração 0002 não aplicada`);
  return { ...rows[0], situacao, trial_ate: trialAte ?? null };
}

/**
 * Plano que vale agora para a loja:
 *   { codigo, nome, preco_centavos, limites, recursos, situacao, trial_ate }
 * situacao: 'trial' | 'ativa' | 'inadimplente' | 'trial_expirado' | 'cancelada' | 'sem_assinatura'.
 * Trial vencido, assinatura cancelada e loja sem assinatura valem 'gratis'.
 * 'inadimplente' mantém o plano: a carência é definida na F2 (cobrança).
 */
async function planoEfetivo(pool, organizationId) {
  const id = exigirIdOrganizacao(organizationId);
  const { rows } = await pool.query(SQL_ASSINATURA_ATUAL, [id]);
  const atual = rows[0];

  if (!atual) return planoPadrao(pool, 'sem_assinatura', null);
  if (atual.status === 'cancelada') return planoPadrao(pool, 'cancelada', atual.trial_ate);
  if (atual.trial_expirado) return planoPadrao(pool, 'trial_expirado', atual.trial_ate);

  return {
    codigo: atual.codigo,
    nome: atual.nome,
    preco_centavos: Number(atual.preco_centavos),
    limites: atual.limites,
    recursos: atual.recursos,
    situacao: atual.status,
    trial_ate: atual.trial_ate,
  };
}

/**
 * Fábrica do middleware exigeRecurso. Precisa vir DEPOIS de exigeLogin (usa req.user via escopo).
 * exigeRecurso(nome) responde 402 { error, recurso } sem dado do plano nem da loja.
 * Nome fora de RECURSOS lança erro já na montagem da rota.
 */
function criarExigeRecurso(pool) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarExigeRecurso(pool): informe o pool do Postgres');
  }
  return function exigeRecurso(nome) {
    if (!RECURSOS.includes(nome)) {
      throw new TypeError(`exigeRecurso: recurso desconhecido "${String(nome)}"`);
    }
    return async function exigeRecursoMiddleware(req, res, next) {
      const { organizationId } = escopo(req);
      const plano = await planoEfetivo(pool, organizationId);
      if (!temRecurso(plano, nome)) {
        return res.status(402).json({ error: MENSAGEM_RECURSO, recurso: nome });
      }
      return next();
    };
  };
}

/**
 * Limite numérico do plano atual para a chave (ex.: 'receitas').
 * Devolve o máximo (number) ou null quando o plano não tem limite nessa chave.
 */
async function contarLimite(pool, organizationId, chave) {
  if (!LIMITES.includes(chave)) {
    throw new TypeError(`Limite desconhecido: ${String(chave)}`);
  }
  const plano = await planoEfetivo(pool, organizationId);
  const valor = plano.limites ? plano.limites[chave] : undefined;
  if (valor === undefined || valor === null) return null;
  if (!Number.isSafeInteger(valor) || valor < 0) {
    throw new Error(`Limite "${chave}" inválido no plano "${plano.codigo}"`);
  }
  return valor;
}

/**
 * Pode criar mais um item? `usoAtual` é a quantidade que a loja JÁ tem.
 * Permitido enquanto usoAtual < limite. Caso contrário devolve { permitido:false, status:402 }.
 */
async function verificarLimite(pool, organizationId, chave, usoAtual) {
  if (!Number.isSafeInteger(usoAtual) || usoAtual < 0) {
    throw new TypeError('usoAtual deve ser inteiro não negativo');
  }
  const limite = await contarLimite(pool, organizationId, chave);
  if (limite === null || usoAtual < limite) {
    return { permitido: true, limite };
  }
  return { permitido: false, status: 402, error: MENSAGEM_LIMITE, chave, limite };
}

module.exports = {
  DIAS_TRIAL,
  PLANO_TRIAL,
  PLANO_PADRAO,
  atribuirPlanoInicial,
  planoEfetivo,
  criarExigeRecurso,
  contarLimite,
  verificarLimite,
};
