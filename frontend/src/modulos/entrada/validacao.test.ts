import { describe, it, expect } from 'vitest';
import {
  caminhoInternoSeguro,
  destinoAposEntrar,
  erroCodigo,
  erroEmail,
  erroSenhaLogin,
  erroSenhaNova,
  forcaSenha,
  normalizarCodigo,
} from './validacao';
import { TEXTOS, mensagemPara } from './textos';

describe('e-mail', () => {
  it('recusa campo vazio com mensagem de preenchimento', () => {
    expect(erroEmail('   ')).toBe(TEXTOS.emailVazio);
  });

  it('recusa formato sem arroba ou sem domínio', () => {
    expect(erroEmail('ana.exemplo.com')).toBe(TEXTOS.emailInvalido);
    expect(erroEmail('ana@')).toBe(TEXTOS.emailInvalido);
  });

  it('aceita e-mail válido com espaços nas pontas', () => {
    expect(erroEmail('  ana@exemplo.com  ')).toBeUndefined();
  });
});

describe('senha', () => {
  it('login só exige preenchimento (senha antiga pode ser curta)', () => {
    expect(erroSenhaLogin('')).toBe(TEXTOS.senhaVazia);
    expect(erroSenhaLogin('abc')).toBeUndefined();
  });

  it('login recusa senha acima de 200 caracteres', () => {
    expect(erroSenhaLogin('x'.repeat(201))).toBe(TEXTOS.senhaLonga);
  });

  it('senha nova exige pelo menos 10 caracteres (9 recusa, 10 aceita)', () => {
    expect(erroSenhaNova('123456789')).toBe(TEXTOS.senhaCurta);
    expect(erroSenhaNova('1234567890')).toBeUndefined();
  });

  it('senha nova recusa mais de 200 caracteres (200 aceita, 201 recusa)', () => {
    expect(erroSenhaNova('a'.repeat(200))).toBeUndefined();
    expect(erroSenhaNova('a'.repeat(201))).toBe(TEXTOS.senhaLonga);
  });

  it('senha nova vazia tem mensagem própria', () => {
    expect(erroSenhaNova('')).toBe(TEXTOS.senhaNovaVazia);
  });

  it('força: vazia é nível 0; curta sem variedade fica no mínimo 1', () => {
    expect(forcaSenha('')).toEqual({ nivel: 0, rotulo: '' });
    expect(forcaSenha('abc')).toEqual({ nivel: 1, rotulo: 'Fraca' });
  });

  it('força: senha longa, com letra, maiúscula, número e símbolo chega a Forte', () => {
    expect(forcaSenha('Abcdefghijklmn1!')).toEqual({ nivel: 4, rotulo: 'Forte' });
  });

  it('força: 10 caracteres só com minúsculas fica em Fraca (só ponto de tamanho)', () => {
    expect(forcaSenha('abcdefghij')).toEqual({ nivel: 1, rotulo: 'Fraca' });
  });

  it('força: 10 caracteres com letra e número dá Razoável (nível 2)', () => {
    expect(forcaSenha('abcdefghi1')).toEqual({ nivel: 2, rotulo: 'Razoável' });
  });
});

describe('código de 6 dígitos', () => {
  it('normaliza: descarta letras e corta em 6 dígitos', () => {
    expect(normalizarCodigo('a1b2c3d4')).toBe('1234');
    expect(normalizarCodigo('12345678')).toBe('123456');
  });

  it('exige exatamente 6 dígitos', () => {
    expect(erroCodigo('12345')).toBe(TEXTOS.codigoIncompleto);
    expect(erroCodigo('123456')).toBeUndefined();
  });
});

describe('redirecionamento seguro após o login', () => {
  it('aceita caminho interno que começa com uma barra', () => {
    expect(caminhoInternoSeguro('/insumos')).toBe('/insumos');
    expect(caminhoInternoSeguro('/receitas/12')).toBe('/receitas/12');
  });

  it('recusa "//evil.com" (redirecionamento para outro site)', () => {
    expect(caminhoInternoSeguro('//evil.com')).toBeNull();
  });

  it('recusa URL absoluta "https://x"', () => {
    expect(caminhoInternoSeguro('https://x')).toBeNull();
  });

  it('recusa barra invertida, que o navegador trata como "//"', () => {
    expect(caminhoInternoSeguro('/\\evil.com')).toBeNull();
  });

  it('recusa caractere de controle no caminho', () => {
    expect(caminhoInternoSeguro('/insumos\n')).toBeNull();
  });

  it('recusa voltar para uma tela de entrada (evita laço)', () => {
    expect(caminhoInternoSeguro('/entrar')).toBeNull();
    expect(caminhoInternoSeguro('/redefinir-senha?x=1')).toBeNull();
  });

  it('aceita objeto de Location e mantém a query', () => {
    expect(caminhoInternoSeguro({ pathname: '/receitas', search: '?a=1' })).toBe('/receitas?a=1');
  });

  it('destino sem from ou com from inseguro cai para a página inicial', () => {
    expect(destinoAposEntrar(null)).toBe('/');
    expect(destinoAposEntrar({ from: '//evil.com' })).toBe('/');
    expect(destinoAposEntrar({ from: '/insumos' })).toBe('/insumos');
  });
});

describe('textos de erro', () => {
  it('mensagem neutra do cadastro é exatamente a do backend', () => {
    expect(TEXTOS.cadastroEnviado).toBe('Se os dados estiverem corretos, enviamos um e-mail de confirmação.');
  });

  it('mensagem neutra do esqueci a senha é exatamente a do backend', () => {
    expect(TEXTOS.esqueciEnviado).toBe('Se o e-mail estiver cadastrado, enviamos um código de redefinição.');
  });

  it('categoria 401 mostra a mensagem de credenciais', () => {
    expect(mensagemPara('credenciais')).toBe('Credenciais inválidas. Confira seu e-mail e sua senha.');
  });
});
