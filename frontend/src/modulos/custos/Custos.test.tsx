import { describe, it, expect } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ultimaChamadaDe } from '../insumos/auxiliaresTeste';
import { CONFIG, DESPENSA, FICHA_PRODUTO, PRODUTO, RECEITA, abrir } from './auxiliaresTeste';

describe('Custos e taxas', () => {
  it('mostra os valores salvos: hora, gás/luz/água, pagamento, margem e as taxas da 99Food', async () => {
    abrir('/custos', { 'GET /custos/config': { status: 200, corpo: CONFIG } });
    expect(await screen.findByLabelText('Valor da sua hora de trabalho')).toHaveValue('20,00');
    expect(screen.getByLabelText('Gás, luz e água (%)')).toHaveValue('10');
    expect(screen.getByLabelText('Taxa de pagamento (%)')).toHaveValue('2');
    expect(screen.getByLabelText('Custo da entrega própria, por pedido')).toHaveValue('5,00');
    expect(screen.getByLabelText('Margem desejada (%)')).toHaveValue('30');
    expect(screen.getByLabelText('Comissão da 99 (%)')).toHaveValue('23');
    expect(screen.getByLabelText('Taxa de pagamento online (%)')).toHaveValue('0');
    expect(screen.getByLabelText('Taxa fixa por pedido')).toHaveValue('0,00');
    expect(screen.getByLabelText('Mensalidade da 99')).toHaveValue('0,00');
    expect(screen.getByLabelText('Cupom ou desconto que você banca (%)')).toHaveValue('0');
  });

  it('salva em centavos e pontos-base inteiros (R$ 25,00 = 2500; 23,5% = 2350)', async () => {
    const registro = abrir('/custos', {
      'GET /custos/config': { status: 200, corpo: CONFIG },
      'PUT /custos/config': { status: 200, corpo: CONFIG },
    });
    fireEvent.change(await screen.findByLabelText('Valor da sua hora de trabalho'), { target: { value: '2500' } });
    fireEvent.change(screen.getByLabelText('Comissão da 99 (%)'), { target: { value: '23,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar custos e taxas' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'PUT', '/custos/config')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'PUT', '/custos/config')?.corpo).toEqual({
      valor_hora_centavos: 2500,
      gas_luz_agua_bp: 1000,
      taxa_pagamento_bp: 200,
      entrega_propria_centavos: 500,
      unidades_por_pedido: 10,
      margem_desejada_bp: 3000,
      comissao_99_bp: 2350,
      taxa_pagamento_99_bp: 0,
      taxa_fixa_99_centavos: 0,
      mensalidade_99_centavos: 0,
      cupom_99_bp: 0,
    });
  });

  it('percentual inválido mostra o erro no campo e não envia nada', async () => {
    const registro = abrir('/custos', { 'GET /custos/config': { status: 200, corpo: CONFIG } });
    fireEvent.change(await screen.findByLabelText('Margem desejada (%)'), { target: { value: '3,555' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar custos e taxas' }));
    expect(await screen.findByText(/Use um número de 0 a 100/)).toBeInTheDocument();
    expect(ultimaChamadaDe(registro, 'PUT', '/custos/config')).toBeUndefined();
  });

  it('taxas da 99 que somam 100% ou mais são recusadas antes de enviar', async () => {
    const registro = abrir('/custos', { 'GET /custos/config': { status: 200, corpo: CONFIG } });
    fireEvent.change(await screen.findByLabelText('Comissão da 99 (%)'), { target: { value: '80' } });
    fireEvent.change(screen.getByLabelText('Cupom ou desconto que você banca (%)'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar custos e taxas' }));
    expect(await screen.findByText(/somam 100% ou mais/)).toBeInTheDocument();
    expect(ultimaChamadaDe(registro, 'PUT', '/custos/config')).toBeUndefined();
  });

  it('sem configuração salva, avisa que valem os padrões', async () => {
    abrir('/custos', { 'GET /custos/config': { status: 200, corpo: { ...CONFIG, configurado: false } } });
    expect(await screen.findByText(/Ainda não salvou/)).toBeInTheDocument();
  });
});

describe('Sabores (lista de produtos)', () => {
  it('cartões com preço no WhatsApp e na 99, lucro de cada canal e alerta quando o lucro é negativo', async () => {
    const ruim = { ...PRODUTO, id: 8, nome: 'Dindin de Oreo', preco_99food_efetivo_centavos: 150, lucro_99food_centavos: -22 };
    abrir('/sabores', { 'GET /produtos': { status: 200, corpo: { items: [PRODUTO, ruim], total: 2, page: 1, limit: 100 } } });
    const bom = await screen.findByRole('link', { name: 'Abrir ficha de Dindin de Ninho' });
    expect(within(bom).getByText('R$ 6,00')).toBeInTheDocument();
    expect(within(bom).getByText('R$ 8,00')).toBeInTheDocument();
    expect(within(bom).getByText('lucro R$ 4,51')).toBeInTheDocument();
    expect(within(bom).getByText('lucro R$ 4,79')).toBeInTheDocument();
    const mau = screen.getByRole('link', { name: 'Abrir ficha de Dindin de Oreo' });
    expect(within(mau).getByText('lucro -R$ 0,22')).toBeInTheDocument();
  });

  it('a busca filtra pelo nome e há atalho para Novo sabor', async () => {
    abrir('/sabores', {
      'GET /produtos': { status: 200, corpo: { items: [PRODUTO, { ...PRODUTO, id: 9, nome: 'Dindin de Morango' }], total: 2, page: 1, limit: 100 } },
    });
    await screen.findByRole('link', { name: 'Abrir ficha de Dindin de Ninho' });
    expect(screen.getByRole('link', { name: 'Novo sabor' })).toHaveAttribute('href', '/sabores/novo');
    fireEvent.change(screen.getByLabelText('Buscar sabor'), { target: { value: 'morango' } });
    expect(screen.queryByRole('link', { name: 'Abrir ficha de Dindin de Ninho' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir ficha de Dindin de Morango' })).toBeInTheDocument();
  });

  it('mostra badge de estoque no freezer e destaca alerta quando está abaixo ou igual ao mínimo', async () => {
    const baixo = { ...PRODUTO, id: 10, nome: 'Dindin de Paçoca', saldo_unidades: 3, estoque_minimo: 5 };
    const semMinimo = { ...PRODUTO, id: 11, nome: 'Dindin de Uva', saldo_unidades: 0, estoque_minimo: 0 };
    abrir('/sabores', {
      'GET /produtos': { status: 200, corpo: { items: [PRODUTO, baixo, semMinimo], total: 3, page: 1, limit: 100 } },
    });

    const normal = await screen.findByRole('link', { name: 'Abrir ficha de Dindin de Ninho' });
    expect(within(normal).getByText('12 no freezer')).toBeInTheDocument();
    expect(within(normal).queryByText(/repor/i)).not.toBeInTheDocument();

    const alertaCard = screen.getByRole('link', { name: 'Abrir ficha de Dindin de Paçoca' });
    expect(within(alertaCard).getByText('3 no freezer')).toBeInTheDocument();
    expect(within(alertaCard).getByText(/repor/i)).toBeInTheDocument();

    const zeroSemMinimo = screen.getByRole('link', { name: 'Abrir ficha de Dindin de Uva' });
    expect(within(zeroSemMinimo).getByText('0 no freezer')).toBeInTheDocument();
    expect(within(zeroSemMinimo).queryByText(/repor/i)).not.toBeInTheDocument();
  });
});

describe('Ficha do produto', () => {
  const roteiro = {
    'GET /produtos/7': { status: 200, corpo: PRODUTO },
    'GET /receitas/1': { status: 200, corpo: RECEITA },
    'GET /receitas': { status: 200, corpo: { items: [RECEITA], total: 1, page: 1, limit: 100 } },
    'GET /insumos': DESPENSA,
    'POST /produtos/simular': { status: 200, corpo: FICHA_PRODUTO },
  };

  it('abre o custo por unidade em partes e os dois canais com lucro e margem', async () => {
    abrir('/sabores/7', roteiro);
    expect(await screen.findByText('Custo por unidade', { selector: 'dt' })).toBeInTheDocument();
    expect(screen.getByText('Ingredientes').nextElementSibling).toHaveTextContent('R$ 0,60');
    expect(screen.getByText('Embalagem').nextElementSibling).toHaveTextContent('R$ 0,15');
    expect(screen.getByText('Mão de obra').nextElementSibling).toHaveTextContent('R$ 0,50');
    expect(screen.getByText('Gás, luz e água').nextElementSibling).toHaveTextContent('R$ 0,13');
    const total = screen.getAllByText('Custo por unidade', { selector: 'dt' })[0];
    expect(total.nextElementSibling).toHaveTextContent('R$ 1,38');
    const whats = screen.getByRole('region', { name: 'Quanto cobrar e quanto sobra' });
    expect(within(whats).getByLabelText('Seu preço no WhatsApp')).toHaveValue('6,00');
    expect(within(whats).getByText('R$ 4,51')).toBeInTheDocument();
    expect(within(whats).getByText('75,08%')).toBeInTheDocument();
    expect(within(whats).getByText('R$ 4,79')).toBeInTheDocument();
    expect(within(whats).getByText('59,81%')).toBeInTheDocument();
    expect(within(whats).getByText('R$ 2,03')).toBeInTheDocument(); // sugerido WhatsApp
    expect(within(whats).getByText('R$ 7,64')).toBeInTheDocument(); // sugerido 99
    expect(screen.getByText(/Na 99 você ganha R\$ 0,28 a mais/)).toBeInTheDocument();
    expect(screen.queryByText(/Abaixo de 10%/)).not.toBeInTheDocument();
  });

  it('aviso vermelho quando o lucro na 99 é negativo', async () => {
    const ficha = {
      ...FICHA_PRODUTO,
      canais: {
        ...FICHA_PRODUTO.canais,
        food99: { preco_centavos: 150, preco_sugerido_centavos: 764, lucro_centavos: -22, margem_percentual: -14.67, aviso: 'prejuizo' },
      },
    };
    abrir('/sabores/7', { ...roteiro, 'GET /produtos/7': { status: 200, corpo: { ...PRODUTO, ficha } }, 'POST /produtos/simular': { status: 200, corpo: ficha } });
    expect(await screen.findByText(/Na 99 você perde R\$ 0,22 em cada unidade vendida/)).toBeInTheDocument();
  });

  it('aviso quando a margem na 99 fica abaixo de 10%', async () => {
    const ficha = {
      ...FICHA_PRODUTO,
      canais: {
        ...FICHA_PRODUTO.canais,
        food99: { preco_centavos: 200, preco_sugerido_centavos: 764, lucro_centavos: 17, margem_percentual: 8.25, aviso: 'margem_baixa' },
      },
    };
    abrir('/sabores/7', { ...roteiro, 'GET /produtos/7': { status: 200, corpo: { ...PRODUTO, ficha } }, 'POST /produtos/simular': { status: 200, corpo: ficha } });
    expect(await screen.findByText(/sobra só R\$ 0,17 por unidade \(8,25%\)\. Abaixo de 10%/)).toBeInTheDocument();
  });

  it('ao digitar o preço, simula no servidor (sem gravar) com os preços em reais como texto', async () => {
    const registro = abrir('/sabores/7', roteiro);
    const campo = await screen.findByLabelText('Seu preço no WhatsApp');
    fireEvent.change(campo, { target: { value: '650' } });
    await waitFor(() => {
      const corpo = ultimaChamadaDe(registro, 'POST', '/produtos/simular')?.corpo;
      expect(corpo).toEqual({ receita_id: 1, preco: '6,50', preco_99food: '8,00' });
    }, { timeout: 3000 });
    expect(ultimaChamadaDe(registro, 'PATCH', '/produtos/7')).toBeUndefined();
  });

  it('"Usar o sugerido" preenche o preço do canal com o sugerido do servidor', async () => {
    abrir('/sabores/7', roteiro);
    await screen.findByLabelText('Seu preço no WhatsApp');
    const botoes = screen.getAllByRole('button', { name: 'Usar o sugerido' });
    fireEvent.click(botoes[0]);
    expect(screen.getByLabelText('Seu preço no WhatsApp')).toHaveValue('2,03');
  });

  it('"Usar o sugerido" da 99 desmarca "mesmo preço", mostra o campo e salva o preço próprio', async () => {
    const registro = abrir('/sabores/7', { ...roteiro, 'PATCH /produtos/7': { status: 200, corpo: PRODUTO } });
    await screen.findByLabelText('Seu preço no WhatsApp');
    const igual = screen.getByLabelText('Cobrar o mesmo preço do WhatsApp na 99');
    fireEvent.click(igual);
    expect(igual).toBeChecked();
    const botoes = screen.getAllByRole('button', { name: 'Usar o sugerido' });
    fireEvent.click(botoes[botoes.length - 1]);
    expect(igual).not.toBeChecked();
    const valor = (screen.getByLabelText('Seu preço na 99') as HTMLInputElement).value;
    fireEvent.click(screen.getByRole('button', { name: 'Salvar sabor' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'PATCH', '/produtos/7')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'PATCH', '/produtos/7')?.corpo).toMatchObject({ preco_99food: valor });
  });

  it('salvar envia preço do WhatsApp e da 99; marcar "mesmo preço" envia preco_99food null', async () => {
    const registro = abrir('/sabores/7', { ...roteiro, 'PATCH /produtos/7': { status: 200, corpo: PRODUTO } });
    await screen.findByLabelText('Seu preço no WhatsApp');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar sabor' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'PATCH', '/produtos/7')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'PATCH', '/produtos/7')?.corpo).toEqual({
      nome: 'Dindin de Ninho',
      receita_id: 1,
      preco: '6,00',
      preco_99food: '8,00',
    });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cobrar o mesmo preço do WhatsApp na 99' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar sabor' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'PATCH', '/produtos/7')?.corpo).toMatchObject({ preco_99food: null }));
  });

  it('botão de orçamento abre o WhatsApp com o texto do sistema antigo', async () => {
    abrir('/sabores/7', roteiro);
    const link = await screen.findByRole('link', { name: 'Orçamento no WhatsApp' });
    const url = decodeURIComponent(link.getAttribute('href') ?? '');
    expect(url).toContain('*Orçamento: Dindin de Ninho*');
    expect(url).toContain('*Rendimento:* 20 unidades');
    expect(url).toContain('*Custo Unitário:* R$ 1,38');
    expect(url).toContain('*Preço de Venda:* R$ 6,00');
    expect(url).toContain('_Gerado por La Truffa Doces_');
  });

  it('escalonar ×3 mostra a lista de compras do lote triplicado', async () => {
    abrir('/sabores/7', roteiro);
    expect(await screen.findByText('Lista de compras para 20 itens')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '×3' }));
    expect(screen.getByText('Lista de compras para 60 itens')).toBeInTheDocument();
    expect(screen.getByText('1.185 g')).toBeInTheDocument();
    expect(screen.getByText('60 un')).toBeInTheDocument();
    expect(screen.getByText(/comprar 3 embalagens de 395 g/)).toBeInTheDocument();
  });

  it('sabor novo: sem receita não há custo; escolher a receita carrega e preenche o nome', async () => {
    const registro = abrir('/sabores/novo', roteiro);
    const seletor = await screen.findByLabelText('Receita');
    expect(screen.getByText('Escolha a receita para ver quanto custa cada unidade.')).toBeInTheDocument();
    fireEvent.change(seletor, { target: { value: '1' } });
    await waitFor(() => expect(screen.getByLabelText('Nome do sabor')).toHaveValue('Dindin de Ninho'));
    expect(screen.getByRole('button', { name: 'Cadastrar sabor' })).toBeInTheDocument();
    expect(registro.some((c) => c.metodo === 'GET' && c.url === '/receitas/1')).toBe(true);
  });

  it('staff vê a ficha sem salvar nem tirar o sabor', async () => {
    abrir('/sabores/7', {
      ...roteiro,
      'GET /auth/session': { status: 200, corpo: { user: { id: 3, nome: 'Bruno', email: 'b@x.com', papel: 'staff', organization_id: 10, organization: { nome: 'L', slug: 'l' } } } },
    });
    await screen.findByLabelText('Seu preço no WhatsApp');
    expect(screen.queryByRole('button', { name: 'Salvar sabor' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Seu preço no WhatsApp')).toBeDisabled();
  });

  it('trocar de receita atualiza o nome automaticamente até o usuário editar manualmente', async () => {
    const receitaMorango = { ...RECEITA, id: 2, nome: 'Dindin de Morango' };
    abrir('/sabores/novo', {
      ...roteiro,
      'GET /receitas': { status: 200, corpo: { items: [RECEITA, receitaMorango], total: 2, page: 1, limit: 100 } },
      'GET /receitas/2': { status: 200, corpo: receitaMorango },
    });
    const seletor = await screen.findByLabelText('Receita');
    const campoNome = screen.getByLabelText('Nome do sabor');

    fireEvent.change(seletor, { target: { value: '1' } });
    await waitFor(() => expect(campoNome).toHaveValue('Dindin de Ninho'));

    fireEvent.change(seletor, { target: { value: '2' } });
    await waitFor(() => expect(campoNome).toHaveValue('Dindin de Morango'));

    fireEvent.change(campoNome, { target: { value: 'Dindin Gourmet de Morango' } });
    fireEvent.change(seletor, { target: { value: '1' } });
    await waitFor(() => expect(seletor).toHaveValue('1'));
    expect(campoNome).toHaveValue('Dindin Gourmet de Morango');
  });

  it('autocomplete de sabor mostra chips rápidos quando vazio e filtra sem acento ao digitar', async () => {
    abrir('/sabores/novo', roteiro);
    const campoNome = await screen.findByLabelText('Nome do sabor');
    const regiaoChips = screen.getByRole('region', { name: 'Sugestões rápidas de sabor' });
    expect(within(regiaoChips).getByRole('button', { name: 'Dindin de Ninho' })).toBeInTheDocument();

    fireEvent.change(campoNome, { target: { value: 'maracuja' } });
    const lista = screen.getByRole('listbox', { name: 'Sugestões de sabor' });
    fireEvent.click(within(lista).getByRole('option', { name: /Maracujá/ }));
    expect(campoNome).toHaveValue('Maracujá');
  });

  it('assistente IA preenche nome, receita vinculada e preços do WhatsApp e da 99Food', async () => {
    const registro = abrir('/sabores/novo', {
      ...roteiro,
      'POST /ia/preencher': {
        status: 200,
        corpo: {
          modo: 'local',
          aviso: null,
          tipo: 'sabor',
          sugestao: {
            nome: 'Dindin de Ninho Gourmet',
            categoria: 'Dindins — Especiais',
            preco_whatsapp_centavos: 800,
            preco_99_centavos: 1100,
            descricao: null,
            receita_id: 1,
            receita_nome: 'Dindin de Ninho',
          },
        },
      },
    });
    await screen.findByLabelText('Nome do sabor');
    fireEvent.click(screen.getByRole('button', { name: 'Preencher com IA' }));
    fireEvent.change(screen.getByLabelText('Descreva o sabor para venda'), {
      target: { value: 'Dindin de Ninho Gourmet R$ 8,00 no WhatsApp e R$ 11,00 na 99' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Preencher campos' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Preencher o formulário' }));

    await waitFor(() => expect(screen.getByLabelText('Nome do sabor')).toHaveValue('Dindin de Ninho Gourmet'));
    expect(screen.getByLabelText('Receita')).toHaveValue('1');
    expect(screen.getByLabelText('Seu preço no WhatsApp')).toHaveValue('8,00');
    expect(screen.getByLabelText('Seu preço na 99')).toHaveValue('11,00');
    expect(ultimaChamadaDe(registro, 'POST', '/ia/preencher')?.corpo).toEqual({
      tipo: 'sabor',
      texto: 'Dindin de Ninho Gourmet R$ 8,00 no WhatsApp e R$ 11,00 na 99',
    });
  });

  it('mostra o saldo no freezer e envia estoque_minimo quando preenchido', async () => {
    const registro = abrir('/sabores/7', {
      ...roteiro,
      'PATCH /produtos/7': { status: 200, corpo: { ...PRODUTO, estoque_minimo: 15 } },
    });
    expect(await screen.findByText('12 unidades no freezer')).toBeInTheDocument();
    const campoMinimo = screen.getByLabelText('Estoque mínimo no freezer');
    expect(campoMinimo).toHaveValue('5');

    fireEvent.change(campoMinimo, { target: { value: '15' } });
    expect(screen.getByText('Abaixo do mínimo (15)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Salvar sabor' }));
    await waitFor(() => expect(ultimaChamadaDe(registro, 'PATCH', '/produtos/7')).toBeDefined());
    expect(ultimaChamadaDe(registro, 'PATCH', '/produtos/7')?.corpo).toMatchObject({
      estoque_minimo: 15,
    });
  });
});
