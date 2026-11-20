import { describe, expect, it } from 'vitest';
import { MENSAGEM_UNICO_DONO, mensagemAlteracao, mensagemCadastro, mensagemExclusao } from './mensagens';

describe('mensagens de erro da casca', () => {
  it('exclusão: 401 é senha incorreta, 409 é único dono, 400 pede a senha, o resto é genérico', () => {
    expect(mensagemExclusao(401)).toBe('Senha incorreta. Confira e tente de novo.');
    expect(mensagemExclusao(409)).toBe(MENSAGEM_UNICO_DONO);
    expect(MENSAGEM_UNICO_DONO).toMatch(/transferir|Transfira/i);
    expect(mensagemExclusao(400)).toBe('Digite sua senha para confirmar.');
    expect(mensagemExclusao(500)).toBe('Não foi possível excluir a conta agora. Tente novamente.');
    expect(mensagemExclusao(null)).toBe('Não foi possível excluir a conta agora. Tente novamente.');
  });

  it('cadastro: 409 sugere e-mail já em uso, 403 fala de permissão, 400 cita a senha mínima', () => {
    expect(mensagemCadastro(409)).toMatch(/já não está em uso/);
    expect(mensagemCadastro(403)).toBe('Você não tem permissão para cadastrar esta pessoa.');
    expect(mensagemCadastro(400)).toMatch(/pelo menos 10 caracteres/);
    expect(mensagemCadastro(undefined as unknown as null)).toBe('Não foi possível cadastrar agora. Tente novamente.');
  });

  it('alteração de acesso: 409, 403 e 404 têm texto próprio', () => {
    expect(mensagemAlteracao(409)).toMatch(/último dono ativo/);
    expect(mensagemAlteracao(403)).toMatch(/permissão/);
    expect(mensagemAlteracao(404)).toMatch(/não foi encontrada/);
    expect(mensagemAlteracao(500)).toBe('Não foi possível alterar o acesso agora. Tente novamente.');
  });
});
