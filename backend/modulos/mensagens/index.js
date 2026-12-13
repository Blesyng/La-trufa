'use strict';
/**
 * Modelos de mensagem de WhatsApp (/api/mensagens). Toda a equipe lista, cria, edita e exclui.
 * `{nome}` no texto é trocado pelo primeiro nome do cliente na hora do envio (no frontend).
 */
const express = require('express');
const { criarExigeLogin, exigePapel } = require('../../middlewares/auth');
const { escopo, idDoParametro } = require('../../middlewares/tenant');

const COLUNAS = 'id, titulo, texto';
const MAX_MODELOS = 50;

// Criados na primeira vez que a loja abre a caixa (lista vazia).
const PADRAO = Object.freeze([
  ['Esqueceu o dindin', 'Oi, {nome}! Tudo bem? 🍧 Vi que você esqueceu de adicionar o dindin no seu pedido. Quer que eu inclua?'],
  ['Nova promoção', 'Oi, {nome}! 🎉 Tem promoção nova na La Truffa Doces. Quer saber os detalhes?'],
]);

function validar(corpo) {
  const titulo = typeof corpo?.titulo === 'string' ? corpo.titulo.trim() : '';
  const texto = typeof corpo?.texto === 'string' ? corpo.texto.trim() : '';
  if (!titulo || titulo.length > 60) return { erro: 'Informe um título de até 60 letras.' };
  if (!texto || texto.length > 1000) return { erro: 'Escreva uma mensagem de até 1000 letras.' };
  return { titulo, texto };
}

async function listar(pool, org) {
  const sql = `SELECT ${COLUNAS} FROM modelos_mensagem WHERE organization_id = $1 ORDER BY id`;
  let { rows } = await pool.query(sql, [org]);
  if (rows.length === 0) {
    // A trava na linha da loja impede que duas aberturas simultâneas dupliquem os modelos.
    const conexao = await pool.connect();
    try {
      await conexao.query('BEGIN');
      await conexao.query('SELECT id FROM organizations WHERE id = $1 FOR UPDATE', [org]);
      ({ rows } = await conexao.query(sql, [org]));
      if (rows.length === 0) {
        for (const [titulo, texto] of PADRAO) {
          await conexao.query('INSERT INTO modelos_mensagem (organization_id, titulo, texto) VALUES ($1, $2, $3)', [org, titulo, texto]);
        }
        ({ rows } = await conexao.query(sql, [org]));
      }
      await conexao.query('COMMIT');
    } catch (erro) {
      await conexao.query('ROLLBACK');
      throw erro;
    } finally {
      conexao.release();
    }
  }
  return rows.map(saida);
}

const saida = (l) => ({ id: Number(l.id), titulo: l.titulo, texto: l.texto });
const naoEncontrado = (res) => res.status(404).json({ error: 'Modelo não encontrado.' });

function criarRotas({ pool }) {
  const router = express.Router();
  router.use(criarExigeLogin(pool), exigePapel('owner', 'manager', 'staff'));

  router.get('/', async (req, res) => {
    res.status(200).json({ items: await listar(pool, escopo(req).organizationId) });
  });

  router.post('/', async (req, res) => {
    const { organizationId } = escopo(req);
    const d = validar(req.body);
    if (d.erro) return res.status(400).json({ error: d.erro });
    const { rows } = await pool.query(
      `INSERT INTO modelos_mensagem (organization_id, titulo, texto)
       SELECT $1, $2, $3 WHERE (SELECT count(*) FROM modelos_mensagem WHERE organization_id = $1) < $4
       RETURNING ${COLUNAS}`,
      [organizationId, d.titulo, d.texto, MAX_MODELOS]
    );
    if (!rows[0]) return res.status(400).json({ error: `Limite de ${MAX_MODELOS} modelos: exclua um para criar outro.` });
    return res.status(201).json(saida(rows[0]));
  });

  router.patch('/:id', async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    const d = validar(req.body);
    if (id === null) return naoEncontrado(res);
    if (d.erro) return res.status(400).json({ error: d.erro });
    const { rows } = await pool.query(
      `UPDATE modelos_mensagem SET titulo = $3, texto = $4, updated_at = now()
        WHERE organization_id = $1 AND id = $2 RETURNING ${COLUNAS}`,
      [organizationId, id, d.titulo, d.texto]
    );
    return rows[0] ? res.status(200).json(saida(rows[0])) : naoEncontrado(res);
  });

  router.delete('/:id', async (req, res) => {
    const { organizationId } = escopo(req);
    const id = idDoParametro(req.params.id);
    if (id === null) return naoEncontrado(res);
    const r = await pool.query('DELETE FROM modelos_mensagem WHERE organization_id = $1 AND id = $2', [organizationId, id]);
    return r.rowCount ? res.status(204).end() : naoEncontrado(res);
  });

  return router;
}

module.exports = { caminho: '/api/mensagens', criarRotas };
