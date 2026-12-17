import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { ultimaChamadaDe } from '../insumos/auxiliaresTeste';
import type { Veredito } from './api';
import { abrir, canal, relatorio, RESUMO, VEREDITO_WHATSAPP_GANHA } from './auxiliaresTeste';
import { fraseDoVeredito } from './veredito';

const COM_RESUMO = { 'GET /relatorios/resumo': { status: 200, corpo: RESUMO } };

const base = (parcial: Partial<Veredito>): Veredito => ({ ...VEREDITO_WHATSAPP_GANHA, ...parcial });

describe('frase do veredito', () => {
  it('Vendas diretas ganham: mostra o lucro nos dois canais e o preço para empatar', () => {
    const f = fraseDoVeredito(VEREDITO_WHATSAPP_GANHA);
    expect(f.texto).toBe('Na 99 você ganhou R$ 1,10 por dindin; no WhatsApp e balcão, R$ 2,40.');
    expect(f.detalhe).toBe('Para empatar, o dindin na 99 precisaria custar R$ 8,27.');
    expect(f.tom).toBe('ruim');
  });

  it('lucro negativo na 99 vira "perdeu", nunca um número sem sentido', () => {
    const f = fraseDoVeredito(base({ lucro_unidade_99_centavos: -668, lucro_unidade_diretas_centavos: 222 }));
    expect(f.texto).toBe('Na 99 você perdeu R$ 6,68 por dindin; no WhatsApp e balcão, R$ 2,22.');
  });

  it('99 ganha: avisa que está compensando mais', () => {
    const f = fraseDoVeredito(base({ tipo: '99_ganha', lucro_unidade_99_centavos: 300, lucro_unidade_diretas_centavos: 240, preco_empate_99_centavos: null }));
    expect(f.texto).toBe('Na 99 você ganhou R$ 3,00 por dindin; no WhatsApp e balcão, R$ 2,40.');
    expect(f.detalhe).toMatch(/a 99 está compensando mais/);
    expect(f.tom).toBe('bom');
  });

  it('sem vendas em um dos canais ou nos dois', () => {
    expect(fraseDoVeredito(base({ tipo: 'so_diretas', lucro_unidade_99_centavos: null })).texto).toBe('Neste período você só vendeu no WhatsApp e no balcão: ganhou R$ 2,40 por dindin.');
    expect(fraseDoVeredito(base({ tipo: 'so_99', lucro_unidade_diretas_centavos: null })).texto).toBe('Neste período você só vendeu pela 99: ganhou R$ 1,10 por dindin.');
    expect(fraseDoVeredito(base({ tipo: 'sem_vendas', lucro_unidade_diretas_centavos: null, lucro_unidade_99_centavos: null })).texto).toBe(
      'Ainda não há vendas neste período para comparar.'
    );
  });

  it('empate', () => {
    expect(fraseDoVeredito(base({ tipo: 'empate', diferenca_centavos: 0 })).texto).toMatch(/dá empate/);
  });
});

describe('Relatórios: dinheiro do período', () => {
  const CANAIS = { 'GET /relatorios/canais': { status: 200, corpo: relatorio() } };

  it('mostra quanto a 99 repassou, os descontos, as horas e os avisos', async () => {
    abrir('/relatorios', { ...COM_RESUMO, ...CANAIS });
    const repasse = await screen.findByRole('region', { name: 'Quanto a 99 repassou' });
    expect(repasse).toHaveTextContent(/Total pago em taxasR\$ 4,72/);
    expect(repasse).toHaveTextContent(/Repasse calculado.*R\$ 13,28/);
    expect(repasse).toHaveTextContent(/Diferença.*-R\$ 0,28/);
    expect(screen.getByTestId('total-descontos')).toHaveTextContent('R$ 2,00');
    expect(screen.getByText('1x Ninho: de R$ 5,00 por R$ 3,00')).toBeInTheDocument();
    const materiais = screen.getByRole('region', { name: 'Ingredientes e embalagens' });
    expect(materiais).toHaveTextContent(/Comprado no períodoR\$ 80,00.*Usado no período.*R\$ 30,00.*Em estoque hoje.*R\$ 50,00/);
    expect(materiais).toHaveTextContent(/Leite Ninho.*Usou R\$ 30,00 \(600 g\).*tem R\$ 50,00 \(1 kg\)/);
    expect(materiais).toHaveTextContent('1 item está com estoque negativo');
    expect(screen.getByTestId('horas-producao')).toHaveTextContent('2 h 30 min');
    expect(screen.getByTestId('conta-do-lucro')).toHaveTextContent(/Quanto você ganhou.*R\$ 23,28/);
    expect(screen.getByText(/falta o custo de Oreo/)).toBeInTheDocument();
  });

  it.each([7, 15, 30])('%i dias: consulta N dias contando hoje', async (dias) => {
    const registro = abrir('/relatorios', { ...COM_RESUMO, ...CANAIS });
    await screen.findByTestId('total-descontos');
    fireEvent.click(screen.getByRole('radio', { name: `${dias} dias` }));
    await waitFor(() => {
      const p = ultimaChamadaDe(registro, 'GET', '/relatorios/resumo')?.params as { de: string; ate: string };
      expect((Date.parse(p.ate) - Date.parse(p.de)) / 86_400_000).toBe(dias - 1);
    });
  });

  it('informar depósito envia centavos e recarrega o resumo', async () => {
    const registro = abrir('/relatorios', { ...COM_RESUMO, ...CANAIS, 'POST /financeiro/repasses-99': { status: 201, corpo: {} } });
    fireEvent.click(await screen.findByRole('button', { name: 'Informar depósito da 99' }));
    const consultas = () => registro.filter((c) => c.url.endsWith('/relatorios/resumo')).length;
    const antes = consultas();
    fireEvent.change(screen.getByLabelText('Quanto caiu na conta'), { target: { value: '1300' } });
    fireEvent.change(screen.getByLabelText('Dia do depósito'), { target: { value: '2026-11-30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar depósito' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'POST', '/financeiro/repasses-99')?.corpo).toEqual({ data: '2026-11-30', valor_centavos: 1300 }));
    await waitFor(() => expect(consultas()).toBe(antes + 1));
  });
});

describe('Relatórios', () => {
  it('mostra o veredito no topo, os cartões dos dois canais e a nota das taxas', async () => {
    abrir('/relatorios', { ...COM_RESUMO, 'GET /relatorios/canais': { status: 200, corpo: relatorio() } });
    expect(await screen.findByTestId('veredito')).toHaveTextContent('Na 99 você ganhou R$ 1,10 por dindin; no WhatsApp e balcão, R$ 2,40.');
    expect(screen.getByTestId('veredito-detalhe')).toHaveTextContent('Para empatar, o dindin na 99 precisaria custar R$ 8,27.');
    const whatsapp = screen.getByRole('region', { name: 'WhatsApp' });
    expect(whatsapp).toHaveTextContent('R$ 144,00');
    expect(whatsapp).toHaveTextContent('Entrega própria');
    // Balcão é canal próprio: sem entrega própria (e sem taxa da 99).
    const balcao = screen.getByRole('region', { name: 'Balcão' });
    expect(balcao).toHaveTextContent('R$ 90,00');
    expect(balcao).toHaveTextContent('Taxa de cartão');
    expect(balcao).not.toHaveTextContent('Entrega própria');
    const noventa = screen.getByRole('region', { name: '99Food' });
    expect(noventa).toHaveTextContent('Taxas e cupom da 99');
    expect(noventa).toHaveTextContent('R$ 44,00');
    expect(screen.getByText(/Cada venda usa as taxas do dia/)).toBeInTheDocument();
  });

  it('pede o mês atual por padrão e o mês passado ao trocar o período', async () => {
    const registro = abrir('/relatorios', { ...COM_RESUMO, 'GET /relatorios/canais': { status: 200, corpo: relatorio() } });
    await screen.findByTestId('veredito');
    const primeira = ultimaChamadaDe(registro, 'GET', '/relatorios/canais');
    expect(primeira?.params?.de).toMatch(/^\d{4}-\d{2}-01$/);
    fireEvent.click(screen.getByRole('radio', { name: 'Mês passado' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET', '/relatorios/canais')?.params?.de).not.toBe(primeira?.params?.de));
  });

  it('período escolhido: só consulta com datas válidas', async () => {
    const registro = abrir('/relatorios', { ...COM_RESUMO, 'GET /relatorios/canais': { status: 200, corpo: relatorio() } });
    await screen.findByTestId('veredito');
    fireEvent.click(screen.getByRole('radio', { name: 'Escolher' }));
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-11-10' } });
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-11-05' } });
    expect(await screen.findByText('A data inicial é depois da final.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-11-20' } });
    await waitFor(() => expect(ultimaChamadaDe(registro, 'GET', '/relatorios/canais')?.params).toEqual({ de: '2026-11-10', ate: '2026-11-20' }));
  });

  it('por sabor: lista os sabores do canal e troca para a 99', async () => {
    abrir('/relatorios', { ...COM_RESUMO, 'GET /relatorios/canais': { status: 200, corpo: relatorio() } });
    await screen.findByTestId('veredito');
    expect(screen.getByText('Ninho')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('radio', { name: '99Food' })[0]);
    expect(await screen.findByText('Oreo')).toBeInTheDocument();
  });

  it('sem vendas: mostra a frase de "sem vendas" e o simulador avisa que não há o que simular', async () => {
    const vazio = { ...relatorio(base({ tipo: 'sem_vendas', lucro_unidade_diretas_centavos: null, lucro_unidade_99_centavos: null })),
      canais: { whatsapp: canal(), balcao: canal(), '99food': canal() } };
    abrir('/relatorios', { ...COM_RESUMO, 'GET /relatorios/canais': { status: 200, corpo: vazio } });
    expect(await screen.findByTestId('veredito')).toHaveTextContent('Ainda não há vendas neste período para comparar.');
    expect(screen.getAllByText('Nenhuma venda neste canal no período.').length).toBeGreaterThan(0);
    expect(screen.getByText(/não há o que simular/)).toBeInTheDocument();
  });

  it('erro da API aparece na tela', async () => {
    abrir('/relatorios', { ...COM_RESUMO, 'GET /relatorios/canais': { status: 500, corpo: { error: 'Falhou' } } });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('simulador: depois de mexer, chama POST /relatorios/simular com os valores em pontos-base e centavos', async () => {
    const simulacao = {
      ...relatorio(), lucro_atual_centavos: 18800, lucro_99_atual_centavos: 4400, diferenca_lucro_centavos: 3000,
      total: { pedidos: 50, unidades: 100, faturamento_centavos: 64000, lucro_liquido_centavos: 21800 },
    };
    const registro = abrir('/relatorios', {
      ...COM_RESUMO,
      'GET /relatorios/canais': { status: 200, corpo: relatorio() },
      'POST /relatorios/simular': { status: 200, corpo: simulacao },
    });
    await screen.findByTestId('veredito');
    expect(ultimaChamadaDe(registro, 'POST', '/relatorios/simular')).toBeUndefined();
    fireEvent.change(screen.getByLabelText('Comissão da 99'), { target: { value: '1500' } });
    await waitFor(() => expect(ultimaChamadaDe(registro, 'POST', '/relatorios/simular')).toBeDefined(), { timeout: 3000 });
    expect(ultimaChamadaDe(registro, 'POST', '/relatorios/simular')?.corpo).toEqual({
      de: expect.stringMatching(/^\d{4}-\d{2}-01$/),
      ate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      comissao_bp: 1500,
      cupom_bp: 0,
      preco_99_centavos: 700,
    });
    expect(await screen.findByTestId('lucro-simulado')).toHaveTextContent('R$ 218,00');
  });

  it('simulador: mudar o preço envia o preço em centavos', async () => {
    const registro = abrir('/relatorios', {
      ...COM_RESUMO,
      'GET /relatorios/canais': { status: 200, corpo: relatorio() },
      'POST /relatorios/simular': { status: 200, corpo: { ...relatorio(), lucro_atual_centavos: 18800, lucro_99_atual_centavos: 4400, diferenca_lucro_centavos: 0 } },
    });
    await screen.findByTestId('veredito');
    fireEvent.change(screen.getByLabelText('Preço do dindin na 99'), { target: { value: '900' } });
    await waitFor(() => expect(ultimaChamadaDe(registro, 'POST', '/relatorios/simular')?.corpo).toMatchObject({ preco_99_centavos: 900 }), { timeout: 3000 });
  });

  it('atendente não vê a tela (rota só para dona e gerente)', async () => {
    abrir('/relatorios', {}, { id: 3, nome: 'Bruno', email: 'b@x.com', papel: 'staff', organization_id: 10, organization: { nome: 'Doces', slug: 'd' } });
    await waitFor(() => expect(screen.queryByTestId('veredito')).not.toBeInTheDocument());
    expect(screen.queryByRole('heading', { name: 'Relatórios' })).not.toBeInTheDocument();
  });
});
