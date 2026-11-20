'use strict';
/**
 * Regras do cadastro, da confirmação e da redefinição de senha, direto no serviço (sem HTTP).
 * Banco próprio, criado dentro do Postgres descartável de TEST_DATABASE_URL.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const {
  criarBanco,
  criarOrganizacao,
  criarUsuario,
} = require('../../tests/tenant/ambiente');
const servico = require('./servico');

const SENHA = 'Senha-forte-2026';
const NOVA_SENHA = 'Nova-senha-2026';
let banco;
let pool;

function dadosCadastro(extra = {}) {
  return { nomeLoja: 'Doces da Ana', nome: 'Ana Souza', email: 'ana@doces.test', senha: SENHA, ...extra };
}

async function contar(tabela, condicao = 'TRUE', valores = []) {
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM ${tabela} WHERE ${condicao}`, valores);
  return rows[0].n;
}

async function linhaUsuario(email) {
  const { rows } = await pool.query('SELECT * FROM users WHERE lower(email) = $1', [email]);
  return rows[0];
}

/** Força a expiração de um token/código (teste de validade). */
async function expirar(tabela, userId) {
  await pool.query(`UPDATE ${tabela} SET expira_em = now() - interval '1 minute' WHERE user_id = $1`, [userId]);
}

describe('validação e regras puras do cadastro', () => {
  it('aceita dados válidos e normaliza e-mail e espaços', () => {
    const dados = servico.validarCadastro({ nomeLoja: '  Doces   da Ana ', nome: 'Ana', email: '  ANA@Doces.TEST ', senha: SENHA });
    assert.deepEqual(dados, { nomeLoja: 'Doces da Ana', nome: 'Ana', email: 'ana@doces.test', senha: SENHA });
  });

  it('senha: mínimo 10 e máximo 200 caracteres', () => {
    assert.equal(servico.senhaValida('x'.repeat(9)), false);
    assert.equal(servico.senhaValida('x'.repeat(10)), true);
    assert.equal(servico.senhaValida('x'.repeat(200)), true);
    assert.equal(servico.senhaValida('x'.repeat(201)), false);
    assert.equal(servico.senhaValida(1234567890), false);
  });

  it('recusa nome longo, e-mail sem domínio, e-mail longo demais e corpo que não é objeto', () => {
    assert.equal(servico.validarCadastro(dadosCadastro({ nome: 'x'.repeat(121) })), null);
    assert.equal(servico.validarCadastro(dadosCadastro({ nomeLoja: '   ' })), null);
    assert.equal(servico.validarCadastro(dadosCadastro({ email: 'ana@semdominio' })), null);
    assert.equal(servico.validarCadastro(dadosCadastro({ email: `${'a'.repeat(250)}@x.test` })), null);
    assert.equal(servico.validarCadastro(['ana@doces.test']), null);
    assert.equal(servico.validarCadastro(null), null);
  });

  it('gera slug sem acento, minúsculo, só a-z0-9 e hífen; nome sem letras vira "loja"', () => {
    assert.equal(servico.gerarSlugBase('Doces da Ação & Pão!'), 'doces-da-acao-pao');
    assert.equal(servico.gerarSlugBase('  ÉCLAIRS   Ç  '), 'eclairs-c');
    assert.equal(servico.gerarSlugBase('!!!'), 'loja');
  });

  it('comparação em tempo constante: igual, diferente e tamanho diferente', () => {
    assert.equal(servico.iguaisEmTempoConstante('abc123', 'abc123'), true);
    assert.equal(servico.iguaisEmTempoConstante('abc123', 'abc124'), false);
    assert.equal(servico.iguaisEmTempoConstante('abc', 'abc123'), false);
  });
});

describe('cadastro e confirmação (serviço com banco)', () => {
  before(async () => {
    banco = await criarBanco('cadastro_servico');
    pool = banco.pool;
  });

  after(async () => {
    if (banco) await banco.derrubar();
  });

  it('cria organização, dono e assinatura trial na mesma transação, com e-mail não confirmado', async () => {
    const r = await servico.cadastrar({ pool, dados: servico.validarCadastro(dadosCadastro({ email: 'ana@doces.test' })) });
    assert.ok(r.criado, 'cadastro deveria criar a conta');

    const usuario = await linhaUsuario('ana@doces.test');
    assert.equal(usuario.papel, 'owner');
    assert.equal(usuario.email_confirmado_em, null, 'e-mail não pode nascer confirmado');
    assert.equal(Number(usuario.organization_id), r.criado.organizationId);

    const { rows: assinaturas } = await pool.query(
      `SELECT s.status, p.codigo FROM subscriptions s JOIN plans p ON p.id = s.plan_id WHERE s.organization_id = $1`,
      [r.criado.organizationId]
    );
    assert.deepEqual(assinaturas, [{ status: 'trial', codigo: 'loja' }]);
    assert.equal(await contar('email_verification_tokens', 'user_id = $1', [usuario.id]), 1);
  });

  it('senha guardada com bcrypt custo 12, nunca em claro', async () => {
    const usuario = await linhaUsuario('ana@doces.test');
    assert.match(usuario.senha_hash, /^\$2b\$12\$/);
    assert.equal(await bcrypt.compare(SENHA, usuario.senha_hash), true);
    assert.ok(!usuario.senha_hash.includes(SENHA));
  });

  it('o token de confirmação fica só como hash sha256', async () => {
    const dados = servico.validarCadastro(dadosCadastro({ email: 'hash.token@doces.test', nomeLoja: 'Hash Token' }));
    const r = await servico.cadastrar({ pool, dados });
    const { rows } = await pool.query('SELECT token_hash, expira_em - now() AS restante FROM email_verification_tokens WHERE user_id = $1', [r.criado.userId]);
    assert.equal(rows[0].token_hash, crypto.createHash('sha256').update(r.criado.token).digest('hex'));
    const { rows: tudo } = await pool.query('SELECT * FROM email_verification_tokens');
    assert.ok(!JSON.stringify(tudo).includes(r.criado.token), 'token em claro no banco');
    // Validade de 24 h (com folga de um minuto para o relógio do teste).
    const restanteH = rows[0].restante.hours ?? 0;
    assert.ok(restanteH >= 23, 'validade do token deveria ser de 24 h');
  });

  it('falha ao atribuir o plano desfaz tudo: sem organização, dono, token nem log', async () => {
    const antes = { orgs: await contar('organizations'), users: await contar('users'), tokens: await contar('email_verification_tokens'), logs: await contar('activity_logs') };
    const falhaNoPlano = async () => {
      throw new Error('falha injetada no plano');
    };
    await assert.rejects(
      servico.cadastrar({
        pool,
        dados: servico.validarCadastro(dadosCadastro({ email: 'rollback@doces.test', nomeLoja: 'Loja Rollback' })),
        atribuirPlano: falhaNoPlano,
      }),
      /falha injetada no plano/
    );
    assert.equal(await contar('organizations'), antes.orgs, 'organização ficou para trás');
    assert.equal(await contar('users'), antes.users, 'usuário ficou para trás');
    assert.equal(await contar('email_verification_tokens'), antes.tokens, 'token ficou para trás');
    assert.equal(await contar('activity_logs'), antes.logs, 'log ficou para trás');
    assert.equal(await linhaUsuario('rollback@doces.test'), undefined);
  });

  it('e-mail já existente em outra caixa não cria nada e devolve o dono da conta', async () => {
    const antes = { orgs: await contar('organizations'), users: await contar('users'), tokens: await contar('email_verification_tokens') };
    const r = await servico.cadastrar({
      pool,
      dados: servico.validarCadastro(dadosCadastro({ email: 'ANA@DOCES.TEST', nomeLoja: 'Outra Loja' })),
    });
    assert.ok(r.duplicado, 'deveria cair no caminho de duplicado');
    assert.equal(r.duplicado.email, 'ana@doces.test');
    assert.equal(await contar('organizations'), antes.orgs);
    assert.equal(await contar('users'), antes.users);
    assert.equal(await contar('email_verification_tokens'), antes.tokens);
  });

  it('slug repetido recebe sufixo numérico', async () => {
    const primeiro = await servico.cadastrar({
      pool,
      dados: servico.validarCadastro(dadosCadastro({ email: 'slug1@doces.test', nomeLoja: 'Doce Lar' })),
    });
    const segundo = await servico.cadastrar({
      pool,
      dados: servico.validarCadastro(dadosCadastro({ email: 'slug2@doces.test', nomeLoja: 'Doce Lar' })),
    });
    const { rows } = await pool.query('SELECT id, slug FROM organizations WHERE id = ANY($1::bigint[]) ORDER BY id', [[primeiro.criado.organizationId, segundo.criado.organizationId]]);
    assert.deepEqual(rows.map((r) => r.slug), ['doce-lar', 'doce-lar-2']);
  });

  it('confirma o e-mail e marca o token como usado na mesma transação', async () => {
    const r = await servico.cadastrar({
      pool,
      dados: servico.validarCadastro(dadosCadastro({ email: 'confirma@doces.test', nomeLoja: 'Confirma Loja' })),
    });
    assert.equal(await servico.confirmarEmail({ pool, token: r.criado.token }), true);
    const usuario = await linhaUsuario('confirma@doces.test');
    assert.notEqual(usuario.email_confirmado_em, null);
    const { rows } = await pool.query('SELECT usado_em FROM email_verification_tokens WHERE user_id = $1', [usuario.id]);
    assert.notEqual(rows[0].usado_em, null);
  });

  it('token usado uma vez não confirma de novo', async () => {
    const r = await servico.cadastrar({
      pool,
      dados: servico.validarCadastro(dadosCadastro({ email: 'reuso@doces.test', nomeLoja: 'Reuso Loja' })),
    });
    assert.equal(await servico.confirmarEmail({ pool, token: r.criado.token }), true);
    assert.equal(await servico.confirmarEmail({ pool, token: r.criado.token }), false);
  });

  it('token expirado é recusado e continua sem uso', async () => {
    const r = await servico.cadastrar({
      pool,
      dados: servico.validarCadastro(dadosCadastro({ email: 'expira@doces.test', nomeLoja: 'Expira Loja' })),
    });
    await expirar('email_verification_tokens', r.criado.userId);
    assert.equal(await servico.confirmarEmail({ pool, token: r.criado.token }), false);
    const usuario = await linhaUsuario('expira@doces.test');
    assert.equal(usuario.email_confirmado_em, null);
  });

  it('token inexistente ou malformado é recusado sem consultar o banco', async () => {
    assert.equal(await servico.confirmarEmail({ pool, token: 'abcdefghijklmnopqrstuvwxyz' }), false);
    assert.equal(await servico.confirmarEmail({ pool, token: 'curto' }), false);
    assert.equal(await servico.confirmarEmail({ pool, token: undefined }), false);
    assert.equal(await servico.confirmarEmail({ pool, token: "' OR 1=1 --" }), false);
  });

  it('reenviar invalida o token anterior e cria um novo', async () => {
    const r = await servico.cadastrar({
      pool,
      dados: servico.validarCadastro(dadosCadastro({ email: 'reenvio@doces.test', nomeLoja: 'Reenvio Loja' })),
    });
    const envio = await servico.reenviarConfirmacao({ pool, para: 'reenvio@doces.test' });
    assert.equal(envio.template, 'confirmacao_email');
    assert.notEqual(envio.dados.token, r.criado.token);
    assert.equal(await servico.confirmarEmail({ pool, token: r.criado.token }), false, 'token antigo ainda vale');
    assert.equal(await servico.confirmarEmail({ pool, token: envio.dados.token }), true);
  });

  it('reenviar não faz nada para conta inexistente ou já confirmada', async () => {
    assert.equal(await servico.reenviarConfirmacao({ pool, para: 'ninguem@doces.test' }), null);
    assert.equal(await servico.reenviarConfirmacao({ pool, para: 'confirma@doces.test' }), null);
  });
});

describe('recuperação de senha (serviço com banco)', () => {
  let dona;

  before(async () => {
    banco = await criarBanco('cadastro_senha_servico');
    pool = banco.pool;
    const orgId = await criarOrganizacao(pool, { nome: 'Doces Senha', slug: 'doces-senha-servico' });
    dona = { org: orgId, id: await criarUsuario(pool, { org: orgId, email: 'senha@doces.test', papel: 'owner', nome: 'Dona Senha' }) };
  });

  async function codigoNovo() {
    const envio = await servico.pedirCodigoRedefinicao({ pool, para: 'senha@doces.test' });
    assert.equal(envio.template, 'redefinicao_senha');
    return envio.dados.codigo;
  }

  async function redefinir(codigo, novaSenha = NOVA_SENHA) {
    return servico.redefinirSenha({
      pool,
      para: 'senha@doces.test',
      codigo,
      senhaHash: await bcrypt.hash(novaSenha, 12),
    });
  }

  it('código de 6 dígitos guardado como HMAC; o código em claro não está no banco', async () => {
    const codigo = await codigoNovo();
    assert.match(codigo, /^\d{6}$/);
    const { rows } = await pool.query('SELECT codigo_hash FROM password_reset_codes WHERE user_id = $1 ORDER BY id DESC LIMIT 1', [dona.id]);
    assert.equal(rows[0].codigo_hash, servico.hmacCodigo(dona.id, codigo));
    assert.notEqual(rows[0].codigo_hash, codigo);
    const { rows: tudo } = await pool.query('SELECT * FROM password_reset_codes');
    assert.ok(!JSON.stringify(tudo).includes(`"${codigo}"`), 'código em claro no banco');
  });

  it('o HMAC depende do usuário: o mesmo código não vale para outra conta', () => {
    assert.notEqual(servico.hmacCodigo(1, '123456'), servico.hmacCodigo(2, '123456'));
  });

  it('novo pedido invalida o código anterior', async () => {
    const primeiro = await codigoNovo();
    const segundo = await codigoNovo();
    assert.equal(await redefinir(primeiro), null, 'código anterior ainda vale');
    // O segundo ainda vale: a redefinição abaixo consome o código vigente.
    assert.notEqual(await redefinir(segundo), null);
    // Restaura a senha de teste para os próximos casos.
    await pool.query('UPDATE users SET senha_hash = $2 WHERE id = $1', [dona.id, await bcrypt.hash(SENHA, 12)]);
  });

  it('5 tentativas erradas invalidam o código, mesmo o certo depois', async () => {
    const codigo = await codigoNovo();
    const errado = codigo === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i++) {
      assert.equal(await redefinir(errado), null);
    }
    const { rows } = await pool.query('SELECT tentativas, usado_em FROM password_reset_codes WHERE user_id = $1 ORDER BY id DESC LIMIT 1', [dona.id]);
    assert.equal(rows[0].tentativas, 5);
    assert.notEqual(rows[0].usado_em, null, 'código deveria estar invalidado após 5 tentativas');
    assert.equal(await redefinir(codigo), null, 'o código certo não pode ser usado depois de 5 erros');
  });

  it('tentativa errada conta uma vez; o certo ainda funciona antes do limite', async () => {
    const codigo = await codigoNovo();
    assert.equal(await redefinir(codigo === '999999' ? '999998' : '999999'), null);
    const { rows } = await pool.query('SELECT tentativas FROM password_reset_codes WHERE user_id = $1 ORDER BY id DESC LIMIT 1', [dona.id]);
    assert.equal(rows[0].tentativas, 1);
    assert.notEqual(await redefinir(codigo), null);
  });

  it('código expirado não redefine', async () => {
    const codigo = await codigoNovo();
    await expirar('password_reset_codes', dona.id);
    assert.equal(await redefinir(codigo), null);
  });

  it('código usado uma vez não redefine de novo', async () => {
    const codigo = await codigoNovo();
    assert.notEqual(await redefinir(codigo), null);
    assert.equal(await redefinir(codigo), null);
  });

  it('redefinir troca a senha, marca o código como usado e revoga as sessões', async () => {
    const antes = await linhaUsuario('senha@doces.test');
    const codigo = await codigoNovo();
    const envio = await redefinir(codigo);
    assert.equal(envio.template, 'senha_alterada');
    const depois = await linhaUsuario('senha@doces.test');
    assert.equal(await bcrypt.compare(NOVA_SENHA, depois.senha_hash), true);
    assert.equal(await bcrypt.compare(SENHA, depois.senha_hash), false);
    const { rows } = await pool.query('SELECT usado_em FROM password_reset_codes WHERE user_id = $1 ORDER BY id DESC LIMIT 1', [dona.id]);
    assert.notEqual(rows[0].usado_em, null);
    // Corte de sessões: sempre depois do instante do reset (mesma transação) e alinhado ao segundo.
    assert.ok(depois.sessoes_validas_desde > rows[0].usado_em, 'o corte de sessões deveria ser posterior ao reset');
    assert.equal(depois.sessoes_validas_desde.getTime() % 1000, 0, 'o corte deveria cair em segundo inteiro');
    assert.ok(depois.sessoes_validas_desde >= antes.sessoes_validas_desde);
  });

  it('código para e-mail inexistente ou conta desativada não cria nada', async () => {
    const antes = await contar('password_reset_codes');
    assert.equal(await servico.pedirCodigoRedefinicao({ pool, para: 'fantasma@doces.test' }), null);
    await pool.query('UPDATE users SET ativo = false WHERE id = $1', [dona.id]);
    try {
      assert.equal(await servico.pedirCodigoRedefinicao({ pool, para: 'senha@doces.test' }), null);
    } finally {
      await pool.query('UPDATE users SET ativo = true WHERE id = $1', [dona.id]);
    }
    assert.equal(await contar('password_reset_codes'), antes);
    assert.equal(await redefinir('123456'), null);
  });

  after(async () => {
    if (banco) await banco.derrubar();
  });
});
