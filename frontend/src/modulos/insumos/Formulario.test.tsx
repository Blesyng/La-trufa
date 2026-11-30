import { describe, it, expect, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { prepararAmbiente } from '../casca/auxiliaresTeste';
import {
  chamadasDe,
  insumo,
  paginaDe,
  prepararTela,
  sessaoLogada,
  type Roteiro,
} from './auxiliaresTeste';
import {
  MSG_NOME_EM_USO,
  MSG_PLANO,
  MSG_SEM_PERMISSAO_SALVAR,
  MSG_SUMIU,
} from './mensagens';
import {
  MSG_NOME_INVALIDO,
  MSG_QUANTIDADE_GRANDE,
  MSG_QUANTIDADE_INVALIDA,
  MSG_QUANTIDADE_ZERO,
  MSG_PRECO_VAZIO,
} from './validacao';

/** Abre o formulário de criação (owner). */
async function abrirNovo(): Promise<HTMLElement> {
  const botao = await screen.findByRole('button', { name: 'Novo item' });
  botao.focus();
  fireEvent.click(botao);
  return screen.findByRole('dialog', { name: 'Novo item da despensa' });
}

/** Abre a edição do insumo `nome` (owner). */
async function abrirEdicao(nome: string): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: `Editar ${nome}` }));
  return screen.findByRole('dialog', { name: 'Editar item' });
}

function preencher(rotulo: string, valor: string) {
  fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } });
}

function enviarNovo(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Cadastrar item' }));
}

/** Preenche um insumo válido completo: nome, 1,5 kg, R$ 12,50, Leite e 500 g de mínimo. */
function preencherCompleto(): void {
  preencher('Nome do item', 'Farinha de trigo');
  preencher('Quantidade', '1,5');
  preencher('Unidade', 'kg');
  preencher('Preço da embalagem (R$)', '1250');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Leite' }));
  preencher('Quantidade mínima', '500');
}

const CRIADO = { status: 201, corpo: insumo() };

function roteiroCriacao(extra: Roteiro = {}): Roteiro {
  return { ...sessaoLogada(), 'GET /insumos': paginaDe([]), 'POST /insumos': CRIADO, ...extra };
}

describe('criar insumo: corpo enviado', () => {
  beforeEach(() => prepararAmbiente());

  it('envia o corpo exato: preço como texto "12,50", quantidade, unidade, alérgenos e estoque mínimo', async () => {
    const registro = prepararTela(roteiroCriacao());
    await abrirNovo();
    preencherCompleto();
    enviarNovo();
    await waitFor(() => expect(chamadasDe(registro, 'POST')).toHaveLength(1));
    expect(chamadasDe(registro, 'POST')[0].corpo).toEqual({
      nome: 'Farinha de trigo',
      tipo: 'ingrediente',
      embalagem: { quantidade: '1.5', unidade: 'kg' },
      preco: '12,50',
      alergenos: ['leite'],
      estoque_minimo: { quantidade: '500', unidade: 'g' },
    });
  });

  it('sem estoque mínimo preenchido, o corpo não traz estoque_minimo', async () => {
    const registro = prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Nome do item', 'Sal');
    preencher('Quantidade', '1');
    preencher('Preço da embalagem (R$)', '500');
    enviarNovo();
    await waitFor(() => expect(chamadasDe(registro, 'POST')).toHaveLength(1));
    expect(chamadasDe(registro, 'POST')[0].corpo).toEqual({
      nome: 'Sal',
      tipo: 'ingrediente',
      embalagem: { quantidade: '1', unidade: 'g' },
      preco: '5,00',
      alergenos: [],
    });
  });

  it('quantidade com vírgula e com ponto viram o mesmo texto "2.5"', async () => {
    const registro = prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Nome do item', 'Manteiga');
    preencher('Preço da embalagem (R$)', '1000');
    preencher('Quantidade', '2,5');
    enviarNovo();
    await waitFor(() => expect(chamadasDe(registro, 'POST')).toHaveLength(1));
    expect(chamadasDe(registro, 'POST')[0].corpo).toMatchObject({ embalagem: { quantidade: '2.5' } });
  });

  it('quantidade com ponto decimal (2.5) também fica "2.5", sem tratar como milhar', async () => {
    const registro = prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Nome do item', 'Manteiga');
    preencher('Preço da embalagem (R$)', '1000');
    preencher('Quantidade', '2.5');
    enviarNovo();
    await waitFor(() => expect(chamadasDe(registro, 'POST')).toHaveLength(1));
    expect(chamadasDe(registro, 'POST')[0].corpo).toMatchObject({ embalagem: { quantidade: '2.5' } });
  });

  it('a máscara de preço: digitar 123456 mostra 1.234,56 e envia "1234,56"', async () => {
    const registro = prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Nome do item', 'Chocolate');
    preencher('Quantidade', '1');
    preencher('Preço da embalagem (R$)', '123456');
    expect(screen.getByLabelText('Preço da embalagem (R$)')).toHaveValue('1.234,56');
    enviarNovo();
    await waitFor(() => expect(chamadasDe(registro, 'POST')).toHaveLength(1));
    expect(chamadasDe(registro, 'POST')[0].corpo).toMatchObject({ preco: '1234,56' });
  });

  it('preço zero é válido e envia "0,00"', async () => {
    const registro = prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Nome do item', 'Brinde');
    preencher('Quantidade', '1');
    preencher('Preço da embalagem (R$)', '0');
    expect(screen.getByLabelText('Preço da embalagem (R$)')).toHaveValue('0,00');
    enviarNovo();
    await waitFor(() => expect(chamadasDe(registro, 'POST')).toHaveLength(1));
    expect(chamadasDe(registro, 'POST')[0].corpo).toMatchObject({ preco: '0,00' });
  });

  it('ao salvar, fecha a janela, atualiza a lista e mostra a confirmação', async () => {
    const registro = prepararTela(roteiroCriacao());
    await abrirNovo();
    preencherCompleto();
    enviarNovo();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(chamadasDe(registro, 'GET').length).toBeGreaterThanOrEqual(2));
    expect(await screen.findByText('Farinha de trigo cadastrado.')).toBeInTheDocument();
  });

  it('alérgenos marcados são enviados na ordem da lista do backend', async () => {
    const registro = prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Nome do item', 'Mix');
    preencher('Quantidade', '1');
    preencher('Preço da embalagem (R$)', '100');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ovos' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Leite' }));
    enviarNovo();
    await waitFor(() => expect(chamadasDe(registro, 'POST')).toHaveLength(1));
    expect(chamadasDe(registro, 'POST')[0].corpo).toMatchObject({ alergenos: ['leite', 'ovos'] });
  });

  it('a prévia mostra a estimativa com o rótulo oficial (1250 centavos, 1,5 kg)', async () => {
    prepararTela(roteiroCriacao());
    await abrirNovo();
    expect(screen.getByText('Preencha a embalagem e o preço para ver a estimativa.')).toBeInTheDocument();
    preencher('Quantidade', '1,5');
    preencher('Unidade', 'kg');
    preencher('Preço da embalagem (R$)', '1250');
    expect(screen.getByText('Custo por unidade: R$ 0,0083 por g')).toBeInTheDocument();
    expect(screen.getByText('Estimativa; o valor oficial vem do servidor')).toBeInTheDocument();
  });

  it('Cancelar fecha a janela e não envia nada', async () => {
    const registro = prepararTela(roteiroCriacao());
    await abrirNovo();
    preencherCompleto();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(chamadasDe(registro, 'POST')).toHaveLength(0);
  });
});

describe('criar insumo: validação no cliente', () => {
  beforeEach(() => prepararAmbiente());

  it('nome vazio: erro junto do campo (role alert), nada enviado e foco no primeiro erro', async () => {
    const registro = prepararTela(roteiroCriacao());
    await abrirNovo();
    enviarNovo();
    const alerta = await screen.findByText(MSG_NOME_INVALIDO);
    expect(alerta).toHaveAttribute('role', 'alert');
    expect(screen.getByLabelText('Nome do item')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Nome do item')).toHaveFocus();
    expect(chamadasDe(registro, 'POST')).toHaveLength(0);
  });

  it('o foco vai para o primeiro campo com erro (quantidade, com o nome preenchido)', async () => {
    prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Nome do item', 'Sal');
    enviarNovo();
    await screen.findByText(MSG_QUANTIDADE_INVALIDA);
    expect(screen.getByLabelText('Quantidade')).toHaveFocus();
  });

  it('nome com mais de 120 caracteres é recusado', async () => {
    prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Nome do item', 'a'.repeat(121));
    preencher('Quantidade', '1');
    preencher('Preço da embalagem (R$)', '100');
    enviarNovo();
    expect(await screen.findByText(MSG_NOME_INVALIDO)).toBeInTheDocument();
  });

  it('quantidade zero: erro e nada enviado', async () => {
    const registro = prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Nome do item', 'Sal');
    preencher('Quantidade', '0');
    preencher('Preço da embalagem (R$)', '100');
    enviarNovo();
    expect(await screen.findByText(MSG_QUANTIDADE_ZERO)).toBeInTheDocument();
    expect(chamadasDe(registro, 'POST')).toHaveLength(0);
  });

  it('quantidade com 4 casas decimais é recusada', async () => {
    prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Nome do item', 'Sal');
    preencher('Quantidade', '1,2345');
    preencher('Preço da embalagem (R$)', '100');
    enviarNovo();
    expect(await screen.findByText(MSG_QUANTIDADE_INVALIDA)).toBeInTheDocument();
  });

  it('quantidade grande demais para a base (kg com 11 dígitos) é recusada', async () => {
    prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Nome do item', 'Sal');
    preencher('Quantidade', '99999999999');
    preencher('Unidade', 'kg');
    preencher('Preço da embalagem (R$)', '100');
    enviarNovo();
    expect(await screen.findByText(MSG_QUANTIDADE_GRANDE)).toBeInTheDocument();
  });

  it('preço vazio: erro no campo preço', async () => {
    const registro = prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Nome do item', 'Sal');
    preencher('Quantidade', '1');
    enviarNovo();
    expect(await screen.findByText(MSG_PRECO_VAZIO)).toBeInTheDocument();
    expect(chamadasDe(registro, 'POST')).toHaveLength(0);
  });

  it('estoque mínimo com texto inválido é recusado', async () => {
    prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Nome do item', 'Sal');
    preencher('Quantidade', '1');
    preencher('Preço da embalagem (R$)', '100');
    preencher('Quantidade mínima', 'abc');
    enviarNovo();
    expect(await screen.findByText(/Use um número com até 3 casas decimais, como 500 ou 0,5/)).toBeInTheDocument();
  });
});

describe('unidades e família', () => {
  beforeEach(() => prepararAmbiente());

  it('as unidades do estoque mínimo seguem a família da embalagem (massa: g e kg)', async () => {
    prepararTela(roteiroCriacao());
    await abrirNovo();
    const opcoes = within(screen.getByLabelText('Unidade do mínimo')).getAllByRole('option');
    expect(opcoes.map((o) => o.textContent)).toEqual(['g', 'kg']);
  });

  it('trocar a família da embalagem (g para L) limpa o estoque mínimo e avisa', async () => {
    prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Quantidade mínima', '200');
    preencher('Unidade', 'L');
    expect(await screen.findByText(/Você trocou a família da embalagem/)).toBeInTheDocument();
    expect(screen.getByLabelText('Quantidade mínima')).toHaveValue('');
    expect(screen.getByLabelText('Unidade do mínimo')).toHaveValue('ml');
    const opcoes = within(screen.getByLabelText('Unidade do mínimo')).getAllByRole('option');
    expect(opcoes.map((o) => o.textContent)).toEqual(['ml', 'L']);
  });

  it('trocar só entre g e kg (mesma família) mantém o estoque e não avisa', async () => {
    prepararTela(roteiroCriacao());
    await abrirNovo();
    preencher('Quantidade mínima', '200');
    preencher('Unidade', 'kg');
    expect(screen.getByLabelText('Quantidade mínima')).toHaveValue('200');
    expect(screen.queryByText(/Você trocou a família/)).not.toBeInTheDocument();
  });

  it('na edição não dá para trocar massa por volume (só as unidades da família)', async () => {
    prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([insumo()]),
      'PATCH /insumos/1': { status: 200, corpo: insumo() },
    });
    await abrirEdicao('Farinha de trigo');
    const opcoes = within(screen.getByLabelText('Unidade')).getAllByRole('option');
    expect(opcoes.map((o) => o.textContent)).toEqual(['g', 'kg']);
  });

});

describe('editar insumo', () => {
  beforeEach(() => prepararAmbiente());

  it('preenche a janela com os dados (1500 g aparece como 1,5 kg) e envia o PATCH completo', async () => {
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([insumo()]),
      'PATCH /insumos/1': { status: 200, corpo: insumo({ nome: 'Farinha integral' }) },
    });
    const dialogo = await abrirEdicao('Farinha de trigo');
    expect(within(dialogo).getByLabelText('Nome do item')).toHaveValue('Farinha de trigo');
    expect(within(dialogo).getByLabelText('Quantidade')).toHaveValue('1,5');
    expect(within(dialogo).getByLabelText('Unidade')).toHaveValue('kg');
    expect(within(dialogo).getByLabelText('Preço da embalagem (R$)')).toHaveValue('12,50');
    expect(within(dialogo).getByLabelText('Quantidade mínima')).toHaveValue('500');
    expect(within(dialogo).getByRole('checkbox', { name: 'Trigo' })).toBeChecked();

    preencher('Nome do item', 'Farinha integral');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await waitFor(() => expect(chamadasDe(registro, 'PATCH', '/insumos/1')).toHaveLength(1));
    expect(chamadasDe(registro, 'PATCH', '/insumos/1')[0].corpo).toEqual({
      nome: 'Farinha integral',
      tipo: 'ingrediente',
      embalagem: { quantidade: '1.5', unidade: 'kg' },
      preco: '12,50',
      alergenos: ['trigo'],
      estoque_minimo: { quantidade: '500', unidade: 'g' },
    });
  });

  it('esvaziar o estoque mínimo na edição envia quantidade "0" (limpa o mínimo)', async () => {
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([insumo()]),
      'PATCH /insumos/1': { status: 200, corpo: insumo({ estoque_minimo_base: 0 }) },
    });
    await abrirEdicao('Farinha de trigo');
    preencher('Quantidade mínima', '');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await waitFor(() => expect(chamadasDe(registro, 'PATCH', '/insumos/1')).toHaveLength(1));
    expect(chamadasDe(registro, 'PATCH', '/insumos/1')[0].corpo).toMatchObject({
      estoque_minimo: { quantidade: '0', unidade: 'g' },
    });
  });

  it('409 de nome duplicado aparece junto do campo nome, com foco nele', async () => {
    prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([insumo()]),
      'PATCH /insumos/1': { status: 409, corpo: { error: 'Já existe um insumo com este nome.' } },
    });
    await abrirEdicao('Farinha de trigo');
    preencher('Nome do item', 'Sal');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(await screen.findByText(MSG_NOME_EM_USO)).toHaveAttribute('role', 'alert');
    expect(screen.getByLabelText('Nome do item')).toHaveFocus();
    expect(screen.getByLabelText('Nome do item')).toHaveAttribute('aria-invalid', 'true');
  });

  it('404 ao salvar: avisa que o insumo sumiu e atualiza a lista', async () => {
    const registro = prepararTela({
      ...sessaoLogada(),
      'GET /insumos': paginaDe([insumo()]),
      'PATCH /insumos/1': { status: 404, corpo: { error: 'Insumo não encontrado' } },
    });
    await abrirEdicao('Farinha de trigo');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(await screen.findByText(MSG_SUMIU)).toBeInTheDocument();
    await waitFor(() => expect(chamadasDe(registro, 'GET').length).toBeGreaterThanOrEqual(2));
  });
});

describe('respostas de erro do servidor', () => {
  beforeEach(() => prepararAmbiente());

  it('400 mostra o texto do servidor no formulário', async () => {
    prepararTela(roteiroCriacao({
      'POST /insumos': { status: 400, corpo: { error: 'Unidade incompatível com o insumo: massa (g, kg), volume (ml, L) e contagem (un) não se misturam.' } },
    }));
    await abrirNovo();
    preencherCompleto();
    enviarNovo();
    expect(await screen.findByText(/Unidade incompatível com o insumo/)).toHaveAttribute('role', 'alert');
  });

  it('403 ao criar mostra que a pessoa não tem permissão', async () => {
    prepararTela(roteiroCriacao({ 'POST /insumos': { status: 403, corpo: { error: 'Permissão insuficiente' } } }));
    await abrirNovo();
    preencherCompleto();
    enviarNovo();
    expect(await screen.findByText(MSG_SEM_PERMISSAO_SALVAR)).toBeInTheDocument();
  });

  it('402 ao criar mostra a mensagem de plano', async () => {
    prepararTela(roteiroCriacao({ 'POST /insumos': { status: 402, corpo: { error: 'Plano' } } }));
    await abrirNovo();
    preencherCompleto();
    enviarNovo();
    expect(await screen.findByText(MSG_PLANO)).toBeInTheDocument();
  });

  it('botão Salvar fica desabilitado e com texto de envio enquanto a API não responde', async () => {
    prepararTela(roteiroCriacao({ 'POST /insumos': () => new Promise(() => {}) }));
    await abrirNovo();
    preencherCompleto();
    enviarNovo();
    const botao = await screen.findByRole('button', { name: 'Salvando...' });
    expect(botao).toBeDisabled();
  });

  it('clique duplo no Salvar envia uma só vez', async () => {
    const registro = prepararTela(roteiroCriacao({ 'POST /insumos': () => new Promise(() => {}) }));
    await abrirNovo();
    preencherCompleto();
    const botao = screen.getByRole('button', { name: 'Cadastrar item' });
    fireEvent.click(botao);
    // Com o envio em andamento o botão vira "Salvando..." (desabilitado): o segundo envio chega pelo formulário.
    fireEvent.submit(botao.closest('form') as HTMLFormElement);
    await waitFor(() => expect(chamadasDe(registro, 'POST')).toHaveLength(1));
  });
});

describe('foco na janela', () => {
  beforeEach(() => prepararAmbiente());

  it('Esc fecha a janela de criação sem enviar', async () => {
    const registro = prepararTela(roteiroCriacao());
    await abrirNovo();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(chamadasDe(registro, 'POST')).toHaveLength(0);
  });

  it('a janela de edição tem nome, quantidade, preço e botões com rótulo visível', async () => {
    prepararTela({ ...sessaoLogada(), 'GET /insumos': paginaDe([insumo()]) });
    const dialogo = await abrirEdicao('Farinha de trigo');
    for (const rotulo of ['Nome do item', 'Quantidade', 'Unidade', 'Preço da embalagem (R$)', 'Quantidade mínima', 'Unidade do mínimo']) {
      expect(within(dialogo).getByLabelText(rotulo)).toBeInTheDocument();
    }
    expect(within(dialogo).getByRole('button', { name: 'Salvar alterações' })).toBeInTheDocument();
  });
});
