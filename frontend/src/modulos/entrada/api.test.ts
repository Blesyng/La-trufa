import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Mock } from 'vitest';

vi.mock('../../services/apiClient', () => ({
  api: {
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}));

import { api } from '../../services/apiClient';
import {
  cadastrar,
  categoriaDoErro,
  confirmarEmail,
  entrar,
  pedirCodigoRedefinicao,
  redefinirSenha,
  reenviarConfirmacaoEmail,
} from './api';
import { TEXTOS } from './textos';
import { erroDeRede, erroHttp } from './auxiliaresTeste';

const postMock = api.post as unknown as Mock;

describe('api de entrada', () => {
  beforeEach(() => {
    postMock.mockClear();
    postMock.mockImplementation(() => Promise.resolve({ data: {} }));
  });

  it('login envia email e password para /auth/login', async () => {
    await entrar('ana@exemplo.com', 'senha-forte-1');
    expect(postMock).toHaveBeenCalledWith('/auth/login', {
      email: 'ana@exemplo.com',
      password: 'senha-forte-1',
    });
  });

  it('login devolve o corpo da resposta (user)', async () => {
    postMock.mockResolvedValueOnce({ data: { user: { nome: 'Ana' } } });
    await expect(entrar('ana@exemplo.com', 'x')).resolves.toEqual({ user: { nome: 'Ana' } });
  });

  it('cadastro envia exatamente nomeLoja, nome, email e senha para /cadastro', async () => {
    await cadastrar({ nomeLoja: 'Doces da Ana', nome: 'Ana', email: 'ana@exemplo.com', senha: 'senha-forte-1' });
    expect(postMock).toHaveBeenCalledWith('/cadastro', {
      nomeLoja: 'Doces da Ana',
      nome: 'Ana',
      email: 'ana@exemplo.com',
      senha: 'senha-forte-1',
    });
  });

  it('confirmação envia o token para /cadastro/confirmar', async () => {
    await confirmarEmail('token-do-link');
    expect(postMock).toHaveBeenCalledWith('/cadastro/confirmar', { token: 'token-do-link' });
  });

  it('reenvio envia o e-mail para /cadastro/reenviar', async () => {
    await reenviarConfirmacaoEmail('ana@exemplo.com');
    expect(postMock).toHaveBeenCalledWith('/cadastro/reenviar', { email: 'ana@exemplo.com' });
  });

  it('pedido de código envia o e-mail para /cadastro/senha/esqueci', async () => {
    await pedirCodigoRedefinicao('ana@exemplo.com');
    expect(postMock).toHaveBeenCalledWith('/cadastro/senha/esqueci', { email: 'ana@exemplo.com' });
  });

  it('redefinição envia e-mail, código e novaSenha para /cadastro/senha/redefinir', async () => {
    await redefinirSenha({ email: 'ana@exemplo.com', codigo: '123456', novaSenha: 'senha-nova-1' });
    expect(postMock).toHaveBeenCalledWith('/cadastro/senha/redefinir', {
      email: 'ana@exemplo.com',
      codigo: '123456',
      novaSenha: 'senha-nova-1',
    });
  });

  it('erro de rede (sem resposta) rejeita a promessa', async () => {
    postMock.mockRejectedValueOnce(erroDeRede());
    await expect(confirmarEmail('t')).rejects.toThrow('Network Error');
  });
});

describe('categoriaDoErro', () => {
  it('401 vira credenciais', () => {
    expect(categoriaDoErro(erroHttp(401, 'Credenciais inválidas'))).toBe('credenciais');
  });

  it('403 com a mensagem de confirmação vira confirmar-email (oferece reenvio)', () => {
    expect(categoriaDoErro(erroHttp(403, TEXTOS.confirmarEmail))).toBe('confirmar-email');
  });

  it('403 com outra mensagem vira bloqueado, sem reenvio', () => {
    expect(categoriaDoErro(erroHttp(403, 'Acesso indisponível. Fale com o suporte.'))).toBe('bloqueado');
  });

  it('429 vira limite e 400 vira invalido', () => {
    expect(categoriaDoErro(erroHttp(429))).toBe('limite');
    expect(categoriaDoErro(erroHttp(400, 'Dados inválidos'))).toBe('invalido');
  });

  it('sem resposta vira rede e 500 vira generico', () => {
    expect(categoriaDoErro(erroDeRede())).toBe('rede');
    expect(categoriaDoErro(erroHttp(500))).toBe('generico');
  });
});
