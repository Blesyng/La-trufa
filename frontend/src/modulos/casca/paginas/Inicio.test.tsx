import { describe, it, expect } from 'vitest';
import { screen, within } from '@testing-library/react';
import { abrir, INICIO, USUARIO_ATENDENTE } from '../../relatorios/auxiliaresTeste';

describe('Início (painel da Camila)', () => {
  it('saúda pelo primeiro nome e mostra vendas, lucro líquido, lucro por hora, sabor campeão e fidelidade', async () => {
    abrir('/', { 'GET /relatorios/inicio': { status: 200, corpo: INICIO } });
    expect(await screen.findByRole('heading', { name: 'Olá, Ana!' })).toBeInTheDocument();
    expect(await screen.findByTestId('lucro-mes')).toHaveTextContent('R$ 188,00');
    expect(screen.getByTestId('lucro-hora')).toHaveTextContent('R$ 15,04');
    expect(screen.getByTestId('sabor-campeao')).toHaveTextContent('Ninho');
    expect(screen.getByTestId('fidelidade-mes')).toHaveTextContent('7 códigos validados de 12 gerados');
    expect(screen.getByText('Vendas de hoje').parentElement).toHaveTextContent('R$ 54,00');
    expect(screen.getByText('Vendas do mês').parentElement).toHaveTextContent('R$ 640,00');
    expect(screen.getByRole('link', { name: 'Vender' })).toHaveAttribute('href', '/vender');
  });

  it('o cartão de lucro se chama "Lucro do mês" e leva para o Financeiro', async () => {
    abrir('/', { 'GET /relatorios/inicio': { status: 200, corpo: INICIO } });
    const lucro = await screen.findByRole('link', { name: /Lucro do mês/ });
    expect(lucro).toHaveAttribute('href', '/financeiro');
    expect(lucro).toHaveTextContent('R$ 188,00');
    expect(screen.queryByText(/Lucro líquido/)).not.toBeInTheDocument();
  });

  it('encomendas de hoje e amanhã: cliente, horário e itens, link "Ver todas" e total', async () => {
    abrir('/', { 'GET /relatorios/inicio': { status: 200, corpo: INICIO } });
    const cartao = await screen.findByRole('region', { name: /Encomendas de hoje e amanhã/ });
    expect(within(cartao).getByTestId('encomendas-total')).toHaveTextContent('3');
    expect(within(cartao).getByText(/Hoje às 14:30/)).toHaveTextContent('Maria Souza');
    expect(within(cartao).getByText('3x Ninho, 2x Oreo')).toBeInTheDocument();
    expect(within(cartao).getByText(/Amanhã às 09:00/)).toBeInTheDocument();
    expect(within(cartao).getByText('E mais 1 encomenda.')).toBeInTheDocument();
    expect(within(cartao).getByRole('link', { name: 'Ver todas' })).toHaveAttribute('href', '/encomendas?filtro=hoje');
  });

  it('sem encomendas: diz que não há; encomendas e Vender vêm antes do lucro', async () => {
    abrir('/', { 'GET /relatorios/inicio': { status: 200, corpo: { ...INICIO, encomendas: { total: 0, itens: [] } } } });
    expect(await screen.findByTestId('encomendas-vazio')).toHaveTextContent('Nenhuma encomenda para hoje nem para amanhã.');
    const vender = screen.getByRole('link', { name: 'Vender' });
    const encomendas = screen.getByRole('region', { name: /Encomendas de hoje e amanhã/ });
    const lucro = screen.getByTestId('lucro-mes');
    expect(vender.compareDocumentPosition(encomendas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(encomendas.compareDocumentPosition(lucro) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('alerta de estoque baixo leva para a Despensa', async () => {
    abrir('/', { 'GET /relatorios/inicio': { status: 200, corpo: INICIO } });
    const alerta = await screen.findByRole('region', { name: 'Estoque baixo' });
    expect(within(alerta).getByText('Leite Ninho')).toBeInTheDocument();
    expect(within(alerta).getByRole('link', { name: 'Ver na Despensa' })).toHaveAttribute('href', '/despensa');
  });

  it('sem alertas de estoque, a seção não aparece', async () => {
    abrir('/', { 'GET /relatorios/inicio': { status: 200, corpo: { ...INICIO, alertas_estoque: [] } } });
    await screen.findByTestId('lucro-mes');
    expect(screen.queryByRole('region', { name: 'Estoque baixo' })).not.toBeInTheDocument();
  });

  it('lucro negativo aparece como negativo, com aviso', async () => {
    abrir('/', { 'GET /relatorios/inicio': { status: 200, corpo: { ...INICIO, lucro_liquido_mes_centavos: -675, lucro_por_hora_centavos: null } } });
    expect(await screen.findByTestId('lucro-mes')).toHaveTextContent('-R$ 6,75');
    expect(screen.getByText(/No vermelho/)).toBeInTheDocument();
    expect(screen.getByTestId('lucro-hora')).toHaveTextContent('—');
  });

  it('atendente recebe só vendas: sem lucro líquido nem lucro por hora', async () => {
    const restrito: Partial<typeof INICIO> = { ...INICIO, restrito: true };
    delete restrito.lucro_liquido_mes_centavos;
    delete restrito.lucro_por_hora_centavos;
    delete restrito.horas_trabalhadas_mes;
    abrir('/', { 'GET /relatorios/inicio': { status: 200, corpo: restrito } }, USUARIO_ATENDENTE);
    expect(await screen.findByRole('heading', { name: 'Olá, Bruno!' })).toBeInTheDocument();
    await screen.findByTestId('sabor-campeao');
    // Atendente vê as encomendas (sem valores), mas não o lucro.
    expect(screen.getByRole('region', { name: /Encomendas de hoje e amanhã/ })).toBeInTheDocument();
    expect(screen.queryByTestId('lucro-mes')).not.toBeInTheDocument();
    expect(screen.queryByTestId('lucro-hora')).not.toBeInTheDocument();
  });

  it('falha da API: mostra o aviso e mantém a saudação e o botão Vender', async () => {
    abrir('/', { 'GET /relatorios/inicio': { status: 500, corpo: { error: 'Erro' } } });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Olá, Ana!' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vender' })).toBeInTheDocument();
  });
});
