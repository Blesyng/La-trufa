import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { rotas as rotasCasca } from './rotas';
import {
  contarChamadas,
  instalarApi,
  prepararAmbiente,
  renderizarCasca,
  roteiroLogado,
  rotaFalsa,
  ultimoCorpo,
  USUARIO_ATENDENTE,
  USUARIO_DONO,
  type Roteiro,
} from './auxiliaresTeste';

const MEMBROS = {
  users: [
    { id: 1, nome: 'Ana Souza', email: 'ana@loja.exemplo', papel: 'owner', ativo: true, created_at: '2026-01-01' },
    { id: 3, nome: 'Bruno Lima', email: 'bruno@loja.exemplo', papel: 'staff', ativo: true, created_at: '2026-02-01' },
  ],
};

const localAtual = () => screen.getByTestId('local').getAttribute('data-caminho');

function rotasComEntrada() {
  return [rotaFalsa('/entrar', 'TELA DE ENTRADA', { publica: true, semCasca: true }), ...rotasCasca];
}

describe('Início', () => {
  beforeEach(() => prepararAmbiente());

  it('saúda pelo primeiro nome e lista os atalhos do menu, com os primeiros passos', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: rotasCasca, rota: '/' });
    expect(await screen.findByRole('heading', { name: 'Olá, Ana!' })).toBeInTheDocument();
    const atalhos = screen.getByRole('region', { name: 'Atalhos' });
    expect(within(atalhos).queryByRole('link', { name: 'Equipe' })).not.toBeInTheDocument();
    expect(within(atalhos).getByRole('link', { name: 'Minha conta' })).toBeInTheDocument();
    expect(within(atalhos).queryByRole('link', { name: 'Início' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Primeiros passos' })).toBeInTheDocument();
  });

  it('atendente não vê o atalho Equipe', async () => {
    instalarApi(roteiroLogado(USUARIO_ATENDENTE));
    renderizarCasca({ rotas: rotasCasca, rota: '/' });
    expect(await screen.findByRole('heading', { name: 'Olá, Bruno!' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Atalhos' })).queryByRole('link', { name: 'Equipe' })).not.toBeInTheDocument();
  });
});

describe('Minha conta', () => {
  beforeEach(() => {
    prepararAmbiente();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    URL.createObjectURL = vi.fn(() => 'blob:teste');
    URL.revokeObjectURL = vi.fn();
  });

  it('mostra os dados do perfil e a loja', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: rotasCasca, rota: '/conta' });
    expect(await screen.findByRole('heading', { name: 'Minha conta' })).toBeInTheDocument();
    expect(screen.getByText('ana@loja.exemplo')).toBeInTheDocument();
    expect(screen.getByText('Dono')).toBeInTheDocument();
    expect(screen.getAllByText('Doces da Ana').length).toBeGreaterThanOrEqual(1);
  });

  it('escolha de tema marca a opção ativa com aria-pressed', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: rotasCasca, rota: '/conta' });
    await screen.findByRole('heading', { name: 'Minha conta' });
    fireEvent.click(screen.getByRole('button', { name: 'Preto' }));
    expect(screen.getByRole('button', { name: 'Preto' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Claro' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('"Baixar meus dados" busca o JSON e dispara o download', async () => {
    const registro = instalarApi(roteiroLogado(USUARIO_DONO, undefined, {
      'GET /lgpd/meus-dados': { status: 200, corpo: { conta: { email: 'ana@loja.exemplo' } } },
    }));
    renderizarCasca({ rotas: rotasCasca, rota: '/conta' });
    fireEvent.click(await screen.findByRole('button', { name: 'Baixar meus dados' }));
    await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled());
    expect(contarChamadas(registro, 'GET', '/lgpd/meus-dados')).toBe(1);
    expect(URL.createObjectURL).toHaveBeenCalled();
  });

  it('"Sair" chama o logout do servidor e leva para /entrar', async () => {
    const registro = instalarApi(roteiroLogado(USUARIO_DONO, undefined, {
      'POST /auth/logout': { status: 200, corpo: {} },
    }));
    renderizarCasca({ rotas: rotasComEntrada(), rota: '/conta' });
    await screen.findByRole('heading', { name: 'Minha conta' });
    fireEvent.click(screen.getByRole('button', { name: 'Sair da conta' }));
    await waitFor(() => expect(localAtual()).toBe('/entrar'));
    expect(contarChamadas(registro, 'POST', '/auth/logout')).toBe(1);
  });

  it('excluir conta pede confirmação antes de abrir o campo de senha', async () => {
    const registro = instalarApi(roteiroLogado());
    renderizarCasca({ rotas: rotasCasca, rota: '/conta' });
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir minha conta' }));
    const confirmacao = await screen.findByRole('alertdialog');
    expect(within(confirmacao).getByText('Excluir sua conta?')).toBeInTheDocument();
    fireEvent.click(within(confirmacao).getByRole('button', { name: 'Continuar' }));
    expect(await screen.findByRole('dialog', { name: 'Confirmar exclusão da conta' })).toBeInTheDocument();
    expect(contarChamadas(registro, 'POST', '/lgpd/exclusao')).toBe(0);
  });

  it('exclusão sem senha não envia nada e pede a senha', async () => {
    const registro = instalarApi(roteiroLogado());
    renderizarCasca({ rotas: rotasCasca, rota: '/conta' });
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir minha conta' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Continuar' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Confirmar exclusão da conta' });
    fireEvent.submit(within(dialogo).getByRole('button', { name: 'Excluir minha conta' }).closest('form') as HTMLFormElement);
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('Digite sua senha para confirmar.');
    expect(contarChamadas(registro, 'POST', '/lgpd/exclusao')).toBe(0);
  });

  it('senha incorreta (401): mostra o erro na janela e MANTÉM a sessão (não leva para /entrar)', async () => {
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, {
      'POST /lgpd/exclusao': { status: 401, corpo: { error: 'Não foi possível confirmar a exclusão.' } },
    }));
    renderizarCasca({ rotas: rotasComEntrada(), rota: '/conta' });
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir minha conta' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Continuar' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Confirmar exclusão da conta' });
    fireEvent.change(within(dialogo).getByLabelText('Senha atual'), { target: { value: 'senha-errada-123' } });
    fireEvent.submit(within(dialogo).getByLabelText('Senha atual').closest('form') as HTMLFormElement);
    // O 401 da exclusão significa "senha incorreta", não "sessão expirada": a pessoa continua
    // logada, na página da conta, com a janela aberta para tentar de novo.
    await waitFor(() => expect(within(dialogo).getByRole('alert')).toBeInTheDocument());
    expect(localAtual()).toBe('/conta');
    expect(screen.getByRole('dialog', { name: 'Confirmar exclusão da conta' })).toBeInTheDocument();
  });

  it('único dono (409) explica que é preciso transferir a titularidade ou encerrar a loja', async () => {
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, {
      'POST /lgpd/exclusao': { status: 409, corpo: { error: 'Erro de regra' } },
    }));
    renderizarCasca({ rotas: rotasCasca, rota: '/conta' });
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir minha conta' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Continuar' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Confirmar exclusão da conta' });
    fireEvent.change(within(dialogo).getByLabelText('Senha atual'), { target: { value: 'senha-forte-123' } });
    fireEvent.submit(within(dialogo).getByLabelText('Senha atual').closest('form') as HTMLFormElement);
    expect(await within(dialogo).findByText(/Transfira a titularidade para outro dono ou encerre a loja/)).toBeInTheDocument();
  });

  it('exclusão concluída envia a senha, limpa a sessão e volta para /entrar', async () => {
    const registro = instalarApi(roteiroLogado(USUARIO_DONO, undefined, {
      'POST /lgpd/exclusao': { status: 200, corpo: { ok: true } },
    }));
    renderizarCasca({ rotas: rotasComEntrada(), rota: '/conta' });
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir minha conta' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Continuar' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Confirmar exclusão da conta' });
    fireEvent.change(within(dialogo).getByLabelText('Senha atual'), { target: { value: 'senha-forte-123' } });
    await act(async () => {
      fireEvent.submit(within(dialogo).getByLabelText('Senha atual').closest('form') as HTMLFormElement);
    });
    await waitFor(() => expect(localAtual()).toBe('/entrar'));
    expect(ultimoCorpo(registro, 'POST', '/lgpd/exclusao')).toEqual({ senha: 'senha-forte-123' });
  });

  it('a senha digitada nunca vai para localStorage nem sessionStorage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, {
      'POST /lgpd/exclusao': { status: 500, corpo: {} },
    }));
    renderizarCasca({ rotas: rotasCasca, rota: '/conta' });
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir minha conta' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Continuar' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Confirmar exclusão da conta' });
    fireEvent.change(within(dialogo).getByLabelText('Senha atual'), { target: { value: 'senha-segredo-999' } });
    fireEvent.submit(within(dialogo).getByLabelText('Senha atual').closest('form') as HTMLFormElement);
    expect(await within(dialogo).findByText('Não foi possível excluir a conta agora. Tente novamente.')).toBeInTheDocument();
    const gravados = setItem.mock.calls.map((chamada) => String(chamada[1]));
    expect(gravados.some((valor) => valor.includes('senha-segredo-999'))).toBe(false);
    setItem.mockRestore();
  });
});

describe('Equipe', () => {
  beforeEach(() => prepararAmbiente());

  it('lista os membros com papel e situação em texto', async () => {
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, { 'GET /team': { status: 200, corpo: MEMBROS } }));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    expect(await screen.findByText('Bruno Lima')).toBeInTheDocument();
    expect(screen.getByText('Atendente · Ativo')).toBeInTheDocument();
    expect(screen.getByText('Dono · Ativo')).toBeInTheDocument();
  });

  it('só o dono vê a opção de gerente no formulário', async () => {
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, { 'GET /team': { status: 200, corpo: MEMBROS } }));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar pessoa' }));
    const select = await screen.findByLabelText('Função na loja');
    expect(within(select).getByRole('option', { name: 'Gerente' })).toBeInTheDocument();
  });

  it('gerente não vê a opção de gerente', async () => {
    const gerente = { ...USUARIO_DONO, id: 2, papel: 'manager' };
    instalarApi(roteiroLogado(gerente, undefined, { 'GET /team': { status: 200, corpo: MEMBROS } }));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar pessoa' }));
    const select = await screen.findByLabelText('Função na loja');
    expect(within(select).queryByRole('option', { name: 'Gerente' })).not.toBeInTheDocument();
    expect(within(select).getByRole('option', { name: 'Atendente' })).toBeInTheDocument();
  });

  it('cadastra um atendente e atualiza a lista', async () => {
    const registro = instalarApi(roteiroLogado(USUARIO_DONO, undefined, {
      'GET /team': { status: 200, corpo: MEMBROS },
      'POST /team': { status: 201, corpo: { user: { id: 9, nome: 'Carla', email: 'carla@loja.exemplo', papel: 'staff', ativo: true } } },
    }));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar pessoa' }));
    fireEvent.change(await screen.findByLabelText('Nome'), { target: { value: '  Carla  ' } });
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'carla@loja.exemplo' } });
    fireEvent.change(screen.getByLabelText('Senha inicial'), { target: { value: 'senha-inicial-10' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cadastrar pessoa' }));
    });
    await waitFor(() => expect(contarChamadas(registro, 'POST', '/team')).toBe(1));
    expect(ultimoCorpo(registro, 'POST', '/team')).toEqual({
      nome: 'Carla',
      email: 'carla@loja.exemplo',
      senha: 'senha-inicial-10',
      papel: 'staff',
    });
    await waitFor(() => expect(contarChamadas(registro, 'GET', '/team')).toBeGreaterThanOrEqual(2));
  });

  it('senha com menos de 10 caracteres bloqueia o envio com mensagem junto do campo', async () => {
    const registro = instalarApi(roteiroLogado(USUARIO_DONO, undefined, { 'GET /team': { status: 200, corpo: MEMBROS } }));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar pessoa' }));
    fireEvent.change(await screen.findByLabelText('Nome'), { target: { value: 'Carla' } });
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'carla@loja.exemplo' } });
    fireEvent.change(screen.getByLabelText('Senha inicial'), { target: { value: 'curta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar pessoa' }));
    expect(await screen.findByText('A senha precisa ter pelo menos 10 caracteres.')).toBeInTheDocument();
    expect(contarChamadas(registro, 'POST', '/team')).toBe(0);
  });

  it('e-mail já em uso (409) mostra mensagem clara', async () => {
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, {
      'GET /team': { status: 200, corpo: MEMBROS },
      'POST /team': { status: 409, corpo: { error: 'Não foi possível cadastrar com este e-mail.' } },
    }));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar pessoa' }));
    fireEvent.change(await screen.findByLabelText('Nome'), { target: { value: 'Carla' } });
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@loja.exemplo' } });
    fireEvent.change(screen.getByLabelText('Senha inicial'), { target: { value: 'senha-inicial-10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar pessoa' }));
    expect(await screen.findByText(/Verifique se ele já não está em uso/)).toBeInTheDocument();
  });

  it('permissão negada (403) no cadastro mostra mensagem própria', async () => {
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, {
      'GET /team': { status: 200, corpo: MEMBROS },
      'POST /team': { status: 403, corpo: { error: 'Permissão insuficiente' } },
    }));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    fireEvent.click(await screen.findByRole('button', { name: 'Adicionar pessoa' }));
    fireEvent.change(await screen.findByLabelText('Nome'), { target: { value: 'Carla' } });
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'carla@loja.exemplo' } });
    fireEvent.change(screen.getByLabelText('Senha inicial'), { target: { value: 'senha-inicial-10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar pessoa' }));
    expect(await screen.findByText('Você não tem permissão para cadastrar esta pessoa.')).toBeInTheDocument();
  });

  it('desativar pede confirmação; cancelar não envia nada', async () => {
    const registro = instalarApi(roteiroLogado(USUARIO_DONO, undefined, {
      'GET /team': { status: 200, corpo: MEMBROS },
      'PATCH /team/3': { status: 200, corpo: { user: { ...MEMBROS.users[1], ativo: false } } },
    }));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    fireEvent.click(await screen.findByRole('button', { name: 'Desativar acesso de Bruno Lima' }));
    const confirmacao = await screen.findByRole('alertdialog');
    expect(within(confirmacao).getByText('Desativar acesso?')).toBeInTheDocument();
    fireEvent.click(within(confirmacao).getByRole('button', { name: 'Cancelar' }));
    expect(contarChamadas(registro, 'PATCH', '/team/3')).toBe(0);
  });

  it('confirmar a desativação envia ativo=false e mostra a situação nova', async () => {
    const registro = instalarApi(roteiroLogado(USUARIO_DONO, undefined, {
      'GET /team': { status: 200, corpo: MEMBROS },
      'PATCH /team/3': { status: 200, corpo: { user: { ...MEMBROS.users[1], ativo: false } } },
    }));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    fireEvent.click(await screen.findByRole('button', { name: 'Desativar acesso de Bruno Lima' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sim, desativar' }));
    expect(await screen.findByText('Atendente · Desativado')).toBeInTheDocument();
    expect(ultimoCorpo(registro, 'PATCH', '/team/3')).toEqual({ ativo: false });
  });

  it('desativar com 409 mostra a explicação, sem o texto bruto do servidor', async () => {
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, {
      'GET /team': { status: 200, corpo: MEMBROS },
      'PATCH /team/3': { status: 409, corpo: { error: 'Não é possível desativar o último dono ativo da loja.' } },
    }));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    fireEvent.click(await screen.findByRole('button', { name: 'Desativar acesso de Bruno Lima' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sim, desativar' }));
    expect(await screen.findByText(/Não é possível desativar esta pessoa agora/)).toBeInTheDocument();
  });

  it('falha ao carregar mostra erro com "Tentar de novo" que recarrega a lista', async () => {
    const roteiro: Roteiro = roteiroLogado(USUARIO_DONO, undefined, { 'GET /team': { status: 500, corpo: {} } });
    instalarApi(roteiro);
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    expect(await screen.findByText('Não foi possível carregar a equipe.')).toBeInTheDocument();
    roteiro['GET /team'] = { status: 200, corpo: MEMBROS };
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Bruno Lima')).toBeInTheDocument();
  });

  it('lista vazia mostra mensagem de orientação', async () => {
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, { 'GET /team': { status: 200, corpo: { users: [] } } }));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    expect(await screen.findByText(/Nenhuma pessoa cadastrada ainda/)).toBeInTheDocument();
  });

  it('enquanto carrega, mostra o esqueleto da lista', async () => {
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, { 'GET /team': { pendente: true } }));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    await waitFor(() => expect(screen.getByRole('status', { name: 'Carregando conteúdo' })).toBeInTheDocument());
  });
});
