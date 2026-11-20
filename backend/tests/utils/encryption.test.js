const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { encrypt, decrypt } = require('../../utils/encryption.js');

const CHAVE_HEX = 'a'.repeat(64);
const CHAVE_OUTRA = 'b'.repeat(64);

let chaveOriginal;
beforeEach(() => { chaveOriginal = process.env.ENCRYPTION_KEY; });
afterEach(() => {
  if (chaveOriginal === undefined) delete process.env.ENCRYPTION_KEY;
  else process.env.ENCRYPTION_KEY = chaveOriginal;
});

describe('encrypt e decrypt', () => {
  test('ida e volta com chave hexadecimal de 64 caracteres', () => {
    process.env.ENCRYPTION_KEY = CHAVE_HEX;
    const cifrado = encrypt('token-do-gateway-123');
    assert.notEqual(cifrado, 'token-do-gateway-123');
    assert.equal(decrypt(cifrado), 'token-do-gateway-123');
  });

  test('ida e volta com chave base64 de 32 bytes', () => {
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
    assert.equal(decrypt(encrypt('segredo')), 'segredo');
  });

  test('ida e volta com frase crua (derivada com scrypt)', () => {
    process.env.ENCRYPTION_KEY = 'frase-de-desenvolvimento-qualquer';
    assert.equal(decrypt(encrypt('acentuação é ok ✓')), 'acentuação é ok ✓');
  });

  test('texto vazio não é cifrado nem decifrado', () => {
    process.env.ENCRYPTION_KEY = CHAVE_HEX;
    assert.equal(encrypt(''), '');
    assert.equal(encrypt(null), '');
    assert.equal(decrypt(''), '');
  });

  test('o mesmo texto gera cifrados diferentes (IV aleatório)', () => {
    process.env.ENCRYPTION_KEY = CHAVE_HEX;
    assert.notEqual(encrypt('igual'), encrypt('igual'));
  });
});

describe('ENCRYPTION_KEY obrigatória, sem chave padrão', () => {
  test('lança erro claro quando a variável não existe', () => {
    delete process.env.ENCRYPTION_KEY;
    assert.throws(() => encrypt('x'), /ENCRYPTION_KEY não definida/);
  });

  test('lança erro quando a variável é vazia ou só espaços', () => {
    process.env.ENCRYPTION_KEY = '';
    assert.throws(() => encrypt('x'), /ENCRYPTION_KEY não definida/);
    process.env.ENCRYPTION_KEY = '   ';
    assert.throws(() => encrypt('x'), /ENCRYPTION_KEY não definida/);
  });

  test('decrypt também exige a chave', () => {
    process.env.ENCRYPTION_KEY = CHAVE_HEX;
    const cifrado = encrypt('valor');
    delete process.env.ENCRYPTION_KEY;
    assert.throws(() => decrypt(cifrado), /ENCRYPTION_KEY não definida/);
  });
});

describe('integridade', () => {
  test('chave diferente não decifra', () => {
    process.env.ENCRYPTION_KEY = CHAVE_HEX;
    const cifrado = encrypt('valor');
    process.env.ENCRYPTION_KEY = CHAVE_OUTRA;
    assert.throws(() => decrypt(cifrado));
  });

  test('texto adulterado falha na verificação do authTag', () => {
    process.env.ENCRYPTION_KEY = CHAVE_HEX;
    const [iv, tag, cifra] = Buffer.from(encrypt('valor'), 'base64').toString('utf8').split(':');
    const adulterado = Buffer.from(`${iv}:${tag}:${cifra.replace(/^./, c => (c === '0' ? '1' : '0'))}`).toString('base64');
    assert.throws(() => decrypt(adulterado));
  });

  test('formato sem três partes é recusado', () => {
    process.env.ENCRYPTION_KEY = CHAVE_HEX;
    assert.throws(() => decrypt(Buffer.from('so-uma-parte').toString('base64')), /Formato de ciphertext inválido/);
  });
});
