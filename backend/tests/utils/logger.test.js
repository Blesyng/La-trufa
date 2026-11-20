const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const logger = require('../../utils/logger.js');

const { mascararTexto, mascararValor, REDIGIDO } = logger;

describe('mascararTexto', () => {
  test('mascara cabeçalho Authorization com Bearer', () => {
    const saida = mascararTexto('Authorization: Bearer abc.def.ghi123');
    assert.ok(!saida.includes('abc.def.ghi123'));
    assert.ok(saida.includes(REDIGIDO));
  });

  test('mascara pares chave=valor de senha e token', () => {
    assert.ok(!mascararTexto('login senha=123456 ok').includes('123456'));
    assert.ok(!mascararTexto('token: xyz123').includes('xyz123'));
    assert.ok(!mascararTexto('{"password":"hunter2"}').includes('hunter2'));
    assert.ok(!mascararTexto('refresh_token=RT-999&x=1').includes('RT-999'));
  });

  test('mascara JWT solto no texto', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.assinaturaQualquer';
    assert.ok(!mascararTexto(`payload ${jwt} fim`).includes(jwt));
  });

  test('não altera texto sem segredo', () => {
    assert.equal(mascararTexto('pedido 42 criado para a loja'), 'pedido 42 criado para a loja');
    assert.equal(mascararTexto('Token inválido'), 'Token inválido');
  });
});

describe('mascararValor', () => {
  test('mascara campos sensíveis em objetos aninhados e preserva o resto', () => {
    const entrada = {
      email: 'ana@exemplo.com',
      password: 'segredo-1',
      headers: { Authorization: 'Bearer tok-abc', accept: 'application/json' },
      cookie: 'sessao=xyz',
    };
    const saida = mascararValor(entrada);
    assert.equal(saida.email, 'ana@exemplo.com');
    assert.equal(saida.password, REDIGIDO);
    assert.equal(saida.headers.Authorization, REDIGIDO);
    assert.equal(saida.headers.accept, 'application/json');
    assert.equal(saida.cookie, REDIGIDO);
    assert.equal(entrada.password, 'segredo-1', 'não deve mutar o objeto original');
  });

  test('percorre arrays e não mascara valor vazio de campo sensível', () => {
    const saida = mascararValor([{ token: 'a' }, { token: null }]);
    assert.equal(saida[0].token, REDIGIDO);
    assert.equal(saida[1].token, null);
  });

  test('protege contra referência circular', () => {
    const obj = { nome: 'x' };
    obj.self = obj;
    assert.equal(mascararValor(obj).self, '[CIRCULAR]');
  });

  test('erro vira cópia com mensagem mascarada e continua sendo Error', () => {
    const saida = mascararValor(new Error('falhou com senha=abc123'));
    assert.ok(saida instanceof Error);
    assert.ok(!saida.message.includes('abc123'));
  });

  test('valores primitivos passam sem mudança', () => {
    assert.equal(mascararValor(42), 42);
    assert.equal(mascararValor(true), true);
    assert.equal(mascararValor(null), null);
  });
});

describe('saída real do logger', () => {
  test('em produção (JSON) nenhum segredo chega ao stdout', () => {
    const script = `
      const l = require(${JSON.stringify(path.resolve(__dirname, '../../utils/logger.js'))});
      l.info('requisicao', { password: 'SENHA-VAZADA', headers: { authorization: 'Bearer TOKEN-VAZADO' } });
      l.info('texto livre token=TOKEN-TEXTO');
    `;
    const saida = execFileSync(process.execPath, ['-e', script], {
      env: { ...process.env, NODE_ENV: 'production', LOG_LEVEL: 'info' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    assert.ok(!saida.includes('SENHA-VAZADA'));
    assert.ok(!saida.includes('TOKEN-VAZADO'));
    assert.ok(!saida.includes('TOKEN-TEXTO'));
    assert.ok(saida.includes('requisicao'), 'a linha de log deve continuar aparecendo');
  });
});
