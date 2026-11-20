import { describe, it, expect, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { itensDeMenu } from '../casca/menu';
import { USUARIO_ATENDENTE } from '../casca/auxiliaresTeste';
import { EXPLICACAO_EM_USO } from './mensagens';
import {
  USUARIO_GERENTE,
  chamadasDe,
  definirDesktop,
  insumo,
  instalarApi,
  paginaDe,
  prepararTela,
  rotasInsumos,
  sessaoLogada,
  ultimaChamadaDe,
  type Chamada,
  type Roteiro,
} from './auxiliaresTeste';
import { renderizarCasca, prepararAmbiente } from '../casca/auxiliaresTeste';

const esperarTela = () => screen.findByRole('heading', { name: 'Insumos', level: 1 });

describe('rota e menu de insumos', () => {
  it('a rota fica em /insumos, no grupo Produção, com rótulo Insumos e ordem 1', () => {
    expect(rotasInsumos).toHaveLength(1);
    expect(rotasInsumos[0].caminho).toBe('/insumos');
    expect(rotasInsumos[0].menu).toMatchObject({ rotulo: 'Insumos', grupo: 'producao', ordem: 1 });
    expect(rotasInsumos[0].papeis).toBeUndefined();
  });

  it('o item de menu aparece para staff, owner e manager', () => {
    for (const papel of ['staff', 'owner', 'manager'] as const) {
      const itens = itensDeMenu(rotasInsumos, papel);
      expect(itens.map((i) => i.rotulo)).toEqual(['Insumos']);
    }
  });
});

describe('lista: quatro estados', () => {
  beforeEach(() => prepararAmbiente());

  it('carregando: mostra o esqueleto enquanto a lista não chega', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': () => new Promise(() => {}) }, false);
    await waitFor(() => expect(screen.getByRole('status', { name: 'Carregando conteúdo' })).toBeInTheDocument());
  });

  it('vazio (dono): mensagem e o botão Cadastrar o primeiro insumo', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([]) });
    await esperarTela();
    expect(await screen.findByText('Nenhum insumo cadastrado ainda.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cadastrar o primeiro insumo' })).toBeInTheDocument();
  });

  it('vazio (staff): mensagem, sem botão de cadastrar', async () => {
    prepararTela({ ...sessaoLogada(USUARIO_ATENDENTE), 'GET /insumos': paginaDe([]) });
    await esperarTela();
    expect(await screen.findByText('Nenhum insumo cadastrado ainda.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cadastrar o primeiro insumo' })).not.toBeInTheDocument();
    expect(screen.getByText('Peça ao dono ou ao gerente para cadastrar os insumos.')).toBeInTheDocument();
  });

  it('vazio com busca: informa que nada foi encontrado, sem convite para cadastrar', async () => {
    const registro = prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([]) });
    await esperarTela();
    await screen.findByText('Nenhum insumo cadastrado ainda.');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar pelo nome' }), { target: { value: 'xyz' } });
    expect(await screen.findByText('Nenhum insumo encontrado com estes filtros.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cadastrar o primeiro insumo' })).not.toBeInTheDocument();
    await waitFor(() => expect(chamadasDe(registro, 'GET').some((c) => c.params?.q === 'xyz')).toBe(true));
  });

  it('erro: mostra a mensagem e Tentar de novo refaz o pedido', async () => {
    let tentativas = 0;
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /insumos': () => {
        tentativas += 1;
        return tentativas === 1 ? { status: 500, corpo: { error: 'Erro interno' } } : paginaDe([insumo()]);
      },
    });
    await esperarTela();
    expect(await screen.findByText('Não foi possível carregar os insumos.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('heading', { name: 'Farinha de trigo' })).toBeInTheDocument();
    expect(chamadasDe(registro, 'GET')).toHaveLength(2);
  });

  it('sucesso no celular: cartões com nome, embalagem, preço, custo, estoque e status', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()]) });
    await esperarTela();
    const cartao = (await screen.findByRole('heading', { name: 'Farinha de trigo' })).closest('li') as HTMLElement;
    expect(within(cartao).getByText('1,5 kg')).toBeInTheDocument();
    expect(within(cartao).getByText('R$ 12,50')).toBeInTheDocument();
    expect(within(cartao).getByText('R$ 0,0083 por g')).toBeInTheDocument();
    expect(within(cartao).getByText('500 g')).toBeInTheDocument();
    expect(within(cartao).getByText('Ativo')).toBeInTheDocument();
  });

  it('sucesso no desktop: tabela com cabeçalhos e uma linha por insumo', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()]) }, true);
    await esperarTela();
    const tabela = await screen.findByRole('table', { name: 'Insumos cadastrados' });
    expect(within(tabela).getByRole('columnheader', { name: 'Preço da embalagem' })).toBeInTheDocument();
    expect(within(tabela).getByRole('columnheader', { name: 'Custo por unidade' })).toBeInTheDocument();
    const linha = within(tabela).getByRole('rowheader', { name: 'Farinha de trigo' }).closest('tr') as HTMLElement;
    expect(within(linha).getByText('R$ 0,0083 por g')).toBeInTheDocument();
    expect(within(linha).getByText('1,5 kg')).toBeInTheDocument();
  });
});

describe('conversão de exibição do custo por unidade base', () => {
  beforeEach(() => prepararAmbiente());

  it('0.8333 centavos por g vira R$ 0,0083 por g', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo({ custo_por_unidade_base: '0.8333' })]) });
    expect(await screen.findByText('R$ 0,0083 por g')).toBeInTheDocument();
  });

  it('12.5000 centavos por g vira R$ 0,1250 por g', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo({ custo_por_unidade_base: '12.5000' })]) });
    expect(await screen.findByText('R$ 0,1250 por g')).toBeInTheDocument();
  });

  it('mostra a unidade base do insumo (ml e un)', async () => {
    prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([
        insumo({ id: 2, nome: 'Leite', unidade_base: 'ml', custo_por_unidade_base: '1.0000', tamanho_embalagem_base: 2000 }),
        insumo({ id: 3, nome: 'Ovo', unidade_base: 'un', custo_por_unidade_base: '250.0000', tamanho_embalagem_base: 12 }),
      ]),
    });
    expect(await screen.findByText('R$ 0,0100 por ml')).toBeInTheDocument();
    expect(screen.getByText('R$ 2,5000 por un')).toBeInTheDocument();
  });
});

describe('lista: alérgenos, estoque e status', () => {
  beforeEach(() => prepararAmbiente());

  it('alérgenos aparecem como texto (chips com nome), não só por cor', async () => {
    prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([insumo({ alergenos: ['leite', 'gluten'] })]),
    });
    const lista = await screen.findByRole('list', { name: 'Alérgenos' });
    expect(within(lista).getByText('Leite')).toBeInTheDocument();
    expect(within(lista).getByText('Glúten')).toBeInTheDocument();
  });

  it('sem alérgeno: diz Nenhum em texto', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo({ alergenos: [] })]) });
    expect(await screen.findByText('Nenhum')).toBeInTheDocument();
  });

  it('estoque mínimo zero mostra Não definido', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo({ estoque_minimo_base: 0 })]) });
    expect(await screen.findByText('Não definido')).toBeInTheDocument();
  });

  it('status em texto: Ativo e Desativado', async () => {
    prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([insumo(), insumo({ id: 2, nome: 'Sal', ativo: false })]),
    });
    expect(await screen.findByText('Ativo')).toBeInTheDocument();
    expect(screen.getByText('Desativado')).toBeInTheDocument();
  });
});

describe('busca, ordenação e paginação', () => {
  beforeEach(() => prepararAmbiente());

  it('busca com debounce: duas letras rápidas geram um só pedido, com o texto final', async () => {
    const registro = prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()]) });
    await esperarTela();
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    const campo = screen.getByRole('searchbox', { name: 'Buscar pelo nome' });
    fireEvent.change(campo, { target: { value: 'f' } });
    fireEvent.change(campo, { target: { value: 'fa' } });
    await waitFor(() => expect(chamadasDe(registro, 'GET').some((c) => c.params?.q === 'fa')).toBe(true));
    expect(chamadasDe(registro, 'GET').some((c) => c.params?.q === 'f')).toBe(false);
    expect(chamadasDe(registro, 'GET').filter((c) => c.params?.q === 'fa')).toHaveLength(1);
  });

  it('busca vazia não envia o parâmetro q', async () => {
    const registro = prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()]) });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    const params = ultimaChamadaDe(registro, 'GET')?.params;
    expect(params).toEqual({ page: 1, limit: 20, ordem: 'nome', direcao: 'asc', incluir_inativos: 'false' });
  });

  it('ordenação por preço decrescente envia ordem=preco e direcao=desc e volta à página 1', async () => {
    const registro = prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()], 45) });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    fireEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET')?.params?.page).toBe(2));

    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'preco' } });
    fireEvent.change(screen.getByLabelText('Sentido'), { target: { value: 'desc' } });
    await waitFor(() => {
      const params = ultimaChamadaDe(registro, 'GET')?.params;
      expect(params).toMatchObject({ ordem: 'preco', direcao: 'desc', page: 1 });
    });
  });

  it('ordenação por última alteração envia ordem=atualizado', async () => {
    const registro = prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()]) });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'atualizado' } });
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET')?.params?.ordem).toBe('atualizado'));
  });

  it('paginação: Próxima envia page=2, Anterior volta a 1 e fica desabilitado na primeira', async () => {
    const registro = prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()], 45) });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    expect(screen.getByText('Página 1 de 3 · 45 insumos')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET')?.params?.page).toBe(2));
    await screen.findByText('Página 2 de 3 · 45 insumos');
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET')?.params?.page).toBe(1));
  });

  it('paginação: na última página, Próxima fica desabilitado', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()], 1) });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    expect(screen.getByRole('button', { name: 'Próxima' })).toBeDisabled();
    expect(screen.getByText('Página 1 de 1 · 1 insumo')).toBeInTheDocument();
  });

  it('mostrar inativos envia incluir_inativos=true e volta à página 1', async () => {
    const registro = prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()], 45) });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Mostrar inativos' }));
    await waitFor(() => {
      expect(ultimaChamadaDe(registro, 'GET')?.params).toMatchObject({ incluir_inativos: 'true', page: 1 });
    });
  });

  it('a busca envia o texto só pelos params do axios (sem concatenar na URL)', async () => {
    const registro = prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()]) });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar pelo nome' }), { target: { value: 'a&b=c' } });
    await waitFor(() => expect(chamadasDe(registro, 'GET').some((c) => c.params?.q === 'a&b=c')).toBe(true));
    expect(chamadasDe(registro, 'GET').every((c) => !c.url.includes('q='))).toBe(true);
  });
});

describe('permissões', () => {
  beforeEach(() => prepararAmbiente());

  it('staff lê a lista, sem Novo insumo, Editar nem Desativar', async () => {
    prepararTela({ ...sessaoLogada(USUARIO_ATENDENTE), 'GET /insumos': paginaDe([insumo()]) }, true);
    await esperarTela();
    await screen.findByRole('rowheader', { name: 'Farinha de trigo' });
    expect(screen.queryByRole('button', { name: 'Novo insumo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar Farinha de trigo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Desativar Farinha de trigo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Ações' })).not.toBeInTheDocument();
  });

  it('staff também não vê ações nos cartões', async () => {
    prepararTela({ ...sessaoLogada(USUARIO_ATENDENTE), 'GET /insumos': paginaDe([insumo()]) });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    expect(screen.queryByRole('button', { name: 'Editar Farinha de trigo' })).not.toBeInTheDocument();
  });

  it('dono vê Novo insumo, Editar e Desativar', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()]) });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    expect(screen.getByRole('button', { name: 'Novo insumo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar Farinha de trigo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desativar Farinha de trigo' })).toBeInTheDocument();
  });

  it('gerente também escreve', async () => {
    prepararTela({ ...sessaoLogada(USUARIO_GERENTE), 'GET /insumos': paginaDe([insumo()]) });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    expect(screen.getByRole('button', { name: 'Novo insumo' })).toBeInTheDocument();
  });
});

describe('desativar e reativar', () => {
  beforeEach(() => prepararAmbiente());

  it('desativar pede confirmação de perigo, envia {ativo: false} e atualiza a lista', async () => {
    const roteiro: Roteiro = {
      ...sessaoLogada(),
      'GET /insumos': paginaDe([insumo()]),
      'PATCH /insumos/1': { status: 200, corpo: insumo({ ativo: false }) },
    };
    const registro = prepararTela(roteiro);
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    fireEvent.click(screen.getByRole('button', { name: 'Desativar Farinha de trigo' }));
    const dialogo = await screen.findByRole('alertdialog');
    expect(within(dialogo).getByText('Desativar insumo?')).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sim, desativar' }));

    await waitFor(() => expect(chamadasDe(registro, 'PATCH', '/insumos/1')).toHaveLength(1));
    expect(chamadasDe(registro, 'PATCH', '/insumos/1')[0].corpo).toEqual({ ativo: false });
    await waitFor(() => expect(chamadasDe(registro, 'GET').length).toBeGreaterThanOrEqual(2));
    expect(await screen.findByText('Farinha de trigo desativado.')).toBeInTheDocument();
  });

  it('cancelar a confirmação não envia nada', async () => {
    const registro = prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()]) });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    fireEvent.click(screen.getByRole('button', { name: 'Desativar Farinha de trigo' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(chamadasDe(registro, 'PATCH', '/insumos/1')).toHaveLength(0);
  });

  it('reativar envia {ativo: true}', async () => {
    const roteiro: Roteiro = {
      ...sessaoLogada(),
      'GET /insumos': paginaDe([insumo({ ativo: false })], 1),
      'PATCH /insumos/1': { status: 200, corpo: insumo() },
    };
    const registro = prepararTela(roteiro);
    fireEvent.click(await screen.findByRole('button', { name: 'Reativar Farinha de trigo' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sim, reativar' }));
    await waitFor(() => expect(chamadasDe(registro, 'PATCH', '/insumos/1')).toHaveLength(1));
    expect(chamadasDe(registro, 'PATCH', '/insumos/1')[0].corpo).toEqual({ ativo: true });
  });

  it('409 de uso mostra Insumo em uso com a explicação clara', async () => {
    prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([insumo()]),
      'PATCH /insumos/1': { status: 409, corpo: { error: 'Insumo em uso e não pode ser removido.' } },
    });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    fireEvent.click(screen.getByRole('button', { name: 'Desativar Farinha de trigo' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sim, desativar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Insumo em uso e não pode ser removido.');
    expect(screen.getByText(new RegExp(EXPLICACAO_EM_USO.slice(0, 40)))).toBeInTheDocument();
  });

  it('o aviso de uso pode ser fechado', async () => {
    prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([insumo()]),
      'PATCH /insumos/1': { status: 409, corpo: { error: 'Insumo em uso e não pode ser removido.' } },
    });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    fireEvent.click(screen.getByRole('button', { name: 'Desativar Farinha de trigo' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sim, desativar' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Entendi' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('403 na desativação mostra a mensagem da tela', async () => {
    prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([insumo()]),
      'PATCH /insumos/1': { status: 403, corpo: { error: 'Permissão insuficiente' } },
    });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    fireEvent.click(screen.getByRole('button', { name: 'Desativar Farinha de trigo' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sim, desativar' }));
    expect(await screen.findByText('Você não tem permissão para alterar insumos.')).toBeInTheDocument();
  });
});

describe('janela de criar e editar pela lista', () => {
  beforeEach(() => prepararAmbiente());

  it('Novo insumo abre a janela com o foco no primeiro campo; Esc fecha e devolve o foco ao botão', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()]) });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    const botao = screen.getByRole('button', { name: 'Novo insumo' });
    botao.focus();
    fireEvent.click(botao);
    expect(await screen.findByRole('dialog', { name: 'Novo insumo' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nome do insumo')).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(botao).toHaveFocus();
  });

  it('Editar abre a janela; Esc devolve o foco ao botão Editar do insumo', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()]) });
    await screen.findByRole('heading', { name: 'Farinha de trigo' });
    const botao = screen.getByRole('button', { name: 'Editar Farinha de trigo' });
    botao.focus();
    fireEvent.click(botao);
    expect(await screen.findByRole('dialog', { name: 'Editar insumo' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(botao).toHaveFocus();
  });
});

describe('chamadas da tela', () => {
  beforeEach(() => prepararAmbiente());

  it('ao abrir, a tela só faz consultas GET em /insumos (nenhuma escrita)', async () => {
    const registro: Chamada[] = [];
    prepararAmbiente();
    definirDesktop(false);
    instalarApi({ ...sessaoLogada(), 'GET /insumos': paginaDe([]) }, registro);
    renderizarCasca({ rotas: rotasInsumos, rota: '/insumos' });
    await esperarTela();
    await screen.findByText('Nenhum insumo cadastrado ainda.');
    expect(registro.filter((c) => c.url.startsWith('/insumos')).every((c) => c.metodo === 'GET')).toBe(true);
  });
});
