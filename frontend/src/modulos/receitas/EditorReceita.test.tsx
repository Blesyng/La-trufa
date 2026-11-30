import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { USUARIO_ATENDENTE, USUARIO_DONO } from '../casca/auxiliaresTeste';
import {
  chamadasDe,
  esperar,
  FICHA_TRUFA,
  paginaReceitas,
  PENDENTE,
  prepararTela,
  receitaDetalhe,
  respostaInsumos,
  sessaoLogada,
  USUARIO_GERENTE,
  type Chamada,
  type Resposta,
  type Roteiro,
} from './auxiliaresTeste';
import type { FichaReceita } from './api';
import {
  EXPLICACAO_VER_PLANOS,
  MSG_ERRO_PREVIA,
  MSG_FALHA_CARREGAR,
  MSG_MARGEM_SEM_PRECO,
  MSG_NAO_ENCONTRADA,
  MSG_NOME_EM_USO,
  MSG_NOME_INVALIDO,
  MSG_OPCAO_REPETIDA,
  MSG_MINUTOS,
  MSG_PLANO,
  MSG_RENDIMENTO_VAZIO,
  MSG_SEM_PERMISSAO_CRIAR,
  MSG_UNIDADE_INCOMPATIVEL,
} from './mensagens';
import { MSG_MILHAR_AMBIGUO } from '../../utils/entradaNumerica';
import { idCampoIngrediente } from './validacao';

const URL_CALCULAR = '/receitas/calcular';

/** Roteiro do editor: sessão, insumos (com filtro real) e uma prévia padrão que devolve a Trufa. */
function roteiroEditor(extra: Roteiro = {}, usuario: Record<string, unknown> = USUARIO_DONO): Roteiro {
  return {
    ...sessaoLogada(usuario),
    'GET /insumos': respostaInsumos,
    'POST /receitas/calcular': { status: 200, corpo: { ficha: FICHA_TRUFA } },
    ...extra,
  };
}

function fichaCom(extra: Partial<FichaReceita>): FichaReceita {
  return { ...FICHA_TRUFA, ...extra };
}

const campo = (rotulo: string) => screen.getByLabelText(rotulo);

function chamadasPrevia(registro: Chamada[]): Chamada[] {
  return chamadasDe(registro, 'POST', URL_CALCULAR);
}

/** Adiciona uma linha de ingrediente: busca, escolhe o insumo e preenche quantidade e unidade. */
async function adicionarIngrediente(busca: string, numero: number, quantidade: string, unidade: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar ingrediente' }));
  const buscas = screen.getAllByRole('searchbox', { name: 'Buscar insumo' });
  fireEvent.change(buscas[buscas.length - 1], { target: { value: busca } });
  // Espera a busca com atraso terminar: sem isso, o botão pode vir da lista anterior (termo vazio).
  await esperar(400);
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(busca) }));
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Trocar insumo' })).toHaveLength(numero));
  fireEvent.change(campo(`Quantidade do ingrediente ${numero}`), { target: { value: quantidade } });
  fireEvent.change(campo(`Unidade do ingrediente ${numero}`), { target: { value: unidade } });
}

/** Preenche a receita da Trufa de Maracujá (nova) com os dois ingredientes do exemplo. */
async function preencherTrufaNova() {
  fireEvent.change(campo('Nome da receita'), { target: { value: 'Trufa de Maracujá' } });
  fireEvent.change(campo('Rendimento (quantas unidades rende)'), { target: { value: '25' } });
  fireEvent.change(campo('Horas de preparo'), { target: { value: '1' } });
  fireEvent.change(campo('Minutos de preparo (0 a 59)'), { target: { value: '30' } });
  fireEvent.change(campo('Valor da sua hora (R$)'), { target: { value: '1500' } });
  fireEvent.change(campo('Custos indiretos (%)'), { target: { value: '10' } });
  fireEvent.change(campo('Markup (%)'), { target: { value: '100' } });
  await adicionarIngrediente('Chocolate meio amargo', 1, '400', 'g');
  await adicionarIngrediente('Creme de leite', 2, '150', 'g');
}

const esperarEditor = (nome: string) => screen.findByRole('heading', { name: nome, level: 1 });

describe('criação e permissões', () => {
  it('nova receita (dono): título e as seções na ordem de uso da confeiteira', async () => {
    prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    const secoes = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(secoes).toEqual(['Dados', 'Ingredientes', 'Tempo e custos', 'Preço', 'Opções de bolo', 'De onde vem o preço']);
  });

  it('título da aba: Nova receita · La Truffa Doces', async () => {
    prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    await waitFor(() => expect(document.title).toBe('Nova receita · La Truffa Doces'));
  });

  it('staff não vê o formulário de nova receita, só a explicação', async () => {
    prepararTela(roteiroEditor({}, USUARIO_ATENDENTE), { rota: '/receitas/nova' });
    expect(await screen.findByText(MSG_SEM_PERMISSAO_CRIAR)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Receita' })).not.toBeInTheDocument();
  });

  it('staff vê a receita salva com campos desabilitados, sem Salvar e sem prévia', async () => {
    const registro = prepararTela(
      roteiroEditor({ 'GET /receitas/7': { status: 200, corpo: receitaDetalhe() } }, USUARIO_ATENDENTE),
      { rota: '/receitas/7' }
    );
    await esperarEditor('Trufa de Maracujá');
    expect(campo('Nome da receita')).toBeDisabled();
    expect(campo('Markup (%)')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Salvar receita' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Adicionar ingrediente' })).not.toBeInTheDocument();
    await esperar(700);
    expect(chamadasPrevia(registro)).toHaveLength(0);
  });

  it('gerente pode editar (escrita liberada)', async () => {
    prepararTela(roteiroEditor({ 'GET /receitas/7': { status: 200, corpo: receitaDetalhe() } }, USUARIO_GERENTE), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    expect(campo('Nome da receita')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Salvar receita' })).toBeEnabled();
  });
});

describe('carregamento da receita', () => {
  it('abre a receita e mostra a ficha salva sem chamar a prévia', async () => {
    const registro = prepararTela(roteiroEditor({ 'GET /receitas/7': { status: 200, corpo: receitaDetalhe() } }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    expect(campo('Nome da receita')).toHaveValue('Trufa de Maracujá');
    expect(campo('Rendimento (quantas unidades rende)')).toHaveValue('25');
    expect(campo('Minutos de preparo (0 a 59)')).toHaveValue('30');
    expect(campo('Valor da sua hora (R$)')).toHaveValue('15,00');
    expect(campo('Markup (%)')).toHaveValue('100');
    expect(screen.getAllByText(/Chocolate meio amargo/).length).toBeGreaterThan(0);
    await esperar(700);
    expect(chamadasPrevia(registro)).toHaveLength(0);
  });

  it('ficha salva: custo total R$ 51,70, custo unitário R$ 2,07, preço R$ 4,14 e margem 50,05%', async () => {
    prepararTela(roteiroEditor({ 'GET /receitas/7': { status: 200, corpo: receitaDetalhe() } }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    expect(await screen.findByText('R$ 51,70')).toBeInTheDocument();
    // Na Trufa o lucro (207) coincide com o custo unitário (207): procura o valor DENTRO da linha.
    const valorDe = (rotulo: string) => screen.getByText(rotulo).closest('div')?.querySelector('dd')?.textContent;
    expect(valorDe('Custo de cada unidade')).toBe('R$ 2,07');
    expect(valorDe('Lucro de cada unidade')).toBe('R$ 2,07');
    expect(valorDe('Preço de venda sugerido')).toBe('R$ 4,14');
    expect(screen.getByText('50,05%')).toBeInTheDocument();
    expect(screen.getByText('Valores calculados pelo servidor')).toBeInTheDocument();
  });

  it('margem nula (preço zero) mostra Sem preço: margem não se aplica', async () => {
    const ficha = fichaCom({ margem_real_percentual: null, preco_sugerido_centavos: 0 });
    prepararTela(
      roteiroEditor({ 'GET /receitas/7': { status: 200, corpo: receitaDetalhe({ ficha, markup_percentual: 0 }) } }),
      { rota: '/receitas/7' }
    );
    await esperarEditor('Trufa de Maracujá');
    expect(await screen.findByText(MSG_MARGEM_SEM_PRECO)).toBeInTheDocument();
    expect(screen.queryByText(/50,05%/)).not.toBeInTheDocument();
  });

  it('o painel mostra o custo de cada ingrediente pela API', async () => {
    prepararTela(roteiroEditor({ 'GET /receitas/7': { status: 200, corpo: receitaDetalhe() } }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    expect(await screen.findByText('R$ 18,00')).toBeInTheDocument();
    expect(screen.getByText('R$ 6,50')).toBeInTheDocument();
  });

  it('receita inexistente (404) mostra a mensagem e um caminho de volta', async () => {
    prepararTela(roteiroEditor({ 'GET /receitas/7': { status: 404, corpo: { error: 'Receita não encontrada' } } }), { rota: '/receitas/7' });
    expect(await screen.findByText(MSG_NAO_ENCONTRADA)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar à lista' })).toHaveAttribute('href', '/receitas');
  });

  it('id inválido na URL não chama a API', async () => {
    const registro = prepararTela(roteiroEditor(), { rota: '/receitas/abc' });
    expect(await screen.findByText(MSG_NAO_ENCONTRADA)).toBeInTheDocument();
    expect(chamadasDe(registro, 'GET', '/receitas/abc')).toHaveLength(0);
  });

  it('erro ao carregar mostra Tentar de novo, que refaz a leitura', async () => {
    let tentativas = 0;
    const registro = prepararTela(roteiroEditor({
      'GET /receitas/7': () => {
        tentativas += 1;
        return tentativas === 1 ? { status: 500, corpo: { error: 'Erro interno' } } : { status: 200, corpo: receitaDetalhe() };
      },
    }), { rota: '/receitas/7' });
    expect(await screen.findByText(MSG_FALHA_CARREGAR)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await esperarEditor('Trufa de Maracujá');
    expect(chamadasDe(registro, 'GET', '/receitas/7')).toHaveLength(2);
  });

  it('título da aba passa a ser o nome da receita', async () => {
    prepararTela(roteiroEditor({ 'GET /receitas/7': { status: 200, corpo: receitaDetalhe() } }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    await waitFor(() => expect(document.title).toBe('Trufa de Maracujá · La Truffa Doces'));
  });
});

describe('validação do formulário', () => {
  it('salvar vazio mostra o erro junto de cada campo, não envia e foca o primeiro', async () => {
    const registro = prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    expect(await screen.findByText(MSG_NOME_INVALIDO)).toBeInTheDocument();
    expect(screen.getByText(MSG_RENDIMENTO_VAZIO)).toBeInTheDocument();
    expect(campo('Nome da receita')).toHaveAttribute('aria-invalid', 'true');
    expect(document.activeElement).toBe(campo('Nome da receita'));
    expect(chamadasDe(registro, 'POST', '/receitas')).toHaveLength(0);
  });

  it('minutos 60 é bloqueado com a mensagem do campo', async () => {
    prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    fireEvent.change(campo('Minutos de preparo (0 a 59)'), { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    expect(await screen.findByText(MSG_MINUTOS)).toBeInTheDocument();
  });

  it('quantidade 1.500 é bloqueada como milhar ambíguo (não vira 1,5)', async () => {
    prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    fireEvent.change(campo('Rendimento (quantas unidades rende)'), { target: { value: '1.500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    expect(await screen.findByText(MSG_MILHAR_AMBIGUO)).toBeInTheDocument();
  });

  it('opção repetida no mesmo grupo mostra erro no nome da opção', async () => {
    prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    for (let i = 0; i < 2; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Adicionar opção' }));
    }
    const grupos = screen.getAllByLabelText(/Grupo da opção/);
    const nomes = screen.getAllByLabelText(/Nome da opção/);
    fireEvent.change(grupos[0], { target: { value: 'massa' } });
    fireEvent.change(grupos[1], { target: { value: 'massa' } });
    fireEvent.change(nomes[0], { target: { value: 'Integral' } });
    fireEvent.change(nomes[1], { target: { value: 'integral' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    expect(await screen.findByText(MSG_OPCAO_REPETIDA)).toBeInTheDocument();
  });
});

describe('ingredientes: insumo, família e unidade', () => {
  it('busca em GET /insumos com q em params e só insumos ativos', async () => {
    const registro = prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar ingrediente' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar insumo' }), { target: { value: 'chocolate' } });
    await waitFor(() => {
      const buscas = chamadasDe(registro, 'GET', '/insumos');
      expect(buscas.some((c) => c.params?.q === 'chocolate' && c.params?.incluir_inativos === 'false')).toBe(true);
    });
    expect(await screen.findByRole('button', { name: /Chocolate meio amargo/ })).toBeInTheDocument();
  });

  it('insumo desativado não aparece para receita nova', async () => {
    prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar ingrediente' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar insumo' }), { target: { value: 'açúcar' } });
    expect(await screen.findByText('Nenhum insumo ativo encontrado. Cadastre os insumos na tela de Insumos.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Açúcar antigo/ })).not.toBeInTheDocument();
  });

  it('mostra a família permitida e bloqueia a unidade de outra família', async () => {
    prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    await adicionarIngrediente('Chocolate meio amargo', 1, '400', 'g');
    expect(screen.getByText('Massa: use g ou kg.')).toBeInTheDocument();
    const unidade = campo('Unidade do ingrediente 1');
    expect(within(unidade).getByRole('option', { name: 'ml' })).toBeDisabled();
    expect(within(unidade).getByRole('option', { name: 'L' })).toBeDisabled();
    expect(within(unidade).getByRole('option', { name: 'kg' })).toBeEnabled();
  });

  it('unidade de outra família, mesmo forçada, é recusada com o motivo', async () => {
    prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    await adicionarIngrediente('Chocolate meio amargo', 1, '400', 'g');
    fireEvent.change(campo('Unidade do ingrediente 1'), { target: { value: 'ml' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    expect(await screen.findByText(MSG_UNIDADE_INCOMPATIVEL)).toBeInTheDocument();
    expect(campo('Unidade do ingrediente 1')).toHaveAttribute('aria-invalid', 'true');
  });

  it('o erro de unidade fica junto da linha (id do campo da linha)', async () => {
    prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    await adicionarIngrediente('Ovo', 1, '2', 'un');
    fireEvent.change(campo('Unidade do ingrediente 1'), { target: { value: 'kg' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    const campoUnidade = campo('Unidade do ingrediente 1');
    expect(campoUnidade.id).toMatch(/^ingrediente-l\d+-unidade$/);
    const erro = await screen.findByText(MSG_UNIDADE_INCOMPATIVEL);
    expect(erro.id).toBe(idCampoIngrediente(campoUnidade.id.split('-')[1], 'unidade') + '-erro');
    expect(campoUnidade).toHaveAttribute('aria-describedby', expect.stringContaining(erro.id));
  });

  it('adicionar e remover anuncia no aria-live e move o foco', async () => {
    prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar ingrediente' }));
    expect(screen.getByText('Ingrediente adicionado.')).toBeInTheDocument();
    const buscas = screen.getAllByRole('searchbox', { name: 'Buscar insumo' });
    expect(document.activeElement).toBe(buscas[0]);

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar ingrediente' }));
    expect(document.activeElement).toBe(screen.getAllByRole('searchbox', { name: 'Buscar insumo' })[1]);

    fireEvent.click(screen.getByRole('button', { name: 'Remover ingrediente 2' }));
    expect(screen.getByText('Ingrediente removido.')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remover ingrediente 1' }));
  });

  it('remover a única linha devolve o foco ao botão Adicionar ingrediente', async () => {
    prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar ingrediente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remover ingrediente 1' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Adicionar ingrediente' }));
  });

  it('trocar o insumo já escolhido volta para a busca', async () => {
    prepararTela(roteiroEditor(), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    await adicionarIngrediente('Chocolate meio amargo', 1, '400', 'g');
    fireEvent.click(screen.getByRole('button', { name: 'Trocar insumo' }));
    expect(screen.getByRole('searchbox', { name: 'Buscar insumo' })).toBeInTheDocument();
  });
});

describe('salvar', () => {
  it('POST com o corpo exato: dinheiro como texto, quantidades, perda e opção de bolo', async () => {
    const registro = prepararTela(roteiroEditor({
      'POST /receitas': { status: 201, corpo: receitaDetalhe({ id: 9 }) },
      'GET /receitas/9': { status: 200, corpo: receitaDetalhe({ id: 9 }) },
    }), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    await preencherTrufaNova();
    fireEvent.change(campo('Perda do ingrediente 2 (%), opcional'), { target: { value: '2,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar opção' }));
    fireEvent.change(campo('Grupo da opção 1'), { target: { value: 'tamanho' } });
    fireEvent.change(campo('Nome da opção 1'), { target: { value: '20 cm' } });
    fireEvent.change(campo('Custo adicional da opção 1 (R$)'), { target: { value: '1000' } });
    fireEvent.change(campo('Preço adicional da opção 1 (R$)'), { target: { value: '2500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));

    await waitFor(() => expect(chamadasDe(registro, 'POST', '/receitas')).toHaveLength(1));
    expect(chamadasDe(registro, 'POST', '/receitas')[0].corpo).toEqual({
      nome: 'Trufa de Maracujá',
      rendimento_unidades: '25',
      peso_por_unidade_g: null,
      horas: 1,
      minutos: 30,
      valor_hora: '15,00',
      indiretos_percentual: '10',
      markup_percentual: '100',
      embalagem_por_unidade: '0,00',
      itens: [
        { ingrediente_id: 1, quantidade: '400', unidade: 'g' },
        { ingrediente_id: 2, quantidade: '150', unidade: 'g', perda_percentual: '2.5' },
      ],
      opcoes: [{ grupo: 'tamanho', nome: '20 cm', custo_adicional: '10,00', preco_adicional: '25,00' }],
    });
    expect(await screen.findByText('Receita cadastrada.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('local')).toHaveAttribute('data-caminho', '/receitas/9'));
  });

  it('editar envia PUT /:id com o corpo atualizado e avisa com toast', async () => {
    const registro = prepararTela(roteiroEditor({
      'GET /receitas/7': { status: 200, corpo: receitaDetalhe() },
      'PUT /receitas/7': { status: 200, corpo: receitaDetalhe({ nome: 'Trufa de Maracujá Especial' }) },
    }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    fireEvent.change(campo('Nome da receita'), { target: { value: 'Trufa de Maracujá Especial' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    expect(await screen.findByText('Receita salva.')).toBeInTheDocument();
    const enviado = chamadasDe(registro, 'PUT', '/receitas/7')[0].corpo as { nome: string; valor_hora: string };
    expect(enviado.nome).toBe('Trufa de Maracujá Especial');
    expect(enviado.valor_hora).toBe('15,00');
  });

  it('botão desabilitado durante o envio e um só POST mesmo com submit repetido', async () => {
    const registro = prepararTela(roteiroEditor({ 'POST /receitas': () => PENDENTE }), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    await preencherTrufaNova();
    const formulario = screen.getByRole('form', { name: 'Receita' });
    fireEvent.submit(formulario);
    fireEvent.submit(formulario);
    const botao = await screen.findByRole('button', { name: 'Salvando...' });
    expect(botao).toBeDisabled();
    expect(chamadasDe(registro, 'POST', '/receitas')).toHaveLength(1);
  });

  it('400 mostra a mensagem do servidor no topo do formulário, com role alert', async () => {
    prepararTela(roteiroEditor({
      'POST /receitas': { status: 400, corpo: { error: 'Insumo inválido na receita.' } },
    }), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    await preencherTrufaNova();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Insumo inválido na receita.');
  });

  it('402 mostra o limite do plano; Ver planos explica sem abrir nada', async () => {
    prepararTela(roteiroEditor({
      'POST /receitas': { status: 402, corpo: { error: 'Limite do seu plano atingido', chave: 'receitas', limite: 6 } },
    }), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    await preencherTrufaNova();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    expect(await screen.findByText(MSG_PLANO)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver planos' }));
    expect(screen.getByText(EXPLICACAO_VER_PLANOS)).toBeInTheDocument();
  });

  it('409 de nome vai junto do campo nome e foca nele', async () => {
    prepararTela(roteiroEditor({
      'POST /receitas': { status: 409, corpo: { error: 'Já existe uma receita com este nome.' } },
    }), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    await preencherTrufaNova();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    expect(await screen.findByText(MSG_NOME_EM_USO)).toBeInTheDocument();
    expect(campo('Nome da receita')).toHaveAttribute('aria-invalid', 'true');
    expect(document.activeElement).toBe(campo('Nome da receita'));
  });

  it('403 mostra a falta de permissão', async () => {
    prepararTela(roteiroEditor({ 'POST /receitas': { status: 403, corpo: { error: 'Sem permissão' } } }), { rota: '/receitas/nova' });
    await esperarEditor('Nova receita');
    await preencherTrufaNova();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    expect(await screen.findByText('Você não tem permissão para salvar receitas.')).toBeInTheDocument();
  });
});

describe('ficha ao vivo', () => {
  it('a prévia só dispara depois de 600 ms e manda o corpo atual', async () => {
    const registro = prepararTela(roteiroEditor({ 'GET /receitas/7': { status: 200, corpo: receitaDetalhe() } }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    fireEvent.change(campo('Markup (%)'), { target: { value: '50' } });
    await esperar(300);
    expect(chamadasPrevia(registro)).toHaveLength(0);
    await waitFor(() => expect(chamadasPrevia(registro)).toHaveLength(1));
    expect((chamadasPrevia(registro)[0].corpo as { markup_percentual: string }).markup_percentual).toBe('50');
  });

  it('enquanto espera o atraso mostra Calculando...', async () => {
    prepararTela(roteiroEditor({ 'GET /receitas/7': { status: 200, corpo: receitaDetalhe() } }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    fireEvent.change(campo('Markup (%)'), { target: { value: '50' } });
    expect(screen.getByText('Calculando...')).toBeInTheDocument();
  });

  it('mostra os números que a API devolveu na prévia (não recalcula)', async () => {
    prepararTela(roteiroEditor({
      'GET /receitas/7': { status: 200, corpo: receitaDetalhe() },
      'POST /receitas/calcular': { status: 200, corpo: { ficha: fichaCom({ custo_total_centavos: 6000, custo_unitario_centavos: 240, preco_sugerido_centavos: 480 }) } },
    }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    fireEvent.change(campo('Markup (%)'), { target: { value: '50' } });
    expect(await screen.findByText('R$ 60,00')).toBeInTheDocument();
    expect(screen.getByText('R$ 2,40')).toBeInTheDocument();
    expect(screen.getByText('R$ 4,80')).toBeInTheDocument();
  });

  it('cancela a prévia anterior quando a pessoa muda de novo', async () => {
    let chamadas = 0;
    const registro = prepararTela(roteiroEditor({
      'GET /receitas/7': { status: 200, corpo: receitaDetalhe() },
      'POST /receitas/calcular': () => {
        chamadas += 1;
        return chamadas === 1 ? PENDENTE : { status: 200, corpo: { ficha: FICHA_TRUFA } };
      },
    }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    fireEvent.change(campo('Markup (%)'), { target: { value: '50' } });
    await waitFor(() => expect(chamadasPrevia(registro)).toHaveLength(1));
    fireEvent.change(campo('Markup (%)'), { target: { value: '60' } });
    await waitFor(() => expect(chamadasPrevia(registro)).toHaveLength(2));
    expect(chamadasPrevia(registro)[0].signal?.aborted).toBe(true);
    expect(chamadasPrevia(registro)[1].signal?.aborted).toBe(false);
  });

  it('ignora a resposta velha que chega depois da nova', async () => {
    let chamadas = 0;
    const fichaVelha: Resposta = { status: 200, corpo: { ficha: fichaCom({ custo_total_centavos: 6000 }) }, atrasoMs: 1500, ignorarSinal: true };
    prepararTela(roteiroEditor({
      'GET /receitas/7': { status: 200, corpo: receitaDetalhe() },
      'POST /receitas/calcular': () => {
        chamadas += 1;
        return chamadas === 1 ? fichaVelha : { status: 200, corpo: { ficha: fichaCom({ custo_total_centavos: 7000 }) } };
      },
    }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    fireEvent.change(campo('Markup (%)'), { target: { value: '50' } });
    await esperar(700);
    fireEvent.change(campo('Markup (%)'), { target: { value: '60' } });
    expect(await screen.findByText('R$ 70,00')).toBeInTheDocument();
    await esperar(1600);
    expect(screen.getByText('R$ 70,00')).toBeInTheDocument();
    expect(screen.queryByText('R$ 60,00')).not.toBeInTheDocument();
  });

  it('não dispara prévia com formulário inválido e explica o motivo', async () => {
    const registro = prepararTela(roteiroEditor({ 'GET /receitas/7': { status: 200, corpo: receitaDetalhe() } }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    fireEvent.change(campo('Nome da receita'), { target: { value: '' } });
    await esperar(700);
    expect(chamadasPrevia(registro)).toHaveLength(0);
    expect(screen.getByText('Corrija os campos marcados para ver a ficha.')).toBeInTheDocument();
  });

  it('erro da prévia mostra a mensagem e Tentar de novo refaz o cálculo', async () => {
    let chamadas = 0;
    prepararTela(roteiroEditor({
      'GET /receitas/7': { status: 200, corpo: receitaDetalhe() },
      'POST /receitas/calcular': () => {
        chamadas += 1;
        return chamadas === 1
          ? { status: 500, corpo: { error: 'Erro interno' } }
          : { status: 200, corpo: { ficha: fichaCom({ custo_total_centavos: 8000 }) } };
      },
    }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    fireEvent.change(campo('Markup (%)'), { target: { value: '50' } });
    expect(await screen.findByText(MSG_ERRO_PREVIA)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('R$ 80,00')).toBeInTheDocument();
  });

  it('erro de validação da prévia (400) mostra a mensagem do servidor', async () => {
    prepararTela(roteiroEditor({
      'GET /receitas/7': { status: 200, corpo: receitaDetalhe() },
      'POST /receitas/calcular': { status: 400, corpo: { error: 'Insumo desativado não pode entrar numa receita nova.' } },
    }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    fireEvent.change(campo('Markup (%)'), { target: { value: '50' } });
    expect(await screen.findByText('Insumo desativado não pode entrar numa receita nova.')).toBeInTheDocument();
  });
});

describe('dados não salvos', () => {
  it('o aviso do navegador só aparece quando há alteração', async () => {
    prepararTela(roteiroEditor({ 'GET /receitas/7': { status: 200, corpo: receitaDetalhe() } }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    const semAlteracao = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(semAlteracao);
    expect(semAlteracao.defaultPrevented).toBe(false);

    fireEvent.change(campo('Nome da receita'), { target: { value: 'Outro nome' } });
    const comAlteracao = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(comAlteracao);
    expect(comAlteracao.defaultPrevented).toBe(true);
  });

  it('voltar com alteração pede confirmação; Continuar editando fica na tela', async () => {
    prepararTela(roteiroEditor({ 'GET /receitas/7': { status: 200, corpo: receitaDetalhe() } }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    fireEvent.change(campo('Nome da receita'), { target: { value: 'Outro nome' } });
    fireEvent.click(screen.getByRole('link', { name: 'Voltar às receitas' }));
    const dialogo = await screen.findByRole('alertdialog');
    expect(within(dialogo).getByText('Sair sem salvar?')).toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Continuar editando' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('local')).toHaveAttribute('data-caminho', '/receitas/7');
  });

  it('Sair sem salvar navega para a lista', async () => {
    prepararTela(roteiroEditor({
      'GET /receitas/7': { status: 200, corpo: receitaDetalhe() },
      'GET /receitas': paginaReceitas([]),
    }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    fireEvent.change(campo('Nome da receita'), { target: { value: 'Outro nome' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    const dialogo = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Sair sem salvar' }));
    await waitFor(() => expect(screen.getByTestId('local')).toHaveAttribute('data-caminho', '/receitas'));
  });

  it('sair sem alteração não pede confirmação', async () => {
    prepararTela(roteiroEditor({
      'GET /receitas/7': { status: 200, corpo: receitaDetalhe() },
      'GET /receitas': paginaReceitas([]),
    }), { rota: '/receitas/7' });
    await esperarEditor('Trufa de Maracujá');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.getByTestId('local')).toHaveAttribute('data-caminho', '/receitas'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});
