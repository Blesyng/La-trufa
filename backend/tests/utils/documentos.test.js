const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const d = require('../../utils/documentos.js');

describe('CPF', () => {
  test('aceita CPF válido com e sem máscara', () => {
    assert.equal(d.cpfValido('529.982.247-25'), true);
    assert.equal(d.cpfValido('52998224725'), true);
  });

  test('recusa dígito verificador errado', () => {
    assert.equal(d.cpfValido('529.982.247-26'), false);
  });

  test('recusa sequências repetidas que passariam no módulo 11', () => {
    assert.equal(d.cpfValido('111.111.111-11'), false);
    assert.equal(d.cpfValido('00000000000'), false);
  });

  test('recusa tamanho errado e entrada não textual', () => {
    assert.equal(d.cpfValido('123'), false);
    assert.equal(d.cpfValido(''), false);
    assert.equal(d.cpfValido(null), false);
    assert.equal(d.cpfValido(undefined), false);
  });

  test('formatarCpf aplica a máscara e devolve o original se inválido', () => {
    assert.equal(d.formatarCpf('52998224725'), '529.982.247-25');
    assert.equal(d.formatarCpf('123'), '123');
  });
});

describe('CNPJ', () => {
  test('aceita CNPJ válido com e sem máscara', () => {
    assert.equal(d.cnpjValido('11.222.333/0001-81'), true);
    assert.equal(d.cnpjValido('11222333000181'), true);
  });

  test('recusa dígito verificador errado e sequência repetida', () => {
    assert.equal(d.cnpjValido('11.222.333/0001-82'), false);
    assert.equal(d.cnpjValido('11.111.111/1111-11'), false);
  });

  test('formatarCnpj aplica a máscara', () => {
    assert.equal(d.formatarCnpj('11222333000181'), '11.222.333/0001-81');
  });
});

describe('cpfCnpjValido', () => {
  test('escolhe a regra pelo número de dígitos', () => {
    assert.equal(d.cpfCnpjValido('529.982.247-25'), true);
    assert.equal(d.cpfCnpjValido('11.222.333/0001-81'), true);
  });

  test('rejeita outros tamanhos', () => {
    assert.equal(d.cpfCnpjValido('1234567890'), false);
  });
});

describe('exporCpfCnpjPublico (LGPD: CPF nunca sai)', () => {
  test('expõe CNPJ formatado', () => {
    assert.equal(d.exporCpfCnpjPublico('11222333000181'), '11.222.333/0001-81');
  });

  test('nunca expõe CPF e devolve null para vazio', () => {
    assert.equal(d.exporCpfCnpjPublico('529.982.247-25'), null);
    assert.equal(d.exporCpfCnpjPublico(''), null);
    assert.equal(d.exporCpfCnpjPublico(null), null);
  });
});

describe('contatos e endereço', () => {
  test('onlyDigits remove tudo que não é dígito', () => {
    assert.equal(d.onlyDigits('(11) 9 1234-5678'), '11912345678');
    assert.equal(d.onlyDigits(null), '');
  });

  test('CEP tem 8 dígitos', () => {
    assert.equal(d.cepValido('01001-000'), true);
    assert.equal(d.cepValido('0100100'), false);
    assert.equal(d.formatarCep('01001000'), '01001-000');
  });

  test('e-mail precisa de formato básico e texto', () => {
    assert.equal(d.emailValido(' ana@exemplo.com '), true);
    assert.equal(d.emailValido('ana@exemplo'), false);
    assert.equal(d.emailValido(123), false);
  });

  test('telefone: celular com 9 inicial e fixo, DDD entre 11 e 99', () => {
    assert.equal(d.telefoneValido('(11) 91234-5678'), true);
    assert.equal(d.telefoneValido('(11) 1234-5678'), true);
    assert.equal(d.telefoneValido('(11) 81234-5678'), false);
    assert.equal(d.telefoneValido('(10) 91234-5678'), false);
    assert.equal(d.telefoneValido('119123'), false);
  });
});
