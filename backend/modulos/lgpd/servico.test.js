'use strict';
/**
 * Testes do serviço LGPD e das regras do banco (migração 0003 e trigger de user_consents).
 * Chama o serviço direto, sem HTTP, e confere o estado do banco.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const {
  ErroLgpd,
  obterDocumentoVigente,
  registrarConsentimento,
  excluirConta,
  exportarDados,
} = require('./servico');
const {
  SENHA_PADRAO,
  criarBanco,
  criarOrganizacao,
  criarUsuario,
} = require('../../tests/tenant/ambiente');

let banco;
let pool;
let orgId;

async function contar(sql, params = []) {
  const { rows } = await pool.query(sql, params);
  return Number(rows[0].n);
}

describe('serviço LGPD e regras do banco', () => {
  before(async () => {
    banco = await criarBanco('lgpd_servico');
    pool = banco.pool;
    orgId = await criarOrganizacao(pool, { nome: 'Loja Serviço', slug: 'loja-servico' });
    await pool.query(
      `INSERT INTO legal_documents (tipo, versao, conteudo, vigente_desde) VALUES
        ('termos_uso', 'v1', 'Texto 1', '2026-01-01T00:00:00Z'),
        ('termos_uso', 'v2', 'Texto 2', '2026-06-01T00:00:00Z')`
    );
  });

  after(async () => {
    if (banco) await banco.derrubar();
  });

  describe('documento vigente', () => {
    it('antes da primeira versão não há documento vigente', async () => {
      const doc = await obterDocumentoVigente(pool, 'termos_uso', new Date('2025-12-31T23:59:59Z'));
      assert.equal(doc, null);
    });

    it('entre duas versões, vale a mais antiga já em vigor; depois da segunda, a nova', async () => {
      const entre = await obterDocumentoVigente(pool, 'termos_uso', new Date('2026-03-15T00:00:00Z'));
      const depois = await obterDocumentoVigente(pool, 'termos_uso', new Date('2026-07-01T00:00:00Z'));
      assert.equal(entre.versao, 'v1');
      assert.equal(depois.versao, 'v2');
      assert.equal(depois.conteudo, 'Texto 2');
    });

    it('no instante exato da entrada em vigor, a nova versão já vale', async () => {
      const doc = await obterDocumentoVigente(pool, 'termos_uso', new Date('2026-06-01T00:00:00Z'));
      assert.equal(doc.versao, 'v2');
    });
  });

  describe('aceite versionado', () => {
    it('versão inexistente não grava nada e devolve null', async () => {
      const id = await criarUsuario(pool, { org: orgId, email: 'aceite-nulo@loja.test', papel: 'staff', nome: 'Aceite Nulo' });
      const antes = await contar('SELECT count(*)::int AS n FROM user_consents WHERE user_id = $1', [id]);
      const r = await registrarConsentimento(pool, { userId: id, documento: 'termos_uso', versao: 'v404', ip: '10.1.1.1' });
      const depois = await contar('SELECT count(*)::int AS n FROM user_consents WHERE user_id = $1', [id]);
      assert.equal(r, null);
      assert.equal(depois, antes);
    });

    it('versão futura (ainda não em vigor) é recusada', async () => {
      await pool.query(
        "INSERT INTO legal_documents (tipo, versao, conteudo, vigente_desde) VALUES ('politica_futura', 'v1', 'x', '2099-01-01T00:00:00Z')"
      );
      const id = await criarUsuario(pool, { org: orgId, email: 'aceite-futuro@loja.test', papel: 'staff', nome: 'Aceite Futuro' });
      const r = await registrarConsentimento(pool, { userId: id, documento: 'politica_futura', versao: 'v1', ip: null });
      assert.equal(r, null);
    });

    it('aceite válido grava documento e versão vindos do banco', async () => {
      const id = await criarUsuario(pool, { org: orgId, email: 'aceite-ok@loja.test', papel: 'staff', nome: 'Aceite Ok' });
      const r = await registrarConsentimento(pool, { userId: id, documento: 'termos_uso', versao: 'v1', ip: '10.2.2.2' });
      assert.equal(r.documento, 'termos_uso');
      assert.equal(r.versao, 'v1');
      assert.ok(r.aceito_em instanceof Date);
    });

    it('user_consents não pode ser editado (UPDATE bloqueado por trigger)', async () => {
      const id = await criarUsuario(pool, { org: orgId, email: 'trigger-update@loja.test', papel: 'staff', nome: 'Trigger U' });
      const aceite = await registrarConsentimento(pool, { userId: id, documento: 'termos_uso', versao: 'v1', ip: null });
      await assert.rejects(
        pool.query("UPDATE user_consents SET versao = 'v9' WHERE id = $1", [aceite.id]),
        /append-only/
      );
      const { rows } = await pool.query('SELECT versao FROM user_consents WHERE id = $1', [aceite.id]);
      assert.equal(rows[0].versao, 'v1');
    });

    it('user_consents não pode ser apagado (DELETE bloqueado por trigger)', async () => {
      const id = await criarUsuario(pool, { org: orgId, email: 'trigger-delete@loja.test', papel: 'staff', nome: 'Trigger D' });
      const aceite = await registrarConsentimento(pool, { userId: id, documento: 'termos_uso', versao: 'v1', ip: null });
      await assert.rejects(
        pool.query('DELETE FROM user_consents WHERE id = $1', [aceite.id]),
        /append-only/
      );
      assert.equal(await contar('SELECT count(*)::int AS n FROM user_consents WHERE id = $1', [aceite.id]), 1);
    });
  });

  describe('restrições da migração 0003', () => {
    it('tipo de pedido fora de acesso/correcao/exclusao/portabilidade é recusado', async () => {
      const id = await criarUsuario(pool, { org: orgId, email: 'tipo-invalido@loja.test', papel: 'staff', nome: 'Tipo Inválido' });
      await assert.rejects(
        pool.query(
          "INSERT INTO data_subject_requests (organization_id, user_id, tipo) VALUES ($1, $2, 'apagar_tudo')",
          [orgId, id]
        ),
        /check|violat/i
      );
    });

    it('pedido marcado como atendido exige atendido_em', async () => {
      const id = await criarUsuario(pool, { org: orgId, email: 'sem-data@loja.test', papel: 'staff', nome: 'Sem Data' });
      await assert.rejects(
        pool.query(
          "INSERT INTO data_subject_requests (organization_id, user_id, tipo, status) VALUES ($1, $2, 'acesso', 'atendido')",
          [orgId, id]
        ),
        /check|violat/i
      );
    });

    it('users ganhou anonimizado_em e o índice parcial correspondente', async () => {
      const { rows } = await pool.query(
        "SELECT indexname FROM pg_indexes WHERE tablename = 'users' AND indexname = 'users_anonimizado_em_idx'"
      );
      assert.equal(rows.length, 1);
      const coluna = await contar(
        "SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'anonimizado_em'"
      );
      assert.equal(coluna, 1);
    });
  });

  describe('exclusão no serviço', () => {
    it('senha errada lança 401 e não altera a conta', async () => {
      const id = await criarUsuario(pool, { org: orgId, email: 'svc-senha@loja.test', papel: 'staff', nome: 'Svc Senha' });
      await assert.rejects(
        excluirConta(pool, { userId: id, senha: 'errada-123456' }),
        (erro) => erro instanceof ErroLgpd && erro.status === 401
      );
      const { rows } = await pool.query('SELECT ativo, anonimizado_em FROM users WHERE id = $1', [id]);
      assert.equal(rows[0].ativo, true);
      assert.equal(rows[0].anonimizado_em, null);
    });

    it('único dono ativo lança 409 e a conta continua intacta', async () => {
      const orgUnica = await criarOrganizacao(pool, { nome: 'Loja Única', slug: 'loja-unica' });
      const dono = await criarUsuario(pool, { org: orgUnica, email: 'unico@loja.test', papel: 'owner', nome: 'Único' });
      await assert.rejects(
        excluirConta(pool, { userId: dono, senha: SENHA_PADRAO }),
        (erro) => erro instanceof ErroLgpd && erro.status === 409
      );
      const { rows } = await pool.query('SELECT nome, ativo FROM users WHERE id = $1', [dono]);
      assert.equal(rows[0].nome, 'Único');
      assert.equal(rows[0].ativo, true);
    });

    it('dono com outro dono ativo consegue excluir; o outro dono continua ativo', async () => {
      const orgDupla = await criarOrganizacao(pool, { nome: 'Loja Dupla', slug: 'loja-dupla' });
      const a = await criarUsuario(pool, { org: orgDupla, email: 'a@dupla.test', papel: 'owner', nome: 'A' });
      const b = await criarUsuario(pool, { org: orgDupla, email: 'b@dupla.test', papel: 'owner', nome: 'B' });
      const r = await excluirConta(pool, { userId: a, senha: SENHA_PADRAO });
      assert.deepEqual(r, { ok: true });
      const { rows } = await pool.query('SELECT id, ativo FROM users WHERE organization_id = $1 ORDER BY id', [orgDupla]);
      assert.deepEqual(rows.map((u) => [Number(u.id), u.ativo]), [[a, false], [b, true]]);
    });

    it('senha_hash fica invalidado: a senha antiga não confere mais', async () => {
      const id = await criarUsuario(pool, { org: orgId, email: 'hash-invalido@loja.test', papel: 'staff', nome: 'Hash' });
      await excluirConta(pool, { userId: id, senha: SENHA_PADRAO });
      const { rows } = await pool.query('SELECT senha_hash FROM users WHERE id = $1', [id]);
      assert.equal(await bcrypt.compare(SENHA_PADRAO, rows[0].senha_hash), false);
      assert.notEqual(rows[0].senha_hash, '');
    });

    it('excluir duas vezes não anonimiza de novo (a segunda recusa com 401)', async () => {
      const id = await criarUsuario(pool, { org: orgId, email: 'dupla-exclusao@loja.test', papel: 'staff', nome: 'Dupla' });
      await excluirConta(pool, { userId: id, senha: SENHA_PADRAO });
      const { rows: antes } = await pool.query('SELECT email, anonimizado_em FROM users WHERE id = $1', [id]);
      await assert.rejects(
        excluirConta(pool, { userId: id, senha: SENHA_PADRAO }),
        (erro) => erro instanceof ErroLgpd && erro.status === 401
      );
      const { rows: depois } = await pool.query('SELECT email, anonimizado_em FROM users WHERE id = $1', [id]);
      assert.equal(depois[0].email, antes[0].email);
      assert.equal(depois[0].anonimizado_em.getTime(), antes[0].anonimizado_em.getTime());
    });

    it('e-mails anonimizados de duas contas são diferentes e ambos não identificáveis', async () => {
      const x = await criarUsuario(pool, { org: orgId, email: 'x-anon@loja.test', papel: 'staff', nome: 'X' });
      const y = await criarUsuario(pool, { org: orgId, email: 'y-anon@loja.test', papel: 'staff', nome: 'Y' });
      await excluirConta(pool, { userId: x, senha: SENHA_PADRAO });
      await excluirConta(pool, { userId: y, senha: SENHA_PADRAO });
      const { rows } = await pool.query('SELECT email FROM users WHERE id = ANY($1::bigint[]) ORDER BY id', [[x, y]]);
      assert.notEqual(rows[0].email, rows[1].email);
      assert.ok(rows.every((r) => r.email.endsWith('@anonimizado.invalid')));
    });

    it('tokens informados entram na blacklist com a data de expiração do próprio token', async () => {
      const id = await criarUsuario(pool, { org: orgId, email: 'tokens@loja.test', papel: 'staff', nome: 'Tokens' });
      const exp = Math.floor(Date.now() / 1000) + 900;
      await excluirConta(pool, { userId: id, senha: SENHA_PADRAO, tokens: [{ jti: 'jti-teste-lgpd-1', exp }] });
      const { rows } = await pool.query("SELECT expira_em FROM token_blacklist WHERE jti = 'jti-teste-lgpd-1'");
      assert.equal(rows.length, 1);
      assert.equal(rows[0].expira_em.getTime(), exp * 1000);
    });
  });

  describe('exportação no serviço', () => {
    it('exportarDados nunca devolve senha_hash e marca a conta anonimizada', async () => {
      const id = await criarUsuario(pool, { org: orgId, email: 'exp@loja.test', papel: 'staff', nome: 'Exp' });
      const antes = await exportarDados(pool, id);
      assert.equal(antes.perfil.conta_anonimizada, false);
      assert.ok(!JSON.stringify(antes).includes('$2b$'));
      assert.equal(antes.perfil.senha_hash, undefined);

      await excluirConta(pool, { userId: id, senha: SENHA_PADRAO });
      const depois = await exportarDados(pool, id);
      assert.equal(depois.perfil.conta_anonimizada, true);
      assert.equal(depois.perfil.nome, 'Usuário anonimizado');
      assert.ok(!JSON.stringify(depois).includes('exp@loja.test'));
    });

    it('exportarDados de usuário inexistente lança 404', async () => {
      await assert.rejects(
        exportarDados(pool, 9999999),
        (erro) => erro instanceof ErroLgpd && erro.status === 404
      );
    });
  });
});
