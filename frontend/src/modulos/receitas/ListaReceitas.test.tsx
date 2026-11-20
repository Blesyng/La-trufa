import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { itensDeMenu } from '../casca/menu';
import { USUARIO_ATENDENTE } from '../casca/auxiliaresTeste';
import {
  chamadasDe,
  paginaReceitas,
  PENDENTE,
  prepararTela,
  receitaResumo,
  sessaoLogada,
  ultimaChamadaDe,
  USUARIO_GERENTE,
  type Chamada,
  type Roteiro,
} from './auxiliaresTeste';
import type { ReceitaResumo } from './api';
import { rotas } from './rotas';
import { MSG_CUSTO_MUDOU, MSG_ERRO_LISTA, MSG_SUMIU } from './mensagens';

const esperarTitulo = () => screen.findByRole('heading', { name: 'Receitas', level: 1 });

/** Roteiro de lista: sessão logada e GET /receitas com os itens dados. */
function roteiroLista(itens: ReceitaResumo[], extra: Roteiro = {}): Roteiro {
  return { ...sessaoLogada(), 'GET /receitas': paginaReceitas(itens), ...extra };
}

describe('rota e menu de receitas', () => {
  it('a lista fica em /receitas, no grupo Produção, com rótulo Receitas e ordem 2', () => {
    const lista = rotas.find((r) => r.caminho === '/receitas');
    expect(lista?.menu).toMatchObject({ rotulo: 'Receitas', grupo: 'producao', ordem: 2 });
    expect(lista?.papeis).toBeUndefined();
  });

  it('o editor (nova e por id) não tem item de menu', () => {
    for (const caminho of ['/receitas/nova', '/receitas/:id']) {
      expect(rotas.find((r) => r.caminho === caminho)?.menu).toBeUndefined();
    }
  });

  it('o item de menu aparece para staff, owner e manager', () => {
    for (const papel of ['staff', 'owner', 'manager'] as const) {
      expect(itensDeMenu(rotas, papel).map((i) => i.rotulo)).toEqual(['Receitas']);
    }
  });
});

describe('lista: quatro estados', () => {
  it('carregando: mostra o esqueleto enquanto a lista não chega', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /receitas': () => PENDENTE });
    await waitFor(() => expect(screen.getByRole('status', { name: 'Carregando conteúdo' })).toBeInTheDocument());
  });

  it('vazio (dono): mensagem e o link Cadastrar a primeira receita', async () => {
    prepararTela(roteiroLista([]));
    await esperarTitulo();
    expect(await screen.findByText('Nenhuma receita cadastrada ainda.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cadastrar a primeira receita' })).toHaveAttribute('href', '/receitas/nova');
  });

  it('vazio (staff): mensagem sem convite para cadastrar', async () => {
    prepararTela({ ...sessaoLogada(USUARIO_ATENDENTE), 'GET /receitas': paginaReceitas([]) });
    await esperarTitulo();
    expect(await screen.findByText('Nenhuma receita cadastrada ainda.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Cadastrar a primeira receita' })).not.toBeInTheDocument();
    expect(screen.getByText('Peça ao dono ou ao gerente para cadastrar as receitas.')).toBeInTheDocument();
  });

  it('vazio com busca: informa que nada foi encontrado', async () => {
    prepararTela(roteiroLista([]));
    await esperarTitulo();
    await screen.findByText('Nenhuma receita cadastrada ainda.');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar pelo nome' }), { target: { value: 'xyz' } });
    expect(await screen.findByText('Nenhuma receita encontrada com estes filtros.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Cadastrar a primeira receita' })).not.toBeInTheDocument();
  });

  it('erro: mostra a mensagem e Tentar de novo refaz o pedido', async () => {
    let tentativas = 0;
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /receitas': () => {
        tentativas += 1;
        return tentativas === 1 ? { status: 500, corpo: { error: 'Erro interno' } } : paginaReceitas([receitaResumo()]);
      },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(MSG_ERRO_LISTA);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Trufa de Maracujá')).toBeInTheDocument();
    expect(chamadasDe(registro, 'GET', '/receitas')).toHaveLength(2);
  });

  it('sucesso: tabela no desktop com nome, rendimento e custo por unidade', async () => {
    prepararTela(roteiroLista([receitaResumo()]), { desktop: true });
    const tabela = await screen.findByRole('table', { name: 'Receitas cadastradas' });
    const linha = within(tabela).getByText('Trufa de Maracujá').closest('tr');
    expect(linha).not.toBeNull();
    expect(within(linha as HTMLElement).getByText('25 unidades')).toBeInTheDocument();
    expect(within(linha as HTMLElement).getByText('R$ 2,07')).toBeInTheDocument();
    expect(within(linha as HTMLElement).getByText('Ativa')).toBeInTheDocument();
  });

  it('sucesso no celular: cartões em vez de tabela', async () => {
    prepararTela(roteiroLista([receitaResumo()]), { desktop: false });
    expect(await screen.findByRole('heading', { name: 'Trufa de Maracujá', level: 2 })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByText('R$ 2,07')).toBeInTheDocument();
  });
});

describe('alerta custo mudou', () => {
  it('mostra o aviso com texto (não só cor) quando custo_mudou é verdadeiro', async () => {
    prepararTela(roteiroLista([receitaResumo({ custo_mudou: true })]), { desktop: true });
    await screen.findByText('Trufa de Maracujá');
    expect(screen.getByText(MSG_CUSTO_MUDOU)).toBeInTheDocument();
    expect(MSG_CUSTO_MUDOU).toBe('O preço de algum insumo mudou: revise o preço de venda');
  });

  it('não mostra o aviso quando custo_mudou é falso', async () => {
    prepararTela(roteiroLista([receitaResumo({ custo_mudou: false })]), { desktop: true });
    await screen.findByText('Trufa de Maracujá');
    expect(screen.queryByText(MSG_CUSTO_MUDOU)).not.toBeInTheDocument();
  });

  it('também aparece no cartão do celular', async () => {
    prepararTela(roteiroLista([receitaResumo({ custo_mudou: true })]), { desktop: false });
    await screen.findByRole('heading', { name: 'Trufa de Maracujá', level: 2 });
    expect(screen.getByText(MSG_CUSTO_MUDOU)).toBeInTheDocument();
  });

  it('receita sem custo salvo mostra traço em vez de R$', async () => {
    prepararTela(roteiroLista([receitaResumo({ custo_unitario_ultimo_centavos: null })]), { desktop: true });
    await screen.findByText('Trufa de Maracujá');
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});

describe('busca, ordenação e paginação', () => {
  it('pede a lista com page, limit, ordem, direção e incluir_inativos=false', async () => {
    const registro = prepararTela(roteiroLista([receitaResumo()]));
    await esperarTitulo();
    await waitFor(() => expect(chamadasDe(registro, 'GET', '/receitas')).toHaveLength(1));
    expect(chamadasDe(registro, 'GET', '/receitas')[0].params).toEqual({
      page: 1,
      limit: 20,
      ordem: 'nome',
      direcao: 'asc',
      incluir_inativos: 'false',
    });
  });

  it('a busca vai em params (q) depois do atraso, nunca na URL', async () => {
    const registro = prepararTela(roteiroLista([receitaResumo()]));
    await esperarTitulo();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar pelo nome' }), { target: { value: 'trufa' } });
    await waitFor(() => {
      const ultima = ultimaChamadaDe(registro, 'GET', '/receitas');
      expect(ultima?.params?.q).toBe('trufa');
    });
    expect(ultimaChamadaDe(registro, 'GET', '/receitas')?.url).toBe('/receitas');
  });

  it('Mostrar desativadas pede incluir_inativos=true', async () => {
    const registro = prepararTela(roteiroLista([receitaResumo()]));
    await esperarTitulo();
    await screen.findByText('Trufa de Maracujá');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mostrar desativadas' }));
    await waitFor(() => {
      expect(ultimaChamadaDe(registro, 'GET', '/receitas')?.params?.incluir_inativos).toBe('true');
    });
  });

  it('paginação: 45 receitas dão 3 páginas; Próxima pede a página 2', async () => {
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /receitas': (chamada: Chamada) => paginaReceitas([receitaResumo()], 45, Number(chamada.params?.page)),
    });
    await esperarTitulo();
    expect(await screen.findByText('Página 1 de 3 · 45 receitas')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET', '/receitas')?.params?.page).toBe(2));
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeEnabled();
  });

  it('página vazia mostra o botão para voltar à primeira página', async () => {
    prepararTela({
      ...sessaoLogada(),
      'GET /receitas': (chamada: Chamada) => (Number(chamada.params?.page) === 1
        ? paginaReceitas([receitaResumo()], 30, 1)
        : paginaReceitas([], 30, 2)),
    });
    await esperarTitulo();
    await screen.findByText('Página 1 de 2 · 30 receitas');
    fireEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(await screen.findByText('Nenhuma receita nesta página.')).toBeInTheDocument();
  });
});

describe('ações: duplicar e desativar', () => {
  it('duplicar chama POST /:id/duplicar, avisa com toast e recarrega a lista', async () => {
    const registro = prepararTela({
      ...roteiroLista([receitaResumo()]),
      'POST /receitas/7/duplicar': { status: 201, corpo: { id: 9, nome: 'Trufa de Maracujá (cópia)', rendimento_unidades: 25, ficha: null, itens: [], opcoes: [] } },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Duplicar Trufa de Maracujá' }));
    expect(await screen.findByText('Cópia criada: Trufa de Maracujá (cópia).')).toBeInTheDocument();
    await waitFor(() => expect(chamadasDe(registro, 'GET', '/receitas')).toHaveLength(2));
    expect(chamadasDe(registro, 'POST', '/receitas/7/duplicar')).toHaveLength(1);
  });

  it('duplicar com 404 avisa que a receita sumiu', async () => {
    prepararTela({
      ...roteiroLista([receitaResumo()]),
      'POST /receitas/7/duplicar': { status: 404, corpo: { error: 'Receita não encontrada' } },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Duplicar Trufa de Maracujá' }));
    expect(await screen.findByText(MSG_SUMIU)).toBeInTheDocument();
  });

  it('desativar pede confirmação; Cancelar não chama a API', async () => {
    const registro = prepararTela({
      ...roteiroLista([receitaResumo()]),
      'DELETE /receitas/7': { status: 200, corpo: { id: 7, ativo: false } },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Desativar Trufa de Maracujá' }));
    const dialogo = await screen.findByRole('alertdialog');
    expect(within(dialogo).getByText('Desativar receita?')).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(chamadasDe(registro, 'DELETE', '/receitas/7')).toHaveLength(0);
  });

  it('desativar confirmado chama DELETE /:id e avisa com toast', async () => {
    const registro = prepararTela({
      ...roteiroLista([receitaResumo()]),
      'DELETE /receitas/7': { status: 200, corpo: { id: 7, ativo: false } },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Desativar Trufa de Maracujá' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sim, desativar' }));
    expect(await screen.findByText('Trufa de Maracujá desativada.')).toBeInTheDocument();
    expect(chamadasDe(registro, 'DELETE', '/receitas/7')).toHaveLength(1);
  });

  it('receita desativada não mostra Duplicar nem Desativar', async () => {
    prepararTela(roteiroLista([receitaResumo({ ativo: false })]), { desktop: true });
    await screen.findByText('Trufa de Maracujá');
    expect(screen.getByText('Desativada')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Duplicar Trufa de Maracujá' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Desativar Trufa de Maracujá' })).not.toBeInTheDocument();
  });
});

describe('permissões: staff só consulta', () => {
  it('staff não vê Nova receita, Duplicar nem Desativar; vê Ver', async () => {
    prepararTela({ ...sessaoLogada(USUARIO_ATENDENTE), 'GET /receitas': paginaReceitas([receitaResumo()]) }, { desktop: true });
    await screen.findByText('Trufa de Maracujá');
    expect(screen.queryByRole('link', { name: 'Nova receita' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Duplicar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Desativar/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver Trufa de Maracujá' })).toHaveAttribute('href', '/receitas/7');
  });

  it('gerente vê Nova receita e as ações de escrita', async () => {
    prepararTela({ ...sessaoLogada(USUARIO_GERENTE), 'GET /receitas': paginaReceitas([receitaResumo()]) }, { desktop: true });
    await screen.findByText('Trufa de Maracujá');
    expect(screen.getByRole('link', { name: 'Nova receita' })).toHaveAttribute('href', '/receitas/nova');
    expect(screen.getByRole('button', { name: 'Duplicar Trufa de Maracujá' })).toBeInTheDocument();
  });
});
