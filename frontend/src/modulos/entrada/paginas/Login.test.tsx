import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';

vi.mock('../../../services/apiClient', () => ({
  api: {
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}));

import { api } from '../../../services/apiClient';
import Login from './Login';
import { montarTela, erroDeRede, erroHttp } from '../auxiliaresTeste';

const postMock = api.post as unknown as Mock;

function preencher(rotulo: string, valor: string) {
  fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } });
}

function enviarFormulario() {
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
}

describe('tela de login', () => {
  beforeEach(() => {
    postMock.mockReset();
    postMock.mockImplementation(() => Promise.resolve({ data: {} }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renderiza com título, campos rotulados e autocomplete corretos', () => {
    montarTela(<Login />, { caminho: '/entrar' });
    expect(screen.getByRole('heading', { level: 1, name: 'Bem-vinda de volta!' })).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toHaveAttribute('autocomplete', 'email');
    expect(screen.getByLabelText('Senha')).toHaveAttribute('autocomplete', 'current-password');
  });

  it('valida campos obrigatórios e leva o foco ao e-mail', () => {
    montarTela(<Login />, { caminho: '/entrar' });
    enviarFormulario();
    expect(screen.getByText('Informe seu e-mail.').closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByText('Informe sua senha.').closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByLabelText('E-mail')).toHaveFocus();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('recusa e-mail sem formato válido antes de chamar a API', () => {
    montarTela(<Login />, { caminho: '/entrar' });
    preencher('E-mail', 'ana.exemplo.com');
    preencher('Senha', 'qualquer');
    enviarFormulario();
    expect(screen.getByText(/Confira o e-mail/)).toBeInTheDocument();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('erro 401 aparece como alerta, limpa a senha e leva o foco a ela', async () => {
    postMock.mockRejectedValueOnce(erroHttp(401, 'Credenciais inválidas'));
    montarTela(<Login />, { caminho: '/entrar' });
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-errada');
    enviarFormulario();
    expect(await screen.findByRole('alert')).toHaveTextContent('Credenciais inválidas');
    expect(screen.getByLabelText('Senha')).toHaveValue('');
    expect(screen.getByLabelText('Senha')).toHaveFocus();
  });

  it('403 de e-mail não confirmado oferece reenviar a confirmação', async () => {
    postMock.mockRejectedValueOnce(erroHttp(403, 'Confirme seu e-mail para entrar.'));
    montarTela(<Login />, { caminho: '/entrar' });
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-certa-1');
    enviarFormulario();
    expect(await screen.findByText('Confirme seu e-mail para entrar.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reenviar e-mail de confirmação' })).toBeInTheDocument();
  });

  it('reenviar a confirmação usa o e-mail digitado e mostra a mensagem neutra', async () => {
    postMock
      .mockRejectedValueOnce(erroHttp(403, 'Confirme seu e-mail para entrar.'))
      .mockResolvedValueOnce({ data: {} });
    montarTela(<Login />, { caminho: '/entrar' });
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-certa-1');
    enviarFormulario();
    fireEvent.click(await screen.findByRole('button', { name: 'Reenviar e-mail de confirmação' }));
    expect(await screen.findByText('Se o e-mail estiver aguardando confirmação, enviamos um novo link.')).toBeInTheDocument();
    expect(postMock).toHaveBeenLastCalledWith('/cadastro/reenviar', { email: 'ana@exemplo.com' });
  });

  it('403 de acesso bloqueado mostra a mensagem, sem oferecer reenvio', async () => {
    postMock.mockRejectedValueOnce(erroHttp(403, 'Acesso indisponível. Fale com o suporte.'));
    montarTela(<Login />, { caminho: '/entrar' });
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-certa-1');
    enviarFormulario();
    expect(await screen.findByText('Acesso indisponível. Fale com o suporte.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reenviar e-mail de confirmação' })).not.toBeInTheDocument();
  });

  it('erro de rede mostra a mensagem de conexão, sem texto técnico', async () => {
    postMock.mockRejectedValueOnce(erroDeRede());
    montarTela(<Login />, { caminho: '/entrar' });
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-certa-1');
    enviarFormulario();
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Não foi possível falar com o servidor');
    expect(alerta).not.toHaveTextContent('Network Error');
  });

  it('enquanto envia, o botão fica desabilitado com texto de carregamento e não envia de novo', async () => {
    let concluir: (valor: unknown) => void = () => undefined;
    postMock.mockImplementationOnce(() => new Promise((resolve) => { concluir = resolve; }));
    montarTela(<Login />, { caminho: '/entrar' });
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-certa-1');
    enviarFormulario();
    const botao = await screen.findByRole('button', { name: 'Entrando...' });
    expect(botao).toBeDisabled();
    fireEvent.click(botao);
    expect(postMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      concluir({ data: { user: {} } });
    });
  });

  it('envia email (sem espaços) e password para /auth/login', async () => {
    montarTela(<Login />, { caminho: '/entrar' });
    preencher('E-mail', ' ana@exemplo.com ');
    preencher('Senha', 'senha-certa-1');
    enviarFormulario();
    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));
    expect(postMock).toHaveBeenCalledWith('/auth/login', {
      email: 'ana@exemplo.com',
      password: 'senha-certa-1',
    });
  });

  it('sucesso chama reconferirSessao e vai para a página inicial', async () => {
    const { reconferirSessao } = montarTela(<Login />, { caminho: '/entrar' });
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-certa-1');
    enviarFormulario();
    await waitFor(() => expect(screen.getByTestId('local')).toHaveTextContent(/^\/$/));
    expect(reconferirSessao).toHaveBeenCalledTimes(1);
  });

  it('volta para o caminho interno guardado no state (from)', async () => {
    montarTela(<Login />, { caminho: '/entrar', estado: { from: '/insumos' } });
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-certa-1');
    enviarFormulario();
    await waitFor(() => expect(screen.getByTestId('local')).toHaveTextContent(/^\/insumos$/));
  });

  it('ignora "//evil.com" e vai para a página inicial (sem redirecionamento aberto)', async () => {
    montarTela(<Login />, { caminho: '/entrar', estado: { from: '//evil.com' } });
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-certa-1');
    enviarFormulario();
    await waitFor(() => expect(screen.getByTestId('local')).toHaveTextContent(/^\/$/));
  });

  it('ignora "https://x" no state (sem redirecionamento aberto)', async () => {
    montarTela(<Login />, { caminho: '/entrar', estado: { from: 'https://x' } });
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-certa-1');
    enviarFormulario();
    await waitFor(() => expect(screen.getByTestId('local')).toHaveTextContent(/^\/$/));
  });

  it('o envio pelo formulário (Enter) dispara o login', async () => {
    montarTela(<Login />, { caminho: '/entrar' });
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-certa-1');
    fireEvent.submit(screen.getByRole('button', { name: 'Entrar' }).closest('form')!);
    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));
  });

  it('o botão mostrar/ocultar senha troca o tipo do campo', () => {
    montarTela(<Login />, { caminho: '/entrar' });
    const campo = screen.getByLabelText('Senha');
    expect(campo).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }));
    expect(campo).toHaveAttribute('type', 'text');
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar senha' }));
    expect(campo).toHaveAttribute('type', 'password');
  });

  it('muitas tentativas (429) mostram a mensagem de espera', async () => {
    postMock.mockRejectedValueOnce(erroHttp(429));
    montarTela(<Login />, { caminho: '/entrar' });
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-certa-1');
    enviarFormulario();
    expect(await screen.findByText(/Muitas tentativas/)).toBeInTheDocument();
  });

  it('nunca grava senha, e-mail ou token em localStorage ou sessionStorage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    postMock.mockRejectedValueOnce(erroHttp(401, 'Credenciais inválidas'));
    montarTela(<Login />, { caminho: '/entrar' });
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-certa-1');
    enviarFormulario();
    await screen.findByRole('alert');
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
