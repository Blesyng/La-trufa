import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';

vi.mock('../../../services/apiClient', () => ({
  api: {
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}));

import { api } from '../../../services/apiClient';
import EsqueciSenha from './EsqueciSenha';
import { montarTela, erroDeRede, erroHttp } from '../auxiliaresTeste';

const postMock = api.post as unknown as Mock;
const MENSAGEM_NEUTRA = 'Se o e-mail estiver cadastrado, enviamos um código de redefinição.';

function enviar(email: string) {
  fireEvent.change(screen.getByLabelText('E-mail da sua conta'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
}

describe('tela esqueci a senha', () => {
  beforeEach(() => {
    postMock.mockReset();
    postMock.mockImplementation(() => Promise.resolve({ data: {} }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renderiza com título, campo de e-mail rotulado e autocomplete', () => {
    montarTela(<EsqueciSenha />, { caminho: '/esqueci-senha' });
    expect(screen.getByRole('heading', { level: 1, name: 'Esqueci minha senha' })).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail da sua conta')).toHaveAttribute('autocomplete', 'email');
  });

  it('campo vazio mostra erro no campo e não chama a API', () => {
    montarTela(<EsqueciSenha />, { caminho: '/esqueci-senha' });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar código' }));
    expect(screen.getByText('Informe seu e-mail.').closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByLabelText('E-mail da sua conta')).toHaveFocus();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('e-mail sem formato válido é recusado antes da chamada', () => {
    montarTela(<EsqueciSenha />, { caminho: '/esqueci-senha' });
    enviar('ana.exemplo.com');
    expect(screen.getByText(/Confira o e-mail/)).toBeInTheDocument();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('envia o e-mail para /cadastro/senha/esqueci', async () => {
    montarTela(<EsqueciSenha />, { caminho: '/esqueci-senha' });
    enviar('ana@exemplo.com');
    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));
    expect(postMock).toHaveBeenCalledWith('/cadastro/senha/esqueci', { email: 'ana@exemplo.com' });
  });

  it('depois de enviar mostra a mensagem neutra, igual exista a conta ou não', async () => {
    montarTela(<EsqueciSenha />, { caminho: '/esqueci-senha' });
    enviar('quem-nao-existe@exemplo.com');
    expect(await screen.findByText(MENSAGEM_NEUTRA)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(MENSAGEM_NEUTRA);
    expect(screen.queryByText(/não (existe|encontr)/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Digitar o código' })).toHaveAttribute('href', '/redefinir-senha');
  });

  it('enquanto envia, o botão fica desabilitado com texto de carregamento', async () => {
    let concluir: (valor: unknown) => void = () => undefined;
    postMock.mockImplementationOnce(() => new Promise((resolve) => { concluir = resolve; }));
    montarTela(<EsqueciSenha />, { caminho: '/esqueci-senha' });
    enviar('ana@exemplo.com');
    const botao = await screen.findByRole('button', { name: 'Enviando...' });
    expect(botao).toBeDisabled();
    fireEvent.click(botao);
    expect(postMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      concluir({ data: {} });
    });
  });

  it('muitas tentativas (429) mostram alerta com a mensagem de espera', async () => {
    postMock.mockRejectedValueOnce(erroHttp(429));
    montarTela(<EsqueciSenha />, { caminho: '/esqueci-senha' });
    enviar('ana@exemplo.com');
    expect(await screen.findByRole('alert')).toHaveTextContent('Muitas tentativas');
  });

  it('erro de rede mostra mensagem de conexão, sem texto técnico', async () => {
    postMock.mockRejectedValueOnce(erroDeRede());
    montarTela(<EsqueciSenha />, { caminho: '/esqueci-senha' });
    enviar('ana@exemplo.com');
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Não foi possível falar com o servidor');
    expect(alerta).not.toHaveTextContent('Network Error');
  });

  it('nunca grava o e-mail em localStorage ou sessionStorage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    montarTela(<EsqueciSenha />, { caminho: '/esqueci-senha' });
    enviar('ana@exemplo.com');
    await screen.findByText(MENSAGEM_NEUTRA);
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
