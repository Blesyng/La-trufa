'use strict';
/**
 * Gastos extras (/api/financeiro/gastos): owner e manager. Dinheiro em centavos inteiros.
 *
 *  GET    /gastos?mes=AAAA-MM   lista do mês (sem mês: mês atual), cada item com `grupo`
 *                        (ingredientes | utensilios | contas) e `subtotais` por grupo
 *  POST   /gastos               { data, descricao, categoria?, valor_centavos }
 *  PATCH  /gastos/:id           corpo parcial (PUT também aceito)
 *  DELETE /gastos/:id
 *  POST   /repasses-99          { data, valor_centavos }: depósito da 99 (a lista sai em /api/relatorios/resumo)
 *  DELETE /repasses-99/:id
 */
const express = require('express');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo, idDoParametro } = require('../../middlewares/tenant');
const { responderErro, regraDeNegocio } = require('../../utils/http');
const { diaValido, mesValido, limitesDoMes, gastosVazios } = require('../relatorios/calculo');
const { gastosDoPeriodo } = require('../relatorios/servico');

const COLUNAS = "id, data::text AS data, descricao, categoria, valor_centavos, criado_por, origem_tipo, origem_id, created_at, updated_at";
const MAX_VALOR = 100000000000; // R$ 1 bilhão em centavos: limite de sanidade
const MSG_DESPENSA = 'Este lançamento veio da Despensa. Para corrigir, ajuste pela Despensa.';

function validar(corpo, parcial) {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) throw regraDeNegocio('Corpo inválido.');
  const d = {};
  if (!parcial || 'data' in corpo) {
    if (!diaValido(corpo.data)) throw regraDeNegocio('Data inválida: use AAAA-MM-DD.');
    d.data = corpo.data;
  }
  if (!parcial || 'descricao' in corpo) {
    const t = typeof corpo.descricao === 'string' ? corpo.descricao.trim() : '';
    if (t.length < 1 || t.length > 120) throw regraDeNegocio('Descrição inválida: de 1 a 120 caracteres.');
    d.descricao = t;
  }
  if ('categoria' in corpo) {
    const t = typeof corpo.categoria === 'string' ? corpo.categoria.trim() : '';
    if (t.length < 1 || t.length > 40) throw regraDeNegocio('Categoria inválida: de 1 a 40 caracteres.');
    d.categoria = t;
  }
  if (!parcial || 'valor_centavos' in corpo) {
    const v = corpo.valor_centavos;
    if (!Number.isSafeInteger(v) || v <= 0 || v > MAX_VALOR) throw regraDeNegocio('Valor inválido: informe centavos inteiros maiores que zero.');
    d.valor_centavos = v;
  }
  if (parcial && Object.keys(d).length === 0) throw regraDeNegocio('Nada para alterar.');
  return d;
}

function criarRotasFinanceiro({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') {
    throw new TypeError('criarRotasFinanceiro({ pool }): informe o pool do Postgres');
  }
  const router = express.Router();
  router.use(criarExigeLogin(pool));
  router.use(exigePapel('owner', 'manager'));

  router.get('/gastos', async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      let mes = req.query.mes;
      if (mes === undefined) {
        const r = await pool.query("SELECT to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') AS mes");
        mes = r.rows[0].mes;
      }
      if (!mesValido(mes)) throw regraDeNegocio('Mês inválido: use AAAA-MM.');
      const { de, ate } = limitesDoMes(mes);
      const { rows } = await pool.query(
        `SELECT ${COLUNAS} FROM gastos_extras WHERE organization_id = $1 AND data BETWEEN $2::date AND $3::date
          ORDER BY data DESC, id DESC`,
        [organizationId, de, ate]
      );
      // O grupo vem do MESMO cálculo do relatório (categoria + tipo do item da Despensa).
      const grupoPorId = new Map((await gastosDoPeriodo(pool, organizationId, de, ate)).map((g) => [g.id, g.grupo]));
      const subtotais = gastosVazios();
      const itens = rows.map((l) => {
        const item = { ...saida(l), grupo: grupoPorId.get(Number(l.id)) || 'contas' };
        subtotais[item.grupo] += item.valor_centavos;
        return item;
      });
      const total = itens.reduce((s, l) => s + l.valor_centavos, 0);
      return res.status(200).json({
        mes,
        total_centavos: total,
        total_compras_insumos_centavos: subtotais.ingredientes,
        subtotais,
        itens,
      });
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  router.post('/gastos', async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      const d = validar(req.body, false);
      const { rows } = await pool.query(
        `INSERT INTO gastos_extras (organization_id, data, descricao, categoria, valor_centavos, criado_por)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUNAS}`,
        [organizationId, d.data, d.descricao, d.categoria || 'outros', d.valor_centavos, req.user.id]
      );
      return res.status(201).json(saida(rows[0]));
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  async function editar(req, res) {
    try {
      const { organizationId } = escopo(req);
      const id = idDoParametro(req.params.id);
      if (id === null) return res.status(404).json({ error: 'Gasto não encontrado.' });
      const d = validar(req.body, true);
      const atual = await pool.query('SELECT origem_tipo FROM gastos_extras WHERE organization_id = $1 AND id = $2', [organizationId, id]);
      if (!atual.rows[0]) return res.status(404).json({ error: 'Gasto não encontrado.' });
      if (atual.rows[0].origem_tipo !== null && atual.rows[0].origem_tipo !== undefined) return res.status(409).json({ error: MSG_DESPENSA });
      const campos = Object.keys(d);
      const sets = campos.map((c, i) => `${c} = $${i + 3}`).join(', ');
      const { rows } = await pool.query(
        `UPDATE gastos_extras SET ${sets}, updated_at = now() WHERE organization_id = $1 AND id = $2 AND origem_tipo IS NULL RETURNING ${COLUNAS}`,
        [organizationId, id, ...campos.map((c) => d[c])]
      );
      if (!rows[0]) return res.status(404).json({ error: 'Gasto não encontrado.' });
      return res.status(200).json(saida(rows[0]));
    } catch (erro) {
      return responderErro(res, erro);
    }
  }
  router.patch('/gastos/:id', editar);
  router.put('/gastos/:id', editar);

  router.delete('/gastos/:id', async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      const id = idDoParametro(req.params.id);
      if (id === null) return res.status(404).json({ error: 'Gasto não encontrado.' });
      const atual = await pool.query('SELECT origem_tipo FROM gastos_extras WHERE organization_id = $1 AND id = $2', [organizationId, id]);
      if (!atual.rows[0]) return res.status(404).json({ error: 'Gasto não encontrado.' });
      if (atual.rows[0].origem_tipo !== null && atual.rows[0].origem_tipo !== undefined) return res.status(409).json({ error: MSG_DESPENSA });
      const r = await pool.query('DELETE FROM gastos_extras WHERE organization_id = $1 AND id = $2 AND origem_tipo IS NULL', [organizationId, id]);
      if (r.rowCount === 0) return res.status(404).json({ error: 'Gasto não encontrado.' });
      return res.status(204).end();
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  router.post('/repasses-99', async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      const d = validar({ data: req.body?.data, valor_centavos: req.body?.valor_centavos, descricao: 'Repasse da 99' }, false);
      const { rows } = await pool.query(
        `INSERT INTO repasses_99 (organization_id, data, valor_centavos, criado_por) VALUES ($1, $2, $3, $4)
         RETURNING id, data::text AS data, valor_centavos`,
        [organizationId, d.data, d.valor_centavos, req.user.id]
      );
      return res.status(201).json({ id: Number(rows[0].id), data: rows[0].data, valor_centavos: Number(rows[0].valor_centavos) });
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  router.delete('/repasses-99/:id', async (req, res) => {
    try {
      const { organizationId } = escopo(req);
      const r = await pool.query('DELETE FROM repasses_99 WHERE organization_id = $1 AND id = $2', [organizationId, idDoParametro(req.params.id)]);
      if (r.rowCount === 0) return res.status(404).json({ error: 'Depósito não encontrado.' });
      return res.status(204).end();
    } catch (erro) {
      return responderErro(res, erro);
    }
  });

  return router;
}

function saida(l) {
  return {
    id: Number(l.id), data: l.data, descricao: l.descricao, categoria: l.categoria,
    valor_centavos: Number(l.valor_centavos), criado_por: l.criado_por === null ? null : Number(l.criado_por),
    origem_tipo: l.origem_tipo ?? null,
    origem_id: l.origem_id === null || l.origem_id === undefined ? null : Number(l.origem_id),
    created_at: l.created_at, updated_at: l.updated_at,
  };
}

module.exports = { criarRotasFinanceiro, validarGasto: validar };
