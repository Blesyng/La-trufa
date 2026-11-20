import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';

vi.mock('../../../services/apiClient', () => ({
  api: {
    post: vi.fn(() => Promise.resolve({ data: {} })),
  },
}));

import { api } from '../../../services/apiClient';
import Cadastro from './Cadastro';
import { montarTela, erroDeRede, erroHttp } from '../auxiliaresTeste';

const postMock = api.post as unknown as Mock;

const MENSAGEM_NEUTRA = 'Se os dados estiverem corretos, enviamos um e-mail de confirmação.';

function preencher(rotulo: string, valor: string) {
  fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } });
}

function preencherTudo(senha = 'senha-forte-1') {
  preencher('Nome da loja', 'Doces da Ana');
  preencher('Seu nome', 'Ana Souza');
  preencher('E-mail', 'ana@exemplo.com');
  preencher('Senha', senha);
  fireEvent.click(screen.getByLabelText('Li e aceito os Termos de Uso e a Política de Privacidade'));
}

function enviar() {
  fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));
}

describe('tela de cadastro', () => {
  beforeEach(() => {
    postMock.mockReset();
    postMock.mockImplementation(() => Promise.resolve({ data: {} }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renderiza os cinco campos com rótulo visível e autocomplete correto', () => {
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    expect(screen.getByLabelText('Nome da loja')).toHaveAttribute('autocomplete', 'organization');
    expect(screen.getByLabelText('Seu nome')).toHaveAttribute('autocomplete', 'name');
    expect(screen.getByLabelText('E-mail')).toHaveAttribute('autocomplete', 'email');
    expect(screen.getByLabelText('Senha')).toHaveAttribute('autocomplete', 'new-password');
    expect(screen.getByLabelText('Li e aceito os Termos de Uso e a Política de Privacidade')).toHaveAttribute('type', 'checkbox');
  });

  it('links de termos e privacidade apontam para /termos e /privacidade', () => {
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    expect(screen.getByRole('link', { name: 'Termos de Uso' })).toHaveAttribute('href', '/termos');
    expect(screen.getByRole('link', { name: 'Política de Privacidade' })).toHaveAttribute('href', '/privacidade');
  });

  it('o checkbox começa desmarcado', () => {
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    expect(screen.getByLabelText('Li e aceito os Termos de Uso e a Política de Privacidade')).not.toBeChecked();
  });

  it('valida campos obrigatórios e leva o foco ao primeiro erro (nome da loja)', () => {
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    enviar();
    expect(screen.getByText('Informe o nome da sua loja.').closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByText('Informe seu nome.')).toBeInTheDocument();
    expect(screen.getByText('Informe seu e-mail.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nome da loja')).toHaveFocus();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('exige o checkbox de termos para enviar', () => {
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    preencher('Nome da loja', 'Doces da Ana');
    preencher('Seu nome', 'Ana Souza');
    preencher('E-mail', 'ana@exemplo.com');
    preencher('Senha', 'senha-forte-1');
    enviar();
    expect(screen.getByText('Para criar a conta, marque que leu e aceita os termos.')).toBeInTheDocument();
    expect(screen.getByLabelText('Li e aceito os Termos de Uso e a Política de Privacidade')).toHaveFocus();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('recusa senha curta (9 caracteres) com mensagem de mínimo', () => {
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    preencherTudo('123456789');
    enviar();
    expect(screen.getByText('A senha precisa ter pelo menos 10 caracteres.')).toBeInTheDocument();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('recusa senha com mais de 200 caracteres', () => {
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    preencherTudo('a'.repeat(201));
    enviar();
    expect(screen.getByText('A senha pode ter no máximo 200 caracteres.')).toBeInTheDocument();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('recusa e-mail sem formato válido', () => {
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    preencherTudo();
    preencher('E-mail', 'ana@');
    enviar();
    expect(screen.getByText(/Confira o e-mail/)).toBeInTheDocument();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('mostra a força da senha em texto conforme ela é digitada', () => {
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    preencher('Senha', 'Abcdefghijklmn1!');
    expect(screen.getByText('Força da senha: Forte')).toBeInTheDocument();
    preencher('Senha', 'abc');
    expect(screen.getByText('Força da senha: Fraca')).toBeInTheDocument();
  });

  it('envia exatamente nomeLoja, nome, email e senha, sem espaços nas pontas', async () => {
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    preencher('Nome da loja', '  Doces da Ana  ');
    preencher('Seu nome', 'Ana Souza');
    preencher('E-mail', ' ana@exemplo.com ');
    preencher('Senha', 'senha-forte-1');
    fireEvent.click(screen.getByLabelText('Li e aceito os Termos de Uso e a Política de Privacidade'));
    enviar();
    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(1));
    expect(postMock).toHaveBeenCalledWith('/cadastro', {
      nomeLoja: 'Doces da Ana',
      nome: 'Ana Souza',
      email: 'ana@exemplo.com',
      senha: 'senha-forte-1',
    });
  });

  it('após enviar mostra a mensagem neutra, sem dizer se o e-mail já existia', async () => {
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    preencherTudo();
    enviar();
    expect(await screen.findByText(MENSAGEM_NEUTRA)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(MENSAGEM_NEUTRA);
    expect(screen.queryByText(/já (existe|está|cadastrad)/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir para a entrada' })).toHaveAttribute('href', '/entrar');
  });

  it('erro 400 mostra alerta com mensagem de conferir os dados', async () => {
    postMock.mockRejectedValueOnce(erroHttp(400, 'Dados inválidos'));
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    preencherTudo();
    enviar();
    expect(await screen.findByRole('alert')).toHaveTextContent('Confira os dados preenchidos e tente de novo.');
    expect(screen.queryByText('Dados inválidos')).not.toBeInTheDocument();
  });

  it('erro de rede mostra a mensagem de conexão, sem texto técnico', async () => {
    postMock.mockRejectedValueOnce(erroDeRede());
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    preencherTudo();
    enviar();
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Não foi possível falar com o servidor');
    expect(alerta).not.toHaveTextContent('Network Error');
  });

  it('429 mostra a mensagem de muitas tentativas', async () => {
    postMock.mockRejectedValueOnce(erroHttp(429));
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    preencherTudo();
    enviar();
    expect(await screen.findByText(/Muitas tentativas/)).toBeInTheDocument();
  });

  it('enquanto envia, o botão fica desabilitado com texto de carregamento', async () => {
    let concluir: (valor: unknown) => void = () => undefined;
    postMock.mockImplementationOnce(() => new Promise((resolve) => { concluir = resolve; }));
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    preencherTudo();
    enviar();
    const botao = await screen.findByRole('button', { name: 'Criando conta...' });
    expect(botao).toBeDisabled();
    fireEvent.click(botao);
    expect(postMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      concluir({ data: {} });
    });
  });

  it('o botão mostrar/ocultar senha troca o tipo do campo', () => {
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }));
    expect(screen.getByLabelText('Senha')).toHaveAttribute('type', 'text');
  });

  it('nunca grava dados do cadastro em localStorage ou sessionStorage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    montarTela(<Cadastro />, { caminho: '/cadastrar' });
    preencherTudo();
    enviar();
    await screen.findByText(MENSAGEM_NEUTRA);
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
