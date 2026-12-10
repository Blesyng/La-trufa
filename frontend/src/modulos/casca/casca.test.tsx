import { lazy, useEffect } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { api } from '../../services/apiClient';
import { rotas as rotasCasca } from './rotas';
import {
  instalarApi,
  prepararAmbiente,
  renderizarCasca,
  roteiroLogado,
  rotaComMenu,
  rotaFalsa,
  USUARIO_ATENDENTE,
  USUARIO_DONO,
  PLANO_GRATIS,
} from './auxiliaresTeste';

// Integração da casca: rotas protegidas, papéis, plano, menu, layout e acessibilidade.

const ROTULO_ENTRADA = 'TELA DE ENTRADA';
const rotaEntrada = rotaFalsa('/entrar', ROTULO_ENTRADA, { publica: true, semCasca: true });

const localAtual = () => screen.getByTestId('local').getAttribute('data-caminho');
const menuPrincipal = () => screen.getByRole('navigation', { name: 'Menu principal' });
const navInferior = () => screen.getByRole('navigation', { name: 'Navegação inferior' });

describe('rotas protegidas e entrada', () => {
  beforeEach(() => prepararAmbiente());

  it('sem sessão, rota protegida redireciona para /entrar e guarda o caminho de origem', async () => {
    instalarApi({ 'GET /auth/session': { status: 401 } });
    renderizarCasca({
      rotas: [rotaEntrada, rotaFalsa('/insumos', 'PAGINA INSUMOS', { menu: undefined })],
      rota: '/insumos',
    });
    expect(await screen.findByText(ROTULO_ENTRADA)).toBeInTheDocument();
    expect(localAtual()).toBe('/entrar');
    expect(screen.getByTestId('local').getAttribute('data-from')).toBe('/insumos');
    expect(screen.queryByText('PAGINA INSUMOS')).not.toBeInTheDocument();
  });

  it('enquanto a sessão carrega, mostra o esqueleto e nunca a tela de login', async () => {
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, { 'GET /auth/session': { pendente: true } }));
    renderizarCasca({ rotas: [rotaEntrada, rotaFalsa('/insumos', 'PAGINA INSUMOS')], rota: '/insumos' });
    expect(await screen.findByRole('status', { name: 'Carregando' })).toBeInTheDocument();
    expect(screen.queryByText(ROTULO_ENTRADA)).not.toBeInTheDocument();
    expect(localAtual()).toBe('/insumos');
  });

  it('usuário logado que abre /entrar é levado para o início (ou para o from seguro)', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: [rotaEntrada, ...rotasCasca], rota: '/entrar' });
    expect(await screen.findByRole('heading', { name: 'Olá, Ana!' })).toBeInTheDocument();
    expect(localAtual()).toBe('/');
    expect(screen.queryByText(ROTULO_ENTRADA)).not.toBeInTheDocument();
  });

  it('from inseguro (URL externa) é ignorado e volta para o início', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({
      rotas: [rotaEntrada, ...rotasCasca],
      rota: { pathname: '/entrar', state: { from: '//evil.exemplo' } },
    });
    expect(await screen.findByRole('heading', { name: 'Olá, Ana!' })).toBeInTheDocument();
    expect(localAtual()).toBe('/');
  });

  it('rota pública renderiza fora do layout (sem menu nem skip link)', async () => {
    instalarApi({});
    renderizarCasca({ rotas: [rotaFalsa('/vitrine', 'VITRINE', { publica: true })], rota: '/vitrine' });
    expect(await screen.findByText('VITRINE')).toBeInTheDocument();
    expect(screen.queryByText('Ir para o conteúdo')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Menu principal' })).not.toBeInTheDocument();
  });

  it('rota semCasca renderiza fora do layout mesmo com sessão', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: [rotaFalsa('/relatorio-impresso', 'IMPRESSO', { semCasca: true })], rota: '/relatorio-impresso' });
    expect(await screen.findByText('IMPRESSO')).toBeInTheDocument();
    expect(screen.queryByText('Ir para o conteúdo')).not.toBeInTheDocument();
  });

  it('caminho inexistente mostra a página 404 com link para o início', async () => {
    instalarApi({});
    renderizarCasca({ rotas: [rotaEntrada], rota: '/nao-existe' });
    expect(await screen.findByRole('heading', { name: 'Página não encontrada' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ir para o início' })).toHaveAttribute('href', '/');
  });
});

describe('permissões por papel', () => {
  beforeEach(() => prepararAmbiente());

  it('atendente que abre /equipe vê "Você não tem acesso" (sem redirecionar em silêncio)', async () => {
    instalarApi(roteiroLogado(USUARIO_ATENDENTE));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    expect(await screen.findByRole('heading', { name: 'Você não tem acesso a esta página' })).toBeInTheDocument();
    expect(localAtual()).toBe('/equipe');
  });

  it('o item de menu de uma rota sem permissão não aparece para o atendente', async () => {
    instalarApi(roteiroLogado(USUARIO_ATENDENTE));
    renderizarCasca({ rotas: rotasCasca, rota: '/' });
    await screen.findByRole('heading', { name: 'Olá, Bruno!' });
    expect(within(menuPrincipal()).queryByRole('link', { name: 'Equipe' })).not.toBeInTheDocument();
    expect(within(menuPrincipal()).getByRole('link', { name: 'Minha conta' })).toBeInTheDocument();
  });

  it('Equipe fica escondida do menu (v1.2), mas a rota continua abrindo para o dono', async () => {
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, { 'GET /team': { status: 200, corpo: { users: [] } } }));
    renderizarCasca({ rotas: rotasCasca, rota: '/equipe' });
    expect(await screen.findByRole('heading', { name: 'Equipe' })).toBeInTheDocument();
    expect(within(menuPrincipal()).queryByRole('link', { name: 'Equipe' })).not.toBeInTheDocument();
  });
});

describe('bloqueio por plano', () => {
  beforeEach(() => prepararAmbiente());

  it('recurso ausente no plano mostra RecursoBloqueado com o plano atual', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: [rotaFalsa('/pdv', 'PDV', { recurso: 'pdv' })], rota: '/pdv' });
    expect(await screen.findByRole('heading', { name: 'Ponto de venda (PDV) não está no seu plano' })).toBeInTheDocument();
    expect(screen.getByText(PLANO_GRATIS.nome, { selector: 'strong' })).toBeInTheDocument();
    expect(screen.queryByText('PDV')).not.toBeInTheDocument();
  });

  it('"Ver planos" abre a lista com o preço vindo da API e marca o plano atual', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: [rotaFalsa('/pdv', 'PDV', { recurso: 'pdv' })], rota: '/pdv' });
    fireEvent.click(await screen.findByRole('button', { name: 'Ver planos' }));
    const dialogo = await screen.findByRole('dialog', { name: 'Escolha um plano' });
    expect(await within(dialogo).findByText(/49,90/)).toBeInTheDocument();
    expect(within(dialogo).getByText('Seu plano atual')).toBeInTheDocument();
    expect(within(dialogo).getByRole('heading', { name: 'Grátis' })).toBeInTheDocument();
    // "Grátis" aparece também como preço do plano gratuito (zero centavos).
    expect(within(dialogo).getAllByText('Grátis')).toHaveLength(2);
  });

  it('resposta 402 de qualquer chamada abre o modal de planos com o recurso pedido', async () => {
    function Disparador() {
      useEffect(() => {
        void api.get('/receitas/extra').catch(() => undefined);
      }, []);
      return <p>DISPARADOR</p>;
    }
    instalarApi(roteiroLogado(USUARIO_DONO, undefined, {
      'GET /receitas/extra': { status: 402, corpo: { error: 'Recurso indisponível', recurso: 'loja_online' } },
    }));
    renderizarCasca({ rotas: [{ caminho: '/acao', elemento: lazy(async () => ({ default: Disparador })) }], rota: '/acao' });
    const dialogo = await screen.findByRole('dialog', { name: 'Escolha um plano' });
    expect(within(dialogo).getByText(/Para usar loja online/)).toBeInTheDocument();
  });
});

describe('faixa de teste grátis (escondida na v1.2)', () => {
  beforeEach(() => prepararAmbiente());

  it('não mostra a faixa nem em teste em andamento nem em teste encerrado', async () => {
    instalarApi(roteiroLogado(USUARIO_DONO, { plano: PLANO_GRATIS, situacao: 'trial', trial_ate: '2026-12-04T15:00:00.000Z' }));
    renderizarCasca({ rotas: rotasCasca, rota: '/' });
    await screen.findByRole('heading', { name: 'Olá, Ana!' });
    expect(screen.queryByText(/Teste grátis/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Seu teste grátis terminou/)).not.toBeInTheDocument();
  });
});

describe('menu, navegação e acessibilidade', () => {
  beforeEach(() => prepararAmbiente());

  it('menu lateral agrupado na ordem principal, dia a dia, produção e custos, conta', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({
      rotas: [
        rotaComMenu('/conta', 'Minha conta', 'conta', 2),
        rotaComMenu('/vendas', 'Vendas', 'vendas', 1),
        rotaComMenu('/insumos', 'Insumos', 'producao', 1),
        rotaComMenu('/', 'Início', 'principal', 0),
      ],
      rota: '/',
    });
    await screen.findByText('PAGINA Início');
    const texto = menuPrincipal().textContent ?? '';
    const posicoes = ['Principal', 'Início', 'Dia a dia', 'Vendas', 'Produção e custos', 'Insumos', 'Conta', 'Minha conta'].map((t) => texto.indexOf(t));
    expect(posicoes.every((p) => p >= 0)).toBe(true);
    expect([...posicoes].sort((a, b) => a - b)).toEqual(posicoes);
  });

  it('o item da rota atual tem aria-current="page"', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: rotasCasca, rota: '/conta' });
    await screen.findByRole('heading', { name: 'Minha conta' });
    expect(within(menuPrincipal()).getByRole('link', { name: 'Minha conta' })).toHaveAttribute('aria-current', 'page');
    expect(within(menuPrincipal()).getByRole('link', { name: 'Início' })).not.toHaveAttribute('aria-current');
  });

  it('o skip link "Ir para o conteúdo" é o primeiro elemento focável', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: rotasCasca, rota: '/' });
    await screen.findByRole('heading', { name: 'Olá, Ana!' });
    const primeiro = document.querySelector<HTMLElement>('a[href], button, input, select, textarea');
    expect(primeiro).toHaveTextContent('Ir para o conteúdo');
    expect(primeiro).toHaveAttribute('href', '#conteudo');
  });

  it('o skip link leva o foco para <main> com aria-label', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: rotasCasca, rota: '/' });
    await screen.findByRole('heading', { name: 'Olá, Ana!' });
    fireEvent.click(screen.getByText('Ir para o conteúdo'));
    const principal = screen.getByRole('main', { name: 'Conteúdo principal' });
    expect(principal).toHaveFocus();
  });

  it('celular: barra com os slots que existem + "Mais"; o resto vai para a folha', async () => {
    instalarApi(roteiroLogado());
    const rotas = [
      rotaComMenu('/', 'Início', 'principal', 0),
      rotaComMenu('/vender', 'Vender', 'vendas', 1),
      rotaComMenu('/receitas', 'Receitas', 'producao', 2),
      rotaComMenu('/insumos', 'Insumos', 'producao', 1),
      rotaComMenu('/relatorios', 'Relatórios', 'vendas', 5),
      rotaComMenu('/equipe', 'Equipe', 'conta', 1),
    ];
    renderizarCasca({ rotas, rota: '/' });
    await screen.findByText('PAGINA Início');
    const barra = navInferior();
    // /financeiro e /fidelidade-painel não existem aqui, então só Início e Vender aparecem como links.
    expect(within(barra).getAllByRole('link').map((l) => l.textContent)).toEqual(['Início', 'Vender']);
    fireEvent.click(within(barra).getByRole('button', { name: 'Mais' }));
    const folha = await screen.findByRole('dialog', { name: 'Mais opções' });
    expect(within(folha).getByRole('link', { name: 'Insumos' })).toBeInTheDocument();
    expect(within(folha).getByRole('link', { name: 'Relatórios' })).toBeInTheDocument();
    expect(within(folha).queryByRole('link', { name: 'Equipe' })).not.toBeInTheDocument();
    expect(within(folha).getByRole('link', { name: 'Receitas' })).toBeInTheDocument();
    expect(within(folha).queryByRole('link', { name: 'Vender' })).not.toBeInTheDocument();
    expect(within(folha).getByText('Dia a dia')).toBeInTheDocument();
    expect(within(folha).getByText('Produção e custos')).toBeInTheDocument();
    // Tema e Sair vivem só em Minha conta.
    expect(within(folha).queryByRole('button', { name: 'Sair' })).not.toBeInTheDocument();
  });

  it('sem o botão ☰ no cabeçalho; logo grande só no Início e cabeçalho compacto com título nas demais', async () => {
    instalarApi(roteiroLogado());
    const { unmount } = renderizarCasca({ rotas: rotasCasca, rota: '/' });
    await screen.findByRole('heading', { name: 'Olá, Ana!' });
    expect(screen.queryByRole('button', { name: 'Abrir menu' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /La Truffa Doces, ir para o início/ }).length).toBeGreaterThan(0);
    unmount();

    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: rotasCasca, rota: '/conta' });
    await screen.findByRole('heading', { name: 'Minha conta' });
    expect(screen.queryByRole('link', { name: /La Truffa Doces, ir para o início/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('titulo-cabecalho')).toHaveTextContent('Doces da Ana');
    expect(screen.getAllByText('Minha conta', { selector: 'h1' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Voltar' })).not.toBeInTheDocument();
  });

  it('a página principal tem <main> com rótulo único', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: rotasCasca, rota: '/' });
    await screen.findByRole('heading', { name: 'Olá, Ana!' });
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('main', { name: 'Conteúdo principal' })).toBeInTheDocument();
  });
});

describe('cabeçalho, tema e sessão (tema e Sair ficam em Minha conta)', () => {
  beforeEach(() => prepararAmbiente());

  it('alterna o tema em Minha conta e grava só a preferência de tema', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: rotasCasca, rota: '/conta' });
    await screen.findByRole('heading', { name: 'Minha conta' });
    expect(screen.queryByRole('button', { name: 'Usar tema escuro' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Escuro' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    const chaves = setItem.mock.calls.map(([chave]) => chave);
    expect(chaves).toEqual(['ladoces_theme']);
    expect(chaves.join(' ')).not.toMatch(/token|senha|session/i);
    setItem.mockRestore();
  });

  it('mostra o nome da loja no cabeçalho', async () => {
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: rotasCasca, rota: '/' });
    expect(await screen.findByText('Doces da Ana')).toBeInTheDocument();
  });

  it('Minha conta: "Sair da conta" encerra a sessão no servidor e leva para /entrar', async () => {
    const roteiro = roteiroLogado(USUARIO_DONO, undefined, {
      'POST /auth/logout': { status: 200, corpo: { ok: true } },
      'GET /auth/session': { status: 200, corpo: { user: USUARIO_DONO } },
    });
    instalarApi(roteiro);
    renderizarCasca({ rotas: [rotaEntrada, ...rotasCasca], rota: '/conta' });
    await screen.findByRole('heading', { name: 'Minha conta' });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sair da conta' }));
    });
    await waitFor(() => expect(localAtual()).toBe('/entrar'));
    expect(await screen.findByText(ROTULO_ENTRADA)).toBeInTheDocument();
  });

  it('nenhuma chamada grava token em sessionStorage e localStorage fica só com o tema', async () => {
    const sessionSet = vi.spyOn(Storage.prototype, 'setItem');
    instalarApi(roteiroLogado());
    renderizarCasca({ rotas: rotasCasca, rota: '/' });
    await screen.findByRole('heading', { name: 'Olá, Ana!' });
    const usados = sessionSet.mock.instances.map((s) => (s === window.sessionStorage ? 'session' : 'local'));
    expect(usados).not.toContain('session');
    expect(window.sessionStorage.length).toBe(0);
    sessionSet.mockRestore();
  });
});
