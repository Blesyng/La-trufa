import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assinarEstadoImpressora,
  conectarImpressoraBluetooth,
  conectarImpressoraSerial,
  desconectarImpressora,
  gerarComandosEscPosCodigo,
  imprimirCodigoEscPos,
  obterEstadoImpressora,
  sanitizarTextoEscPos,
  SERVICOS_BLE_IMPRESSORA,
  suportaBluetooth,
  suportaSerial,
} from './impressoraTermica';

function contemSequencia(buffer: Uint8Array, sequencia: number[]): boolean {
  outer: for (let i = 0; i <= buffer.length - sequencia.length; i += 1) {
    for (let j = 0; j < sequencia.length; j += 1) {
      if (buffer[i + j] !== sequencia[j]) continue outer;
    }
    return true;
  }
  return false;
}

function decodificarAscii(buffer: Uint8Array): string {
  return Array.from(buffer)
    .map((b) => String.fromCharCode(b))
    .join('');
}

function definirPropriedadeNavigator(chave: 'bluetooth' | 'serial', valor: unknown) {
  Object.defineProperty(navigator, chave, {
    value: valor,
    configurable: true,
    writable: true,
  });
}

afterEach(async () => {
  await desconectarImpressora();
  definirPropriedadeNavigator('bluetooth', undefined);
  definirPropriedadeNavigator('serial', undefined);
  vi.restoreAllMocks();
});

describe('gerarComandosEscPosCodigo', () => {
  it('gera sequência ESC/POS completa com init, cabeçalho, código grande espaçado, validade, QR e corte parcial', () => {
    const bytes = gerarComandosEscPosCodigo({
      loja: 'La Truffa Doces',
      codigo: 'ab39',
      expiraEm: '2026-12-15T15:00:00.000Z',
      urlCartao: 'https://la-truffas.exemplo/fidelidade',
    });

    const texto = decodificarAscii(bytes);

    // Inicia com ESC @ (0x1b 0x40) e centralização ESC a 1 (0x1b 0x61 0x01)
    expect(Array.from(bytes.slice(0, 5))).toEqual([0x1b, 0x40, 0x1b, 0x61, 0x01]);

    // Cabeçalho e separador
    expect(texto).toContain('LA TRUFFA DOCES\n');
    expect(texto).toContain('--------------------------------\n');

    // GS ! 0x33 + código espaçado em maiúsculas + reset GS ! 0x00
    expect(contemSequencia(bytes, [0x1d, 0x21, 0x33])).toBe(true);
    expect(texto).toContain('A B 3 9\n');
    expect(contemSequencia(bytes, [0x1d, 0x21, 0x00])).toBe(true);

    // Validade e instrução curta + URL
    expect(texto).toContain('Valido ate: 15/12/2026\n');
    expect(texto).toContain('Escaneie o QR ou acesse:\n');
    expect(texto).toContain('la-truffas.exemplo/fidelidade\n');

    // Comandos QR Code ESC/POS: GS ( k modelo 2, módulo, correção, store (URL completa) e print
    expect(contemSequencia(bytes, [0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00])).toBe(true);
    expect(contemSequencia(bytes, [0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06])).toBe(true);
    expect(contemSequencia(bytes, [0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31])).toBe(true);
    expect(texto).toContain('https://la-truffas.exemplo/fidelidade');
    expect(contemSequencia(bytes, [0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30])).toBe(true);

    // Termina com 4 quebras de linha + corte parcial GS V 66 0 (0x1d 0x56 0x42 0x00)
    expect(Array.from(bytes.slice(-8))).toEqual([0x0a, 0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00]);
  });

  it('sanitiza acentos, cedilha e emojis para ASCII limpo', () => {
    expect(sanitizarTextoEscPos('Doceria Açúcar & Café 🍫 — São Paulo')).toBe('Doceria Acucar & Cafe  - Sao Paulo');

    const bytes = gerarComandosEscPosCodigo({
      loja: 'Doceria Açúcar & Café 🍫',
      codigo: 'K7M2',
      expiraEm: '2026-12-20',
      urlCartao: 'https://doces.exemplo/fidelidade',
    });

    const texto = decodificarAscii(bytes);
    expect(texto).toContain('DOCERIA ACUCAR & CAFE\n');
    expect(texto).toContain('Valido ate: 20/12/2026\n');
    // Nenhum byte fora do ASCII (<= 0x7e)
    expect(Array.from(bytes).every((b) => b <= 0x7e)).toBe(true);
  });
});

describe('conexão e fallback da impressora térmica', () => {
  it('quando desconectada, imprimirCodigoEscPos retorna modo navegador sem lançar erro', async () => {
    expect(obterEstadoImpressora()).toEqual({ status: 'desconectada', tipo: null, nome: null });
    const resultado = await imprimirCodigoEscPos({
      loja: 'La Truffa Doces',
      codigo: 'K7M2',
      expiraEm: '2026-12-15T15:00:00.000Z',
      urlCartao: 'https://la-truffas.exemplo/fidelidade',
    });
    expect(resultado).toEqual({ modo: 'navegador' });
  });

  it('navegador sem suporte a Bluetooth/Serial informa erro claro em PT-BR', async () => {
    expect(suportaBluetooth()).toBe(false);
    expect(suportaSerial()).toBe(false);

    await expect(conectarImpressoraBluetooth()).rejects.toThrow(/não suporta Bluetooth/i);
    await expect(conectarImpressoraSerial()).rejects.toThrow(/não suporta conexão USB/i);
    expect(obterEstadoImpressora().status).toBe('desconectada');
  });

  it('conecta via Bluetooth, notifica assinantes, envia ESC/POS em blocos de 100 bytes e desconecta', async () => {
    const blocosEnviados: Uint8Array[] = [];
    const writeValueWithoutResponse = vi.fn(async (bloco: BufferSource) => {
      const copia = bloco instanceof Uint8Array ? new Uint8Array(bloco) : new Uint8Array(bloco as ArrayBuffer);
      blocosEnviados.push(copia);
    });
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
    const requestDevice = vi.fn(async () => ({
      name: 'MTP-II 58mm',
      gatt,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    definirPropriedadeNavigator('bluetooth', { requestDevice });
    expect(suportaBluetooth()).toBe(true);

    const estadosObservados: string[] = [];
    const cancelarAssinatura = assinarEstadoImpressora((e) => estadosObservados.push(e.status));

    const conectada = await conectarImpressoraBluetooth();
    expect(conectada).toEqual({ nome: 'MTP-II 58mm' });
    expect(requestDevice).toHaveBeenCalledWith({
      acceptAllDevices: true,
      optionalServices: [...SERVICOS_BLE_IMPRESSORA],
    });
    expect(obterEstadoImpressora()).toEqual({
      status: 'conectada',
      tipo: 'bluetooth',
      nome: 'MTP-II 58mm',
    });

    const dados = {
      loja: 'La Truffa Doces',
      codigo: 'K7M2',
      expiraEm: '2026-12-15T15:00:00.000Z',
      urlCartao: 'https://la-truffas.exemplo/fidelidade',
    };
    const esperado = gerarComandosEscPosCodigo(dados);

    const impressao = await imprimirCodigoEscPos(dados);
    expect(impressao).toEqual({ modo: 'bluetooth' });
    expect(blocosEnviados.length).toBeGreaterThanOrEqual(2);
    expect(blocosEnviados.every((b) => b.length <= 100)).toBe(true);

    const concatenado = new Uint8Array(blocosEnviados.reduce((acc, b) => acc + b.length, 0));
    let offset = 0;
    for (const b of blocosEnviados) {
      concatenado.set(b, offset);
      offset += b.length;
    }
    expect(Array.from(concatenado)).toEqual(Array.from(esperado));

    await desconectarImpressora();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(obterEstadoImpressora().status).toBe('desconectada');
    expect(estadosObservados).toEqual(['desconectada', 'conectando', 'conectada', 'desconectada']);
    cancelarAssinatura();
  });

  it('cancelar seleção Bluetooth retorna mensagem amigável e mantém estado desconectada', async () => {
    const erroCancelamento = new Error('User cancelled');
    erroCancelamento.name = 'NotFoundError';
    definirPropriedadeNavigator('bluetooth', {
      requestDevice: vi.fn(async () => {
        throw erroCancelamento;
      }),
    });

    await expect(conectarImpressoraBluetooth()).rejects.toThrow('Nenhuma impressora Bluetooth foi selecionada.');
    expect(obterEstadoImpressora().status).toBe('desconectada');
  });

  it('conecta via USB/Serial (9600 bps), envia em blocos e libera o writer', async () => {
    const blocos: Uint8Array[] = [];
    const write = vi.fn(async (chunk: Uint8Array) => {
      blocos.push(new Uint8Array(chunk));
    });
    const releaseLock = vi.fn();
    const open = vi.fn(async () => undefined);
    const close = vi.fn(async () => undefined);

    definirPropriedadeNavigator('serial', {
      requestPort: vi.fn(async () => ({
        open,
        close,
        writable: {
          getWriter: () => ({ write, releaseLock }),
        },
      })),
    });

    expect(suportaSerial()).toBe(true);
    const conectada = await conectarImpressoraSerial();
    expect(conectada).toEqual({ nome: 'Impressora USB' });
    expect(open).toHaveBeenCalledWith({ baudRate: 9600 });
    expect(obterEstadoImpressora()).toEqual({
      status: 'conectada',
      tipo: 'serial',
      nome: 'Impressora USB',
    });

    const impressao = await imprimirCodigoEscPos({
      loja: 'La Truffa Doces',
      codigo: 'P4Q8',
      expiraEm: '2026-12-20T15:00:00.000Z',
      urlCartao: 'https://la-truffas.exemplo/fidelidade',
    });
    expect(impressao).toEqual({ modo: 'serial' });
    expect(blocos.every((b) => b.length <= 100)).toBe(true);
    expect(releaseLock).toHaveBeenCalledTimes(1);

    await desconectarImpressora();
    expect(close).toHaveBeenCalledTimes(1);
    expect(obterEstadoImpressora().status).toBe('desconectada');
  });
});
