import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { StrictMode } from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';

vi.mock('../../../services/apiClient', () => ({
  api: {
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}));

import { api } from '../../../services/apiClient';
import ConfirmarEmail from './ConfirmarEmail';
import { montarTela, erroDeRede, erroHttp } from '../auxiliaresTeste';

const postMock = api.post as unknown as Mock;
const TOKEN = 'TOKEN-DO-LINK-123';

function abrirComToken(token: string | null) {
  const busca = token === null ? '' : `?token=${token}`;
  window.history.replaceState({}, '', `/confirmar-email${busca}`);
}

describe('tela de confirmação de e-mail', () => {
  beforeEach(() => {
    postMock.mockReset();
    postMock.mockImplementation(() => Promise.resolve({ data: {} }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('sem token na URL mostra erro e não chama a API', () => {
    abrirComToken(null);
    montarTela(<ConfirmarEmail />, { caminho: '/confirmar-email' });
    expect(screen.getByRole('alert')).toHaveTextContent('Este link está incompleto.');
    expect(postMock).not.toHaveBeenCalled();
  });

  it('enquanto confirma mostra o estado de carregamento', () => {
    abrirComToken(TOKEN);
    postMock.mockImplementationOnce(() => new Promise(() => undefined));
    montarTela(<ConfirmarEmail />, { caminho: '/confirmar-email' });
    expect(screen.getByRole('status')).toHaveTextContent('Confirmando seu e-mail...');
  });

  it('confirma sozinha ao abrir: envia o token para /cadastro/confirmar', async () => {
    abrirComToken(TOKEN);
    montarTela(<ConfirmarEmail />, { caminho: '/confirmar-email' });
    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));
    expect(postMock).toHaveBeenCalledWith('/cadastro/confirmar', { token: TOKEN });
  });

  it('sucesso mostra a confirmação e botão para entrar', async () => {
    abrirComToken(TOKEN);
    montarTela(<ConfirmarEmail />, { caminho: '/confirmar-email' });
    expect(await screen.findByText('E-mail confirmado. Já pode entrar.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir para a entrada' })).toHaveAttribute('href', '/entrar');
  });

  it('token inválido ou expirado (400) mostra erro e a opção de reenviar', async () => {
    abrirComToken(TOKEN);
    postMock.mockRejectedValueOnce(erroHttp(400, 'Link inválido ou expirado. Peça um novo e-mail de confirmação.'));
    montarTela(<ConfirmarEmail />, { caminho: '/confirmar-email' });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Link inválido ou expirado. Peça um novo e-mail de confirmação.'
    );
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reenviar e-mail de confirmação' })).toBeInTheDocument();
  });

  it('falha de rede no erro mostra mensagem de conexão, sem texto técnico', async () => {
    abrirComToken(TOKEN);
    postMock.mockRejectedValueOnce(erroDeRede());
    montarTela(<ConfirmarEmail />, { caminho: '/confirmar-email' });
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Não foi possível falar com o servidor');
    expect(alerta).not.toHaveTextContent('Network Error');
  });

  it('remove o token da barra de endereço depois de enviado', async () => {
    abrirComToken(TOKEN);
    montarTela(<ConfirmarEmail />, { caminho: '/confirmar-email' });
    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));
    expect(window.location.search).toBe('');
    expect(window.location.href).not.toContain(TOKEN);
  });

  it('com StrictMode (efeito montado duas vezes) o token é enviado uma única vez', async () => {
    abrirComToken(TOKEN);
    montarTela(<StrictMode><ConfirmarEmail /></StrictMode>, { caminho: '/confirmar-email' });
    expect(await screen.findByText('E-mail confirmado. Já pode entrar.')).toBeInTheDocument();
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it('reenviar com e-mail inválido mostra o erro no campo e não chama a API', async () => {
    abrirComToken(TOKEN);
    postMock.mockRejectedValueOnce(erroHttp(400));
    montarTela(<ConfirmarEmail />, { caminho: '/confirmar-email' });
    await screen.findByRole('alert');
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reenviar e-mail de confirmação' }));
    expect(screen.getByText(/Confira o e-mail/)).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toHaveFocus();
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it('reenviar com e-mail válido mostra a mensagem neutra do backend', async () => {
    abrirComToken(TOKEN);
    postMock
      .mockRejectedValueOnce(erroHttp(400))
      .mockResolvedValueOnce({ data: {} });
    montarTela(<ConfirmarEmail />, { caminho: '/confirmar-email' });
    await screen.findByRole('alert');
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@exemplo.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reenviar e-mail de confirmação' }));
    expect(await screen.findByText('Se o e-mail estiver aguardando confirmação, enviamos um novo link.')).toBeInTheDocument();
    expect(postMock).toHaveBeenLastCalledWith('/cadastro/reenviar', { email: 'ana@exemplo.com' });
  });

  it('nunca grava o token em localStorage ou sessionStorage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    abrirComToken(TOKEN);
    montarTela(<ConfirmarEmail />, { caminho: '/confirmar-email' });
    await screen.findByText('E-mail confirmado. Já pode entrar.');
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
