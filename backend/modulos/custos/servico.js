'use strict';
/**
 * Configurações de custo e taxas da loja ("Custos e taxas"). Uma linha por loja em cost_settings.
 *
 * Dinheiro em CENTAVOS inteiros e percentuais em PONTOS-BASE inteiros (100 bp = 1%). A API usa
 * os mesmos nomes da coluna (sufixos _centavos e _bp). Número fracionado, texto ou fora da faixa
 * é recusado (400): nada de float em dinheiro.
 *
 * Sem linha = loja ainda não configurou: a leitura devolve os padrões com `configurado: false`.
 */
const { regraDeNegocio } = require('../../utils/http');
const custo = require('../../servicos/custo');

const MSG_DADOS = 'Dados inválidos';

// campo da API -> { coluna, máximo, padrão }. Pontos-base vão de 0 a 10000 (100%).
const CAMPOS = Object.freeze({
  valor_hora_centavos: { coluna: 'valor_hora_centavos', maximo: 10_000_000, padrao: 0 },
  gas_luz_agua_bp: { coluna: 'gas_luz_agua_bp', maximo: 10000, padrao: 0 },
  taxa_pagamento_bp: { coluna: 'taxa_pagamento_bp', maximo: 10000, padrao: 0 },
  entrega_propria_centavos: { coluna: 'entrega_propria_centavos', maximo: 10_000_000, padrao: 0 },
  unidades_por_pedido: { coluna: 'unidades_por_pedido', minimo: 1, maximo: 1000, padrao: 1 },
  margem_desejada_bp: { coluna: 'margem_desejada_bp', maximo: 9900, padrao: 3000 },
  comissao_99_bp: { coluna: 'comissao_99_bp', maximo: 10000, padrao: 0 },
  taxa_pagamento_99_bp: { coluna: 'taxa_pagamento_99_bp', maximo: 10000, padrao: 0 },
  taxa_fixa_99_centavos: { coluna: 'taxa_fixa_99_centavos', maximo: 10_000_000, padrao: 0 },
  mensalidade_99_centavos: { coluna: 'mensalidade_99_centavos', maximo: 100_000_000, padrao: 0 },
  cupom_99_bp: { coluna: 'cupom_99_bp', maximo: 10000, padrao: 0 },
});
const NOMES = Object.keys(CAMPOS);

function padroes() {
  return Object.fromEntries(NOMES.map((nome) => [nome, CAMPOS[nome].padrao]));
}

function objetoSimples(valor) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
  return valor;
}

/**
 * Corpo do PUT. Campo ausente mantém o valor atual (ou o padrão, na primeira gravação).
 * Soma das taxas de pagamento + margem (WhatsApp) e das taxas da 99 precisa ficar abaixo de 100%,
 * senão não existe preço que feche a conta.
 */
function validarCorpo(corpo) {
  const obj = objetoSimples(corpo);
  if (!obj) throw regraDeNegocio(MSG_DADOS);
  const dados = {};
  for (const nome of NOMES) {
    if (obj[nome] === undefined) continue;
    const { minimo = 0, maximo } = CAMPOS[nome];
    const valor = obj[nome];
    if (!Number.isSafeInteger(valor) || valor < minimo || valor > maximo) {
      throw regraDeNegocio(`Valor inválido em ${nome}: use um número inteiro de ${minimo} a ${maximo}.`);
    }
    dados[nome] = valor;
  }
  if (Object.keys(dados).length === 0) throw regraDeNegocio(MSG_DADOS);
  return dados;
}

function conferirSomas(valores) {
  if (valores.taxa_pagamento_bp + valores.margem_desejada_bp >= 10000) {
    throw regraDeNegocio('A taxa de pagamento e a margem desejada somam 100% ou mais.');
  }
  if (valores.comissao_99_bp + valores.taxa_pagamento_99_bp + valores.cupom_99_bp >= 10000) {
    throw regraDeNegocio('Comissão, pagamento online e cupom da 99 somam 100% ou mais.');
  }
}

function publicar(linha) {
  if (!linha) return { configurado: false, ...padroes(), updated_at: null };
  return {
    configurado: true,
    ...Object.fromEntries(NOMES.map((nome) => [nome, Number(linha[CAMPOS[nome].coluna])])),
    updated_at: linha.updated_at,
  };
}

async function lerConfig(pool, organizationId) {
  const { rows } = await pool.query('SELECT * FROM cost_settings WHERE organization_id = $1', [organizationId]);
  return publicar(rows[0]);
}

/** Grava (upsert) os campos enviados. Os demais mantêm o valor atual. */
async function gravarConfig(pool, organizationId, corpo, usuarioId = null) {
  const dados = validarCorpo(corpo);
  const atual = await lerConfig(pool, organizationId);
  const novo = { ...padroes(), ...Object.fromEntries(NOMES.map((n) => [n, atual[n]])), ...dados };
  conferirSomas(novo);
  const colunas = NOMES.map((n) => CAMPOS[n].coluna);
  const { rows } = await pool.query(
    `INSERT INTO cost_settings (organization_id, ${colunas.join(', ')}, updated_at)
     VALUES ($1, ${colunas.map((_, i) => `$${i + 2}`).join(', ')}, now())
     ON CONFLICT (organization_id) DO UPDATE SET
       ${colunas.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}, updated_at = now()
     RETURNING *`,
    [organizationId, ...NOMES.map((n) => novo[n])]
  );
  await pool.query(
    `INSERT INTO activity_logs (organization_id, user_id, acao, detalhes) VALUES ($1, $2, 'custos_config_atualizada', $3::jsonb)`,
    [organizationId, usuarioId, JSON.stringify({ campos: Object.keys(dados) })]
  ).catch(() => {});
  return publicar(rows[0]);
}

module.exports = { lerConfig, gravarConfig, validarCorpo, conferirSomas, CAMPOS, MSG_DADOS, carregarConfig: custo.carregarConfig };
