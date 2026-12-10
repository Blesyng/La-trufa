import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import VendaRapida from './VendaRapida';
import { api as clienteHttp } from '../../services/apiClient';
import {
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
    '/pedidos': () => ({ data: { id: 77, numero: 12, total_centavos: 600 } }),
    '/pedidos/77/pagamentos': () => ({ data: {} }),
    '/pedidos/77/status': () => ({ data: {} }),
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
  render(<VendaRapida />);
  await screen.findByText('Ninho');
}

const mais = (nome: string) => fireEvent.click(screen.getByRole('button', { name: `Colocar um ${nome}` }));

describe('venda rápida: grade, estoque e preço editável', () => {
  it('exibe badge discreta de saldo do freezer apenas quando saldo_unidades > 0', async () => {
    await abrir();
    expect(screen.getByLabelText('12 unidades no freezer')).toBeInTheDocument();
    expect(screen.queryByLabelText('0 unidades no freezer')).not.toBeInTheDocument();
  });

  it('soma sabores e quantidades e mantém o botão desligado sem itens', async () => {
    await abrir();
    const botao = screen.getByRole('button', { name: /Registrar venda e gerar código/ });
    expect(botao).toBeDisabled();
    mais('Ninho');
    mais('Ninho');
    mais('Oreo');
    expect(screen.getByTestId('total-venda')).toHaveTextContent('R$ 18,00');
    expect(botao).toBeEnabled();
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
    rotasPost['/pedidos'] = () => ({ data: { id: 77, numero: 12, total_centavos: 1600 } });
    await abrir();
    expect(screen.queryByText('Preço desta venda (opcional ajustar)')).not.toBeInTheDocument();

    mais('Ninho');
    mais('Ninho');
    mais('Oreo');
    expect(screen.getByText('Preço desta venda (opcional ajustar)')).toBeInTheDocument();

    const campoNinho = screen.getByLabelText(/Preço de Ninho/);
    expect(campoNinho).toHaveValue('6,00');

    // Altera o preço do Ninho para R$ 5,00 (2 × 5,00 + 1 × 6,00 = R$ 16,00)
    fireEvent.change(campoNinho, { target: { value: '5,00' } });
    expect(screen.getByText('Preço alterado')).toBeInTheDocument();
    expect(screen.getByTestId('total-venda')).toHaveTextContent('R$ 16,00');

    // Restaurar volta para o padrão do canal (R$ 18,00)
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar preço de Ninho' }));
    expect(screen.queryByText('Preço alterado')).not.toBeInTheDocument();
    expect(campoNinho).toHaveValue('6,00');
    expect(screen.getByTestId('total-venda')).toHaveTextContent('R$ 18,00');

    // Altera novamente e registra a venda para conferir o payload
    fireEvent.change(campoNinho, { target: { value: '5,00' } });
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));
    expect(await screen.findByText('Venda registrada!')).toBeInTheDocument();

    expect(corpos('/pedidos')).toEqual([
      {
        canal: 'whatsapp',
        tipo_entrega: 'retirada',
        itens: [
          { product_id: 1, quantidade: 2, preco_praticado: '5,00' },
          { product_id: 2, quantidade: 1 },
        ],
      },
    ]);
  });

  it('trocar de canal sincroniza itens não editados e mantém preço editado manualmente', async () => {
    await abrir();
    mais('Ninho');
    mais('Oreo');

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
    fireEvent.change(screen.getByLabelText(/Preço de Ninho/), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));

    expect(screen.getByText(/Preço inválido em Ninho/)).toBeInTheDocument();
    expect(corpos('/pedidos')).toEqual([]);
  });
});

describe('venda rápida: registrar', () => {
  it('na 99Food só manda preco_praticado quando o preço editado difere do preço do canal', async () => {
    rotasPost['/pedidos'] = () => ({ data: { id: 78, numero: 13, total_centavos: 800 } });
    await abrir();
    mais('Ninho');
    fireEvent.click(screen.getByRole('radio', { name: '99Food' }));
    fireEvent.change(screen.getByLabelText(/Preço de Ninho/), { target: { value: '8,00' } });
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));
    expect(await screen.findByText('Venda registrada!')).toBeInTheDocument();
    expect(corpos('/pedidos')[0]).toMatchObject({ itens: [{ product_id: 1, quantidade: 1, preco_praticado: '8,00' }] });
  });

  it('recusa preço zero ou acima de R$ 10.000,00 com mensagem clara', async () => {
    await abrir();
    mais('Ninho');
    fireEvent.change(screen.getByLabelText(/Preço de Ninho/), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));
    expect(screen.getByText(/precisa ser maior que zero/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Preço de Ninho/), { target: { value: '10000,01' } });
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));
    expect(screen.getByText(/passa do máximo de R\$ 10\.000,00/)).toBeInTheDocument();
    expect(corpos('/pedidos')).toEqual([]);
  });

  it('99Food: manda canal, preço praticado e nº do pedido; paga e entrega; mostra o código grande', async () => {
    rotasPost['/pedidos'] = () => ({ data: { id: 77, numero: 12, total_centavos: 1350 } });
    await abrir();
    mais('Ninho');
    mais('Oreo');
    fireEvent.click(screen.getByRole('radio', { name: '99Food' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Dinheiro' }));
    fireEvent.change(screen.getByPlaceholderText(/Nº do pedido na 99/), { target: { value: ' 99-555 ' } });
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));

    expect(await screen.findByText('Venda registrada!')).toBeInTheDocument();
    expect(corpos('/pedidos')).toEqual([
      {
        canal: '99food',
        tipo_entrega: 'retirada',
        codigo_externo: '99-555',
        itens: [
          { product_id: 1, quantidade: 1 },
          { product_id: 2, quantidade: 1 },
        ],
      },
    ]);
    expect(corpos('/pedidos/77/pagamentos')).toEqual([
      expect.objectContaining({ tipo: 'saldo', forma: 'dinheiro', valor: '13,50' }),
    ]);
    expect(corpos('/pedidos/77/status')).toEqual([{ para: 'em_producao' }, { para: 'pronto' }, { para: 'entregue' }]);
    expect(corpos('/fidelidade/codigos')).toEqual([{ pedido_id: 77 }]);
    expect(screen.getByRole('img', { name: /K 7 M 2/ })).toBeInTheDocument();
    expect(screen.getByText('Escreva no dindin ✍️')).toBeInTheDocument();
    expect(screen.getByText('Válido até 15/12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Imprimir código' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copiar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar pelo WhatsApp' })).toBeInTheDocument();
  });

  it('WhatsApp sem preço da 99: não manda preço praticado', async () => {
    await abrir();
    mais('Ninho');
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));
    await screen.findByText('Venda registrada!');
    expect(corpos('/pedidos')).toEqual([
      { canal: 'whatsapp', tipo_entrega: 'retirada', itens: [{ product_id: 1, quantidade: 1 }] },
    ]);
  });

  it('Nova venda volta para a grade zerada e limpa preços editados', async () => {
    await abrir();
    mais('Oreo');
    fireEvent.change(screen.getByLabelText(/Preço de Oreo/), { target: { value: '4,50' } });
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Nova venda' }));
    expect(await screen.findByTestId('total-venda')).toHaveTextContent('R$ 0,00');
    mais('Oreo');
    expect(screen.getByLabelText(/Preço de Oreo/)).toHaveValue('6,00');
  });

  it('código indisponível (rota da Fidelidade responde 404): a venda aparece registrada com o aviso, sem quebrar', async () => {
    delete rotasPost['/fidelidade/codigos'];
    await abrir();
    mais('Oreo');
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));
    expect(await screen.findByText('Venda registrada!')).toBeInTheDocument();
    expect(screen.getByText('Código indisponível')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copiar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Imprimir código' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nova venda' })).toBeInTheDocument();
  });

  it('falha ao produzir/entregar depois de criar: venda registrada, aviso do servidor e o código ainda sai', async () => {
    rotasPost['/pedidos/77/status'] = () => erroHttp(409, 'Estoque insuficiente para produzir: Leite.') as never;
    await abrir();
    mais('Oreo');
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));
    expect(await screen.findByText('Venda registrada!')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Estoque insuficiente para produzir: Leite.');
    expect(screen.getByRole('img', { name: /K 7 M 2/ })).toBeInTheDocument();
  });

  it('erro ao criar o pedido mostra a mensagem e continua na grade', async () => {
    rotasPost['/pedidos'] = () => erroHttp(400, 'Produto inválido para o pedido.') as never;
    await abrir();
    mais('Oreo');
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Produto inválido para o pedido.'));
    expect(screen.queryByText('Venda registrada!')).not.toBeInTheDocument();
    expect(corpos('/fidelidade/codigos')).toEqual([]);
  });

  it('Enviar pelo WhatsApp abre o texto curto com o código e o link do cartão', async () => {
    const abrirJanela = vi.spyOn(window, 'open').mockReturnValue(null);
    await abrir();
    mais('Oreo');
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar pelo WhatsApp' }));
    const url = String(abrirJanela.mock.calls[0][0]);
    const texto = decodeURIComponent(url.split('text=')[1]);
    expect(texto).toContain('*K7M2*');
    expect(texto).toContain('válido até 15/12');
    expect(texto).toContain(`${window.location.origin}/fidelidade`);
    abrirJanela.mockRestore();
  });
});

describe('venda rápida: impressão térmica do código', () => {
  it('renderiza etiqueta 58 mm no portal e aciona window.print() quando nenhuma impressora está conectada', async () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    await abrir();
    mais('Oreo');
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));
    await screen.findByText('Venda registrada!');

    const etiqueta = document.body.querySelector('.etiqueta-codigo-termica');
    expect(etiqueta).not.toBeNull();
    expect(etiqueta?.textContent).toContain('K 7 M 2');
    expect(etiqueta?.querySelector('svg')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Imprimir código' }));
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
  });

  it('mostra erro explícito se navegador não suporta Bluetooth e sugere imprimir pelo navegador', async () => {
    await abrir();
    mais('Oreo');
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));
    await screen.findByText('Venda registrada!');

    fireEvent.click(screen.getByRole('button', { name: 'Conectar Bluetooth' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/não suporta Bluetooth/i);
  });

  it('conecta impressora Bluetooth, imprime direto sem window.print() e permite desconectar', async () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const writeValueWithoutResponse = vi.fn(async () => undefined);
    const disconnect = vi.fn();
    const gatt = {
      connected: true,
      connect: vi.fn(),
      disconnect,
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

    await abrir();
    mais('Oreo');
    fireEvent.click(screen.getByRole('button', { name: /Registrar venda e gerar código/ }));
    await screen.findByText('Venda registrada!');

    fireEvent.click(screen.getByRole('button', { name: 'Conectar Bluetooth' }));
    expect(await screen.findByText(/Impressora conectada: Termica 58mm/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Imprimir código' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/enviado para a impressora Bluetooth/i);
    expect(writeValueWithoutResponse).toHaveBeenCalled();
    expect(printSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Desconectar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Conectar Bluetooth' })).toBeInTheDocument());
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
