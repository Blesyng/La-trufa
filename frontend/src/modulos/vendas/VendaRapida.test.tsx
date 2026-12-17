import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import VendaRapida from './VendaRapida';
import { api as clienteHttp } from '../../services/apiClient';
import {
  conectarImpressoraBluetooth,
  desconectarImpressora,
  SERVICOS_BLE_IMPRESSORA,
} from '../fidelidade/impressao/impressoraTermica';
import type { ProdutoVenda } from './dominio';

vi.mock('../../services/apiClient', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

const PRODUTOS: ProdutoVenda[] = [
  { id: 1, nome: 'Ninho', preco_centavos: 600, preco_99food_centavos: 750, saldo_unidades: 12 },
  { id: 2, nome: 'Oreo', preco_centavos: 600, saldo_unidades: 0 },
];

const http = vi.mocked(clienteHttp);
type Rota = (corpo: unknown) => unknown;
let rotasPost: Record<string, Rota>;

const erroHttp = (status: number, error: string) => Promise.reject({ response: { status, data: { error } } });

/** Resposta da venda rápida: o pedido já pago e entregue. */
const venda = (total_centavos: number) => ({ data: { repetido: false, pedido: { id: 77, numero: 12, total_centavos } } });

/** Chamadas POST feitas a uma URL, só os corpos. */
const corpos = (url: string) => http.post.mock.calls.filter((c) => c[0] === url).map((c) => c[1]);

function definirBluetooth(valor: unknown) {
  Object.defineProperty(navigator, 'bluetooth', {
    value: valor,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  rotasPost = {
    '/pedidos/venda-rapida': () => venda(600),
    '/fidelidade/codigos': () => ({ data: { codigos: [{ codigo: 'K7M2', expira_em: '2026-12-15T15:00:00.000Z' }] } }),
  };
  http.get.mockResolvedValue({ data: { items: PRODUTOS, total: 2, page: 1, limit: 100 } });
  http.post.mockImplementation(((url: string, corpo: unknown) => {
    const rota = rotasPost[url];
    return rota ? Promise.resolve(rota(corpo)) : erroHttp(404, 'Não encontrado');
  }) as never);
});

afterEach(async () => {
  await desconectarImpressora();
  definirBluetooth(undefined);
  vi.restoreAllMocks();
});

async function abrir() {
  render(
    <MemoryRouter>
      <VendaRapida />
    </MemoryRouter>
  );
  await screen.findByText('Ninho');
}

const mudarPreco = () => fireEvent.click(screen.getByRole('button', { name: 'Mudar preço' }));
const registrarVenda = () => fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
const mais = (nome: string) => fireEvent.click(screen.getByRole('button', { name: `Colocar um ${nome}` }));

describe('venda rápida: grade, estoque e preço editável', () => {
  it('exibe badge discreta de saldo do freezer apenas quando saldo_unidades > 0', async () => {
    await abrir();
    expect(screen.getByLabelText('12 unidades no freezer')).toBeInTheDocument();
    expect(screen.queryByLabelText('0 unidades no freezer')).not.toBeInTheDocument();
  });

  it('soma sabores e quantidades e mantém o botão desligado sem itens', async () => {
    await abrir();
    expect(screen.queryByRole('button', { name: 'Registrar' })).not.toBeInTheDocument();
    mais('Ninho');
    mais('Ninho');
    mais('Oreo');
    expect(screen.getByTestId('total-venda')).toHaveTextContent('R$ 18,00');
    expect(screen.getByRole('button', { name: 'Registrar' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar um Ninho' }));
    expect(screen.getByTestId('total-venda')).toHaveTextContent('R$ 12,00');
  });

  it('trocar para 99Food usa o preço da 99 quando existe e mostra o campo do nº do pedido', async () => {
    await abrir();
    mais('Ninho');
    mais('Oreo');
    expect(screen.queryByPlaceholderText(/Nº do pedido na 99/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '99Food' }));
    // Ninho a 7,50 (preço da 99) + Oreo sem preço da 99 (fica 6,00).
    expect(screen.getByTestId('total-venda')).toHaveTextContent('R$ 13,50');
    expect(screen.getByPlaceholderText(/Nº do pedido na 99/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'WhatsApp' }));
    expect(screen.getByTestId('total-venda')).toHaveTextContent('R$ 12,00');
  });

  it('permite editar o preço de um sabor, indica alteração, recalcula total, restaura e envia preco_praticado', async () => {
    rotasPost['/pedidos/venda-rapida'] = () => venda(1600);
    await abrir();
    expect(screen.queryByText('Preço desta venda')).not.toBeInTheDocument();

    mais('Ninho');
    mais('Ninho');
    mais('Oreo');
    expect(screen.getByText('Preço desta venda')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Preço de Ninho/)).not.toBeInTheDocument();
    mudarPreco();

    const campoNinho = screen.getByLabelText(/Preço de Ninho/);
    expect(campoNinho).toHaveValue('6,00');

    // R$ 5,00 nas duas unidades do Ninho (2 × 5,00 + 1 × 6,00 = R$ 16,00)
    fireEvent.change(campoNinho, { target: { value: '5,00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Todas' }));
    expect(screen.getByText('Preço alterado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fechar preço' })).not.toBeInTheDocument();
    expect(screen.getByTestId('total-venda')).toHaveTextContent('R$ 16,00');

    // Restaurar volta para o padrão do canal (R$ 18,00)
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar preço de Ninho' }));
    expect(screen.queryByText('Preço alterado')).not.toBeInTheDocument();
    expect(campoNinho).toHaveValue('6,00');
    expect(screen.getByTestId('total-venda')).toHaveTextContent('R$ 18,00');

    // Altera novamente e registra a venda para conferir o payload
    fireEvent.change(campoNinho, { target: { value: '5,00' } });
    registrarVenda();
    expect(await screen.findByText('Venda registrada!')).toBeInTheDocument();

    expect(corpos('/pedidos/venda-rapida')).toEqual([
      {
        canal: 'whatsapp',
        tipo_entrega: 'retirada',
        forma: 'pix',
        chave_idempotencia: expect.any(String),
        itens: [
          { product_id: 1, quantidade: 2, preco_praticado: '5,00' },
          { product_id: 2, quantidade: 1 },
        ],
      },
    ]);
  });

  it('desconto em 1 de 4: só uma unidade sai pelo preço novo', async () => {
    await abrir();
    for (let i = 0; i < 4; i += 1) mais('Ninho');
    mudarPreco();
    fireEvent.change(screen.getByLabelText(/Preço de Ninho/), { target: { value: '4,00' } });
    expect(screen.getByRole('group', { name: 'Unidades de Ninho com o preço novo' })).toHaveTextContent(/1 de 4 com este preço.*3 × R\$ 6,00 \+ 1 × R\$ 4,00/);
    expect(screen.getByTestId('total-venda')).toHaveTextContent('R$ 22,00');
    expect(screen.getByTestId('desconto-venda')).toHaveTextContent('desconto de R$ 2,00');
    registrarVenda();
    await screen.findByText('Venda registrada!');
    expect(corpos('/pedidos/venda-rapida')[0]).toMatchObject({
      itens: [{ product_id: 1, quantidade: 3 }, { product_id: 1, quantidade: 1, preco_praticado: '4,00' }],
    });
  });

  it('99Food: envia o cupom e recusa cupom maior que a venda', async () => {
    await abrir();
    mais('Ninho');
    fireEvent.click(screen.getByRole('radio', { name: '99Food' }));
    const cupom = screen.getByLabelText('Cupom que você bancou (R$)');
    fireEvent.change(cupom, { target: { value: '8,00' } });
    registrarVenda();
    expect(await screen.findByText(/Cupom da 99 inválido/)).toBeInTheDocument();
    expect(corpos('/pedidos/venda-rapida')).toHaveLength(0);
    fireEvent.change(cupom, { target: { value: '2,00' } });
    registrarVenda();
    await screen.findByText('Venda registrada!');
    expect(corpos('/pedidos/venda-rapida')[0]).toMatchObject({ cupom_99: '2,00' });
  });

  it('trocar de canal sincroniza itens não editados e mantém preço editado manualmente', async () => {
    await abrir();
    mais('Ninho');
    mais('Oreo');
    mudarPreco();

    const campoNinho = screen.getByLabelText(/Preço de Ninho/);
    const campoOreo = screen.getByLabelText(/Preço de Oreo/);
    fireEvent.change(campoOreo, { target: { value: '5,50' } });
    expect(screen.getByTestId('total-venda')).toHaveTextContent('R$ 11,50');

    fireEvent.click(screen.getByRole('radio', { name: '99Food' }));
    // Ninho (não editado) sincroniza para 7,50; Oreo (editado) permanece 5,50 -> R$ 13,00.
    expect(campoNinho).toHaveValue('7,50');
    expect(campoOreo).toHaveValue('5,50');
    expect(screen.getByTestId('total-venda')).toHaveTextContent('R$ 13,00');
  });

  it('impede registrar com preço digitado inválido', async () => {
    await abrir();
    mais('Ninho');
    mudarPreco();
    fireEvent.change(screen.getByLabelText(/Preço de Ninho/), { target: { value: 'abc' } });
    registrarVenda();

    expect(screen.getByText(/Preço inválido em Ninho/)).toBeInTheDocument();
    expect(corpos('/pedidos/venda-rapida')).toEqual([]);
  });
});

describe('venda rápida: registrar', () => {
  it('na 99Food só manda preco_praticado quando o preço editado difere do preço do canal', async () => {
    rotasPost['/pedidos/venda-rapida'] = () => venda(800);
    await abrir();
    mais('Ninho');
    fireEvent.click(screen.getByRole('radio', { name: '99Food' }));
    mudarPreco();
    fireEvent.change(screen.getByLabelText(/Preço de Ninho/), { target: { value: '8,00' } });
    registrarVenda();
    expect(await screen.findByText('Venda registrada!')).toBeInTheDocument();
    expect(corpos('/pedidos/venda-rapida')[0]).toMatchObject({ itens: [{ product_id: 1, quantidade: 1, preco_praticado: '8,00' }] });
  });

  it('recusa preço zero ou acima de R$ 10.000,00 com mensagem clara', async () => {
    await abrir();
    mais('Ninho');
    mudarPreco();
    fireEvent.change(screen.getByLabelText(/Preço de Ninho/), { target: { value: '0' } });
    registrarVenda();
    expect(screen.getByText(/precisa ser maior que zero/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Preço de Ninho/), { target: { value: '10000,01' } });
    registrarVenda();
    expect(screen.getByText(/passa do máximo de R\$ 10\.000,00/)).toBeInTheDocument();
    expect(corpos('/pedidos/venda-rapida')).toEqual([]);
  });

  it('99Food: manda canal, preço praticado e nº do pedido; paga e entrega; mostra o código grande', async () => {
    rotasPost['/pedidos/venda-rapida'] = () => venda(1350);
    await abrir();
    mais('Ninho');
    mais('Oreo');
    fireEvent.click(screen.getByRole('radio', { name: '99Food' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Dinheiro' }));
    fireEvent.change(screen.getByPlaceholderText(/Nº do pedido na 99/), { target: { value: ' 99-555 ' } });
    registrarVenda();

    expect(await screen.findByText('Venda registrada!')).toBeInTheDocument();
    expect(corpos('/pedidos/venda-rapida')).toEqual([
      {
        canal: '99food',
        tipo_entrega: 'retirada',
        forma: 'dinheiro',
        chave_idempotencia: expect.any(String),
        codigo_externo: '99-555',
        cupom_99: '0,00',
        itens: [
          { product_id: 1, quantidade: 1 },
          { product_id: 2, quantidade: 1 },
        ],
      },
    ]);
    expect(corpos('/fidelidade/codigos')).toEqual([{ pedido_id: 77 }]);
    expect(screen.getByRole('img', { name: /K 7 M 2/ })).toBeInTheDocument();
    expect(screen.getByText('Escreva no dindin')).toBeInTheDocument();
    expect(screen.getByText('Válido até 15/12')).toBeInTheDocument();
    // Só três ações; conectar impressora mora em Ferramentas.
    const acoes = ['Enviar no WhatsApp', 'Imprimir', 'Nova venda'];
    for (const nome of acoes) expect(screen.getByRole('button', { name: nome })).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(acoes.length);
  });

  it('WhatsApp sem preço da 99: não manda preço praticado', async () => {
    await abrir();
    mais('Ninho');
    registrarVenda();
    await screen.findByText('Venda registrada!');
    expect(corpos('/pedidos/venda-rapida')).toEqual([
      { canal: 'whatsapp', tipo_entrega: 'retirada', forma: 'pix', chave_idempotencia: expect.any(String), itens: [{ product_id: 1, quantidade: 1 }] },
    ]);
  });

  it('Nova venda volta para a grade zerada e limpa preços editados', async () => {
    await abrir();
    mais('Oreo');
    mudarPreco();
    fireEvent.change(screen.getByLabelText(/Preço de Oreo/), { target: { value: '4,50' } });
    registrarVenda();
    fireEvent.click(await screen.findByRole('button', { name: 'Nova venda' }));
    expect(await screen.findByRole('radio', { name: 'WhatsApp' })).toBeInTheDocument();
    expect(screen.queryByTestId('total-venda')).not.toBeInTheDocument();
    mais('Oreo');
    expect(screen.queryByLabelText(/Preço de Oreo/)).not.toBeInTheDocument();
    mudarPreco();
    expect(screen.getByLabelText(/Preço de Oreo/)).toHaveValue('6,00');
  });

  it('código indisponível (rota da Fidelidade responde 404): a venda aparece registrada com o aviso, sem quebrar', async () => {
    delete rotasPost['/fidelidade/codigos'];
    await abrir();
    mais('Oreo');
    registrarVenda();
    expect(await screen.findByText('Venda registrada!')).toBeInTheDocument();
    expect(screen.getByText('Código indisponível')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Imprimir' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nova venda' })).toBeInTheDocument();
  });

  it('falta de insumo (409): nada é registrado, a venda continua na tela e mostra o caminho; repetir usa a mesma chave', async () => {
    rotasPost['/pedidos/venda-rapida'] = () => erroHttp(409, 'Estoque insuficiente para produzir: Leite.') as never;
    await abrir();
    mais('Oreo');
    registrarVenda();
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Estoque insuficiente para produzir: Leite.');
    expect(alerta).toHaveTextContent('A venda não foi registrada.');
    expect(within(alerta).getByRole('link', { name: 'Freezer' })).toHaveAttribute('href', '/freezer');
    expect(corpos('/fidelidade/codigos')).toEqual([]);

    rotasPost['/pedidos/venda-rapida'] = () => venda(600);
    registrarVenda();
    expect(await screen.findByText('Venda registrada!')).toBeInTheDocument();
    const chaves = corpos('/pedidos/venda-rapida').map((c) => (c as { chave_idempotencia: string }).chave_idempotencia);
    expect(chaves).toHaveLength(2);
    expect(chaves[0]).toBe(chaves[1]);
  });

  it('"Levei até o cliente" só aparece no WhatsApp e manda tipo_entrega entrega', async () => {
    await abrir();
    mais('Oreo');
    fireEvent.click(screen.getByRole('checkbox', { name: /Levei até o cliente/ }));
    fireEvent.click(screen.getByRole('radio', { name: 'Balcão' }));
    expect(screen.queryByRole('checkbox', { name: /Levei até o cliente/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'WhatsApp' }));
    registrarVenda();
    await screen.findByText('Venda registrada!');
    expect(corpos('/pedidos/venda-rapida')[0]).toMatchObject({ canal: 'whatsapp', tipo_entrega: 'entrega' });
  });

  it('erro ao criar o pedido mostra a mensagem e continua na grade', async () => {
    rotasPost['/pedidos/venda-rapida'] = () => erroHttp(400, 'Produto inválido para o pedido.') as never;
    await abrir();
    mais('Oreo');
    registrarVenda();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Produto inválido para o pedido.'));
    expect(screen.queryByText('Venda registrada!')).not.toBeInTheDocument();
    expect(corpos('/fidelidade/codigos')).toEqual([]);
  });

  it('Enviar no WhatsApp abre o texto curto com o código e o link do cartão', async () => {
    const abrirJanela = vi.spyOn(window, 'open').mockReturnValue(null);
    await abrir();
    mais('Oreo');
    registrarVenda();
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar no WhatsApp' }));
    const url = String(abrirJanela.mock.calls[0][0]);
    const texto = decodeURIComponent(url.split('text=')[1]);
    expect(texto).toContain('*K7M2*');
    expect(texto).toContain('válido até 15/12');
    expect(texto).toContain(`${window.location.origin}/fidelidade`);
    abrirJanela.mockRestore();
  });
});

describe('venda rápida: impressão térmica do código', () => {
  it('renderiza a etiqueta térmica (50 mm); sem impressora conectada, Imprimir avisa e leva a Ferramentas', async () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    await abrir();
    mais('Oreo');
    registrarVenda();
    await screen.findByText('Venda registrada!');

    const etiqueta = document.body.querySelector('.etiqueta-codigo-termica');
    expect(etiqueta).not.toBeNull();
    expect(etiqueta?.textContent).toContain('K7M2');
    expect(screen.queryByRole('button', { name: /Conectar/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Imprimir' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Nenhuma impressora conectada/);
    expect(screen.getByRole('link', { name: /Ferramentas/ })).toHaveAttribute('href', '/ferramentas');
    expect(printSpy).not.toHaveBeenCalled();
  });

  it('com impressora Bluetooth conectada (em Ferramentas), Imprimir manda direto sem window.print()', async () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const writeValueWithoutResponse = vi.fn(async () => undefined);
    const gatt = {
      connected: true,
      connect: vi.fn(),
      disconnect: vi.fn(),
      getPrimaryService: vi.fn(async (uuid: string) => {
        if (uuid !== SERVICOS_BLE_IMPRESSORA[0]) throw new Error('Serviço ausente');
        return {
          getCharacteristics: vi.fn(async () => [
            { properties: { writeWithoutResponse: true }, writeValueWithoutResponse },
          ]),
        };
      }),
    };
    gatt.connect.mockResolvedValue(gatt);
    definirBluetooth({
      requestDevice: vi.fn(async () => ({
        name: 'Termica 58mm',
        gatt,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
    await conectarImpressoraBluetooth();

    await abrir();
    mais('Oreo');
    registrarVenda();
    await screen.findByText('Venda registrada!');

    fireEvent.click(screen.getByRole('button', { name: 'Imprimir' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/enviado para a impressora Bluetooth/i);
    expect(writeValueWithoutResponse).toHaveBeenCalled();
    expect(printSpy).not.toHaveBeenCalled();
  });
});

describe('venda rápida: barra fixa, canal Balcão e atalhos', () => {
  it('a barra fixa com unidades, total e Registrar só aparece com itens', async () => {
    await abrir();
    expect(screen.queryByRole('region', { name: 'Resumo da venda' })).not.toBeInTheDocument();
    mais('Ninho');
    mais('Ninho');
    mais('Oreo');
    const barra = screen.getByRole('region', { name: 'Resumo da venda' });
    expect(barra).toHaveTextContent('3 un');
    expect(barra).toHaveTextContent('R$ 18,00');
    expect(barra).toHaveClass('fixed');
    expect(barra).toContainElement(screen.getByRole('button', { name: 'Registrar' }));
  });

  it('Mudar preço recolhe o bloco; com preço alterado ele fica aberto com o selo', async () => {
    await abrir();
    mais('Ninho');
    expect(screen.queryByLabelText(/Preço de Ninho/)).not.toBeInTheDocument();
    mudarPreco();
    expect(screen.getByLabelText(/Preço de Ninho/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar preço' }));
    expect(screen.queryByLabelText(/Preço de Ninho/)).not.toBeInTheDocument();
    mudarPreco();
    fireEvent.change(screen.getByLabelText(/Preço de Ninho/), { target: { value: '5,00' } });
    expect(screen.getByText('Preço alterado')).toBeInTheDocument();
    expect(screen.getByLabelText(/Preço de Ninho/)).toBeInTheDocument();
  });

  it('Balcão vem primeiro, usa o preço de tabela, não pede nº da 99 e manda canal balcao', async () => {
    await abrir();
    const canais = screen.getAllByRole('radio').slice(0, 3).map((r) => r.textContent);
    expect(canais).toEqual(['Balcão', 'WhatsApp', '99Food']);
    mais('Ninho');
    fireEvent.click(screen.getByRole('radio', { name: 'Balcão' }));
    expect(screen.getByTestId('total-venda')).toHaveTextContent('R$ 6,00');
    expect(screen.queryByPlaceholderText(/Nº do pedido na 99/)).not.toBeInTheDocument();
    registrarVenda();
    await screen.findByText('Venda registrada!');
    expect(corpos('/pedidos/venda-rapida')).toEqual([
      { canal: 'balcao', tipo_entrega: 'retirada', forma: 'pix', chave_idempotencia: expect.any(String), itens: [{ product_id: 1, quantidade: 1 }] },
    ]);
  });

  it('tem o link discreto para entregar prêmio de fidelidade', async () => {
    await abrir();
    expect(screen.getByRole('link', { name: /Entregar prêmio de fidelidade/ })).toHaveAttribute('href', '/fidelidade-painel?aba=premio');
  });
});

describe('venda rápida: comprador e código por unidade', () => {
  const abrirCom = async (clientes: { id: number; nome: string }[], codigo_por = 'venda') => {
    http.get.mockImplementation(((url: string) => Promise.resolve({
      data: url === '/fidelidade/config' ? { config: { codigo_por } } : { items: url === '/clientes' ? clientes : PRODUTOS },
    })) as never);
    await abrir();
    mais('Ninho');
  };
  const digitar = (rotulo: string, value: string) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value } });
  const COMPRADOR = 'Nome do comprador (opcional)';
  const ETIQUETAS = 'Códigos das etiquetas (opcional)';

  it('sugere o cliente cadastrado e liga a venda a ele', async () => {
    await abrirCom([{ id: 5, nome: 'Maria Silva' }]);
    digitar(COMPRADOR, 'mar');
    fireEvent.click(await screen.findByRole('button', { name: /Maria Silva/ }));
    registrarVenda();
    expect(await screen.findByText('Venda registrada!')).toBeInTheDocument();
    expect(corpos('/pedidos/venda-rapida')[0]).toMatchObject({ customer_id: 5 });
    expect(corpos('/clientes')).toHaveLength(0);
  });

  it('nome novo é salvo como cliente e ligado à venda', async () => {
    rotasPost['/clientes'] = () => ({ data: { id: 9, nome: 'João' } });
    await abrirCom([{ id: 5, nome: 'João Pedro' }]);
    digitar(COMPRADOR, 'João');
    registrarVenda();
    await screen.findByText('Venda registrada!');
    expect(corpos('/clientes')).toEqual([{ nome: 'João' }]);
    expect(corpos('/pedidos/venda-rapida')[0]).toMatchObject({ customer_id: 9 });
  });

  it('nome repetido pede para escolher e não registra', async () => {
    await abrirCom([{ id: 5, nome: 'Ana' }, { id: 6, nome: 'ana' }]);
    digitar(COMPRADOR, 'Ana');
    registrarVenda();
    expect(await screen.findByText(/mais de um cliente chamado Ana/)).toBeInTheDocument();
    expect(corpos('/pedidos/venda-rapida')).toHaveLength(0);
  });

  it('por unidade: liga as etiquetas digitadas, não pede código da venda e confere a quantidade', async () => {
    rotasPost['/fidelidade/codigos/vincular'] = () => ({ data: { vinculados: 1 } });
    await abrirCom([], 'unidade');
    await screen.findByLabelText(ETIQUETAS);
    digitar(ETIQUETAS, 'k7m2, p4qx');
    registrarVenda();
    expect(await screen.findByText('Você digitou 2 etiquetas para 1 unidade.')).toBeInTheDocument();
    digitar(ETIQUETAS, 'k7m2');
    registrarVenda();
    expect(await screen.findByText('O código já está em cada etiqueta')).toBeInTheDocument();
    expect(corpos('/fidelidade/codigos/vincular')).toEqual([{ pedido_id: 77, codigos: ['K7M2'] }]);
    expect(corpos('/fidelidade/codigos')).toHaveLength(0);
  });

  it('por unidade sem digitar etiquetas: a venda não mostra código nem aviso de falha', async () => {
    rotasPost['/fidelidade/codigos'] = () => ({ data: { codigos: [] } });
    await abrirCom([], 'unidade');
    registrarVenda();
    expect(await screen.findByText('O código já está em cada etiqueta')).toBeInTheDocument();
    expect(screen.queryByText('Código indisponível')).not.toBeInTheDocument();
  });
});
