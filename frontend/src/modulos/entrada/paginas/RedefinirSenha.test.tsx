import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';

vi.mock('../../../services/apiClient', () => ({
  api: {
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}));

import { api } from '../../../services/apiClient';
import RedefinirSenha from './RedefinirSenha';
import { montarTela, erroDeRede, erroHttp } from '../auxiliaresTeste';

const postMock = api.post as unknown as Mock;

function preencher(rotulo: string, valor: string) {
  fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } });
}

function preencherTudo(senha = 'senha-nova-123') {
  preencher('E-mail da sua conta', 'ana@exemplo.com');
  preencher('Código de 6 números', '123456');
  preencher('Nova senha', senha);
}

function enviar() {
  fireEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
}

describe('tela redefinir senha', () => {
  beforeEach(() => {
    postMock.mockReset();
    postMock.mockImplementation(() => Promise.resolve({ data: {} }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renderiza e-mail, código e nova senha com rótulos e autocomplete corretos', () => {
    montarTela(<RedefinirSenha />, { caminho: '/redefinir-senha' });
    expect(screen.getByLabelText('E-mail da sua conta')).toHaveAttribute('autocomplete', 'email');
    const codigo = screen.getByLabelText('Código de 6 números');
    expect(codigo).toHaveAttribute('autocomplete', 'one-time-code');
    expect(codigo).toHaveAttribute('inputmode', 'numeric');
    expect(screen.getByLabelText('Nova senha')).toHaveAttribute('autocomplete', 'new-password');
  });

  it('o campo do código aceita só dígitos', () => {
    montarTela(<RedefinirSenha />, { caminho: '/redefinir-senha' });
    preencher('Código de 6 números', 'a1b2c3d4');
    expect(screen.getByLabelText('Código de 6 números')).toHaveValue('1234');
  });

  it('o campo do código aceita no máximo 6 caracteres', () => {
    montarTela(<RedefinirSenha />, { caminho: '/redefinir-senha' });
    preencher('Código de 6 números', '12345678901');
    expect(screen.getByLabelText('Código de 6 números')).toHaveValue('123456');
  });

  it('valida campos obrigatórios e leva o foco ao primeiro erro (e-mail)', () => {
    montarTela(<RedefinirSenha />, { caminho: '/redefinir-senha' });
    enviar();
    expect(screen.getByText('Informe seu e-mail.').closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByText('Digite os 6 números do código.')).toBeInTheDocument();
    expect(screen.getByText('Crie uma senha.')).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail da sua conta')).toHaveFocus();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('código com menos de 6 dígitos é recusado', () => {
    montarTela(<RedefinirSenha />, { caminho: '/redefinir-senha' });
    preencher('E-mail da sua conta', 'ana@exemplo.com');
    preencher('Código de 6 números', '12345');
    preencher('Nova senha', 'senha-nova-123');
    enviar();
    expect(screen.getByText('Digite os 6 números do código.')).toBeInTheDocument();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('recusa nova senha curta (9 caracteres)', () => {
    montarTela(<RedefinirSenha />, { caminho: '/redefinir-senha' });
    preencherTudo('123456789');
    enviar();
    expect(screen.getByText('A senha precisa ter pelo menos 10 caracteres.')).toBeInTheDocument();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('envia e-mail, código e novaSenha para /cadastro/senha/redefinir', async () => {
    montarTela(<RedefinirSenha />, { caminho: '/redefinir-senha' });
    preencherTudo();
    enviar();
    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));
    expect(postMock).toHaveBeenCalledWith('/cadastro/senha/redefinir', {
      email: 'ana@exemplo.com',
      codigo: '123456',
      novaSenha: 'senha-nova-123',
    });
  });

  it('sucesso mostra confirmação e botão para entrar com a nova senha', async () => {
    montarTela(<RedefinirSenha />, { caminho: '/redefinir-senha' });
    preencherTudo();
    enviar();
    expect(await screen.findByText('Senha redefinida. Entre com a nova senha.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir para a entrada' })).toHaveAttribute('href', '/entrar');
  });

  it('código inválido ou expirado (400) mostra alerta com orientação', async () => {
    postMock.mockRejectedValueOnce(erroHttp(400, 'Código inválido ou expirado.'));
    montarTela(<RedefinirSenha />, { caminho: '/redefinir-senha' });
    preencherTudo();
    enviar();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Código inválido ou expirado. Confira o código ou peça um novo.'
    );
    expect(screen.getByRole('link', { name: 'Pedir um novo código' })).toHaveAttribute('href', '/esqueci-senha');
    expect(screen.getByLabelText('Código de 6 números')).toHaveFocus();
  });

  it('enquanto salva, o botão fica desabilitado com texto de carregamento', async () => {
    postMock.mockImplementationOnce(() => new Promise(() => undefined));
    montarTela(<RedefinirSenha />, { caminho: '/redefinir-senha' });
    preencherTudo();
    enviar();
    const botao = await screen.findByRole('button', { name: 'Salvando...' });
    expect(botao).toBeDisabled();
    fireEvent.click(botao);
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it('erro de rede mostra mensagem de conexão, sem texto técnico', async () => {
    postMock.mockRejectedValueOnce(erroDeRede());
    montarTela(<RedefinirSenha />, { caminho: '/redefinir-senha' });
    preencherTudo();
    enviar();
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Não foi possível falar com o servidor');
    expect(alerta).not.toHaveTextContent('Network Error');
  });

  it('o botão mostrar/ocultar nova senha troca o tipo do campo', () => {
    montarTela(<RedefinirSenha />, { caminho: '/redefinir-senha' });
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }));
    expect(screen.getByLabelText('Nova senha')).toHaveAttribute('type', 'text');
  });

  it('nunca grava senha nova ou código em localStorage ou sessionStorage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    montarTela(<RedefinirSenha />, { caminho: '/redefinir-senha' });
    preencherTudo();
    enviar();
    await screen.findByText('Senha redefinida. Entre com a nova senha.');
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
