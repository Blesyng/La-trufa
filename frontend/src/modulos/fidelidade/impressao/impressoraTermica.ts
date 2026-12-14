// Impressão térmica ESC/POS (50, 58 ou 80 mm) via Web Bluetooth ou Web Serial, com fallback
// para a impressão do navegador quando nenhuma impressora física está conectada.

import { PAPEIS, lerOpcoesEtiqueta, type OpcoesEtiqueta } from './opcoesEtiqueta';

export type StatusImpressora = 'desconectada' | 'conectando' | 'conectada';
export type TipoConexaoImpressora = 'bluetooth' | 'serial' | null;

export interface EstadoImpressora {
  readonly status: StatusImpressora;
  readonly tipo: TipoConexaoImpressora;
  readonly nome: string | null;
}

export interface DadosImpressaoCodigo {
  loja: string;
  codigo: string;
  expiraEm?: string | null;
  urlCartao: string;
  /** Papel, logo, fonte e QR; sem isso usa a escolha lembrada neste aparelho. */
  opcoes?: OpcoesEtiqueta;
}

export type ModoImpressao = 'bluetooth' | 'serial' | 'navegador';

/** UUIDs mais comuns em impressoras térmicas BLE 58 mm. */
export const SERVICOS_BLE_IMPRESSORA = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
] as const;

/** Só para o diagnóstico: o navegador esconde qualquer serviço que não esteja nesta lista. */
const SERVICOS_DIAGNOSTICO = [
  ...SERVICOS_BLE_IMPRESSORA,
  '0000ae3a-0000-1000-8000-00805f9b34fb',
  '0000af30-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ff80-0000-1000-8000-00805f9b34fb',
  '0000180a-0000-1000-8000-00805f9b34fb',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
];

const TAMANHO_BLOCO_BYTES = 100;
const LARGURA_LINHA_58MM = 32;
const SEPARADOR_58MM = '-'.repeat(LARGURA_LINHA_58MM);
const CLASSE_IMPRESSAO_CODIGO = 'imprimindo-codigo-termico';

// Interfaces mínimas próprias para Web Bluetooth e Web Serial (sem depender de @types externos).
interface CaracteristicaBluetooth {
  uuid?: string;
  properties?: {
    notify?: boolean;
    write?: boolean;
    writeWithoutResponse?: boolean;
  };
  writeValue?: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
}

interface ServicoBluetooth {
  uuid?: string;
  getCharacteristics: () => Promise<CaracteristicaBluetooth[]>;
}

interface ServidorGattBluetooth {
  connected?: boolean;
  connect: () => Promise<ServidorGattBluetooth>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<ServicoBluetooth>;
  getPrimaryServices?: () => Promise<ServicoBluetooth[]>;
}

interface DispositivoBluetooth {
  name?: string;
  gatt?: ServidorGattBluetooth;
  addEventListener?: (evento: string, ouvinte: () => void) => void;
  removeEventListener?: (evento: string, ouvinte: () => void) => void;
}

interface NavegadorBluetooth {
  requestDevice: (opcoes: {
    acceptAllDevices: boolean;
    optionalServices: string[];
  }) => Promise<DispositivoBluetooth>;
}

interface EscritorSerial {
  write: (chunk: Uint8Array) => Promise<void>;
  releaseLock: () => void;
}

interface PortaSerial {
  open: (opcoes: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  writable: { getWriter: () => EscritorSerial } | null;
}

interface NavegadorSerial {
  requestPort: () => Promise<PortaSerial>;
}

interface NavegadorComImpressora {
  bluetooth?: NavegadorBluetooth;
  serial?: NavegadorSerial;
}

function obterNavegador(): NavegadorComImpressora | null {
  if (typeof navigator === 'undefined') return null;
  return navigator as unknown as NavegadorComImpressora;
}

function nomeDoErro(erro: unknown): string {
  if (erro && typeof erro === 'object' && 'name' in erro) {
    const nome = (erro as { name?: unknown }).name;
    if (typeof nome === 'string') return nome;
  }
  return '';
}

/** Remove acentos e caracteres fora do ASCII imprimível para compatibilidade universal ESC/POS. */
export function sanitizarTextoEscPos(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[–—·]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7e\n]/g, '')
    .trim();
}

/** Formata data ISO ou texto curto para exibição em etiquetas e cupons. */
export function formatarValidadeImpressao(expiraEm: string | null | undefined): string {
  if (!expiraEm) return '';
  const limpo = expiraEm.trim();
  const dataPura = /^(\d{4})-(\d{2})-(\d{2})$/.exec(limpo);
  if (dataPura) return `${dataPura[3]}/${dataPura[2]}/${dataPura[1]}`;
  const data = new Date(limpo);
  if (!Number.isNaN(data.getTime()) && limpo.includes('-')) {
    return data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  return limpo;
}

/** Encurta URL para caber melhor em papel de 58 mm (remove protocolo). */
export function encurtarUrlCartao(urlCartao: string): string {
  return urlCartao.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

function codificarAscii(texto: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < texto.length; i += 1) {
    const codigo = texto.charCodeAt(i);
    if (codigo === 0x0a || (codigo >= 0x20 && codigo <= 0x7e)) {
      bytes.push(codigo);
    }
  }
  return bytes;
}

function comandosQrCodeEscPos(conteudo: string): number[] {
  const dadosQr = codificarAscii(sanitizarTextoEscPos(conteudo));
  if (dadosQr.length === 0) return [];
  const tamanho = dadosQr.length + 3;
  const pL = tamanho & 0xff;
  const pH = (tamanho >> 8) & 0xff;

  return [
    // Modelo 2
    0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00,
    // Tamanho do módulo (6 dots — boa leitura em 58 mm)
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06,
    // Correção de erro nível M
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31,
    // Armazenar dados no símbolo
    0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30,
    ...dadosQr,
    // Imprimir o símbolo armazenado
    0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30,
  ];
}

/**
 * Monta o buffer ESC/POS completo (58 mm) do cupom de código de fidelidade:
 * cabeçalho da loja, código ampliado espaçado, validade, instrução, QR Code e corte parcial.
 */
export function gerarComandosEscPosCodigo({ loja, codigo, expiraEm, urlCartao }: DadosImpressaoCodigo): Uint8Array {
  const nomeLoja = sanitizarTextoEscPos(loja || 'LA TRUFFA DOCES').toUpperCase() || 'LA TRUFFA DOCES';
  const codigoLimpo = sanitizarTextoEscPos(codigo).toUpperCase();
  const codigoEspacado = codigoLimpo.split('').join(' ');
  const validade = sanitizarTextoEscPos(formatarValidadeImpressao(expiraEm));
  const urlLimpa = sanitizarTextoEscPos(urlCartao);
  const urlCurta = sanitizarTextoEscPos(encurtarUrlCartao(urlCartao));

  const bytes: number[] = [
    // ESC @ — inicializa a impressora
    0x1b, 0x40,
    // ESC a 1 — centralizar
    0x1b, 0x61, 0x01,
    // Negrito ligado + nome da loja
    0x1b, 0x45, 0x01,
    ...codificarAscii(`${nomeLoja}\n`),
    // Negrito desligado + subtítulo e separador
    0x1b, 0x45, 0x00,
    ...codificarAscii('CARTAO FIDELIDADE\n'),
    ...codificarAscii(`${SEPARADOR_58MM}\n`),
    // Código gigante (GS ! 0x33) em negrito
    0x1b, 0x45, 0x01,
    0x1d, 0x21, 0x33,
    ...codificarAscii(`${codigoEspacado}\n`),
    // Reset tamanho e negrito
    0x1d, 0x21, 0x00,
    0x1b, 0x45, 0x00,
    ...codificarAscii(`${SEPARADOR_58MM}\n`),
  ];

  if (validade) {
    bytes.push(...codificarAscii(`Valido ate: ${validade}\n`));
  }

  bytes.push(...codificarAscii('Escaneie o QR ou acesse:\n'));
  if (urlCurta) {
    bytes.push(...codificarAscii(`${urlCurta}\n`));
  }

  if (urlLimpa) {
    bytes.push(0x0a, ...comandosQrCodeEscPos(urlLimpa));
  }

  // 4 quebras de linha para avançar o papel + corte parcial (GS V 66 0)
  bytes.push(0x0a, 0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00);

  return new Uint8Array(bytes);
}

// ---------------------------------------------------------------------------
// Estado singleton da conexão
// ---------------------------------------------------------------------------

const ESTADO_DESCONECTADA: EstadoImpressora = Object.freeze({
  status: 'desconectada',
  tipo: null,
  nome: null,
});

let estadoAtual: EstadoImpressora = ESTADO_DESCONECTADA;
const ouvintes = new Set<(estado: EstadoImpressora) => void>();

let dispositivoBt: DispositivoBluetooth | null = null;
let caracteristicaBt: CaracteristicaBluetooth | null = null;
let ouvinteDesconexaoBt: (() => void) | null = null;
let portaSerialAtiva: PortaSerial | null = null;

function atualizarEstado(proximo: EstadoImpressora): void {
  estadoAtual = Object.freeze({
    status: proximo.status,
    tipo: proximo.tipo,
    nome: proximo.nome,
  });
  ouvintes.forEach((cb) => cb(estadoAtual));
}

function limparReferenciasInternas(): void {
  if (dispositivoBt && ouvinteDesconexaoBt) {
    dispositivoBt.removeEventListener?.('gattserverdisconnected', ouvinteDesconexaoBt);
  }
  dispositivoBt = null;
  caracteristicaBt = null;
  ouvinteDesconexaoBt = null;
  portaSerialAtiva = null;
}

export function suportaBluetooth(): boolean {
  const nav = obterNavegador();
  return Boolean(nav?.bluetooth && typeof nav.bluetooth.requestDevice === 'function');
}

export function suportaSerial(): boolean {
  const nav = obterNavegador();
  return Boolean(nav?.serial && typeof nav.serial.requestPort === 'function');
}

export function obterEstadoImpressora(): EstadoImpressora {
  return estadoAtual;
}

export function assinarEstadoImpressora(cb: (estado: EstadoImpressora) => void): () => void {
  ouvintes.add(cb);
  return () => {
    ouvintes.delete(cb);
  };
}

async function encontrarCaracteristicaEscrita(servidor: ServidorGattBluetooth): Promise<CaracteristicaBluetooth | null> {
  const ehGravavel = (c: CaracteristicaBluetooth): boolean =>
    Boolean(
      (c.properties?.writeWithoutResponse && typeof c.writeValueWithoutResponse === 'function') ||
        (c.properties?.write && typeof c.writeValue === 'function') ||
        typeof c.writeValueWithoutResponse === 'function' ||
        typeof c.writeValue === 'function'
    );

  for (const uuid of SERVICOS_BLE_IMPRESSORA) {
    try {
      const servico = await servidor.getPrimaryService(uuid);
      const caracteristicas = await servico.getCharacteristics();
      const encontrada = caracteristicas.find(
        (c) => Boolean(c.properties?.writeWithoutResponse || c.properties?.write) && ehGravavel(c)
      );
      if (encontrada) return encontrada;
    } catch {
      // Serviço não presente nesta impressora; tenta o próximo UUID.
    }
  }

  if (typeof servidor.getPrimaryServices === 'function') {
    try {
      const servicos = await servidor.getPrimaryServices();
      for (const servico of servicos) {
        const caracteristicas = await servico.getCharacteristics();
        const encontrada = caracteristicas.find(
          (c) => Boolean(c.properties?.writeWithoutResponse || c.properties?.write) && ehGravavel(c)
        );
        if (encontrada) return encontrada;
      }
    } catch {
      // Alguns navegadores não permitem listar todos os serviços.
    }
  }

  return null;
}

export async function desconectarImpressora(): Promise<void> {
  const bt = dispositivoBt;
  const serial = portaSerialAtiva;
  limparReferenciasInternas();

  try {
    if (bt?.gatt?.connected) bt.gatt.disconnect();
  } catch {
    // Ignora erro ao encerrar GATT já desconectado.
  }

  try {
    if (serial) await serial.close();
  } catch {
    // Ignora erro ao fechar porta já fechada.
  }

  atualizarEstado(ESTADO_DESCONECTADA);
}

export async function conectarImpressoraBluetooth(): Promise<{ nome: string }> {
  const bluetooth = obterNavegador()?.bluetooth;
  if (!bluetooth || typeof bluetooth.requestDevice !== 'function') {
    throw new Error(
      'Este navegador não suporta Bluetooth direto. Use Chrome ou Edge no Android/computador, ou imprima pelo navegador.'
    );
  }

  await desconectarImpressora();
  atualizarEstado({ status: 'conectando', tipo: 'bluetooth', nome: null });

  try {
    const dispositivo = await bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [...SERVICOS_BLE_IMPRESSORA],
    });

    if (!dispositivo.gatt) {
      throw new Error('O aparelho selecionado não expõe conexão GATT para impressão.');
    }

    const servidor = await dispositivo.gatt.connect();
    const caracteristica = await encontrarCaracteristicaEscrita(servidor);
    if (!caracteristica) {
      servidor.disconnect();
      throw new Error(
        'Impressora encontrada, mas nenhum canal Bluetooth compatível foi localizado. Tente a impressão padrão do sistema.'
      );
    }

    const nome = dispositivo.name?.trim() || 'Impressora Bluetooth';
    const aoDesconectar = () => {
      limparReferenciasInternas();
      atualizarEstado(ESTADO_DESCONECTADA);
    };

    dispositivoBt = dispositivo;
    caracteristicaBt = caracteristica;
    ouvinteDesconexaoBt = aoDesconectar;
    dispositivo.addEventListener?.('gattserverdisconnected', aoDesconectar);

    atualizarEstado({ status: 'conectada', tipo: 'bluetooth', nome });
    return { nome };
  } catch (erro) {
    limparReferenciasInternas();
    atualizarEstado(ESTADO_DESCONECTADA);
    const nomeErro = nomeDoErro(erro);
    if (nomeErro === 'NotFoundError' || nomeErro === 'AbortError') {
      throw new Error('Nenhuma impressora Bluetooth foi selecionada.', { cause: erro });
    }
    if (nomeErro === 'SecurityError' || nomeErro === 'NotAllowedError') {
      throw new Error('Permissão de Bluetooth negada. Autorize o acesso ou use a impressão padrão do navegador.', { cause: erro });
    }
    if (erro instanceof Error && erro.message) throw erro;
    throw new Error('Não foi possível conectar à impressora Bluetooth. Tente novamente ou imprima pelo navegador.', { cause: erro });
  }
}

/**
 * Lê o que o aparelho oferece por Bluetooth, sem imprimir. O texto serve para descobrir o protocolo de
 * uma impressora que conecta mas não imprime.
 */
export async function diagnosticarBluetooth(): Promise<string> {
  const bluetooth = obterNavegador()?.bluetooth;
  if (!bluetooth) throw new Error('Este navegador não tem Bluetooth direto. Abra esta tela no Chrome de um Android ou computador.');
  await desconectarImpressora();
  const dispositivo = await bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICOS_DIAGNOSTICO });
  const linhas = [`Nome: ${dispositivo.name ?? '(sem nome)'}`];
  const servidor = await dispositivo.gatt?.connect();
  if (!servidor) return [...linhas, 'Sem conexão GATT (Bluetooth clássico).'].join('\n');
  try {
    const servicos = (await servidor.getPrimaryServices?.().catch(() => [])) ?? [];
    if (servicos.length === 0) linhas.push('Conectou, mas nenhum serviço conhecido apareceu.');
    for (const servico of servicos) {
      linhas.push(`Serviço ${servico.uuid ?? '?'}`);
      for (const c of await servico.getCharacteristics().catch(() => [])) {
        const usos = [c.properties?.write && 'escreve', c.properties?.writeWithoutResponse && 'escreve sem resposta', c.properties?.notify && 'avisa'].filter(Boolean);
        linhas.push(`  ${c.uuid ?? '?'}: ${usos.join(', ') || 'só leitura'}`);
      }
    }
  } finally {
    servidor.disconnect();
  }
  return linhas.join('\n');
}

export async function conectarImpressoraSerial(): Promise<{ nome: string }> {
  const serial = obterNavegador()?.serial;
  if (!serial || typeof serial.requestPort !== 'function') {
    throw new Error(
      'Este navegador não suporta conexão USB direta. Use Chrome ou Edge no computador, ou imprima pelo navegador.'
    );
  }

  await desconectarImpressora();
  atualizarEstado({ status: 'conectando', tipo: 'serial', nome: null });

  try {
    const porta = await serial.requestPort();
    await porta.open({ baudRate: 9600 });

    if (!porta.writable) {
      await porta.close().catch(() => undefined);
      throw new Error('A porta USB selecionada não aceita escrita de impressão.');
    }

    const nome = 'Impressora USB';
    portaSerialAtiva = porta;
    atualizarEstado({ status: 'conectada', tipo: 'serial', nome });
    return { nome };
  } catch (erro) {
    limparReferenciasInternas();
    atualizarEstado(ESTADO_DESCONECTADA);
    const nomeErro = nomeDoErro(erro);
    if (nomeErro === 'NotFoundError' || nomeErro === 'AbortError') {
      throw new Error('Nenhuma impressora USB foi selecionada.', { cause: erro });
    }
    if (nomeErro === 'SecurityError' || nomeErro === 'NotAllowedError') {
      throw new Error('Permissão de USB negada. Autorize o acesso ou use a impressão padrão do navegador.', { cause: erro });
    }
    if (erro instanceof Error && erro.message) throw erro;
    throw new Error('Não foi possível conectar à impressora USB. Verifique o cabo ou imprima pelo navegador.', { cause: erro });
  }
}

async function enviarEmBlocosBluetooth(caracteristica: CaracteristicaBluetooth, dados: Uint8Array, pausaMs = 0): Promise<void> {
  const semResposta = Boolean(
    caracteristica.properties?.writeWithoutResponse && typeof caracteristica.writeValueWithoutResponse === 'function'
  );
  for (let i = 0; i < dados.length; i += TAMANHO_BLOCO_BYTES) {
    const bloco = dados.slice(i, i + TAMANHO_BLOCO_BYTES);
    if (semResposta && caracteristica.writeValueWithoutResponse) {
      await caracteristica.writeValueWithoutResponse(bloco);
    } else if (caracteristica.writeValue) {
      await caracteristica.writeValue(bloco);
    } else if (caracteristica.writeValueWithoutResponse) {
      await caracteristica.writeValueWithoutResponse(bloco);
    } else {
      throw new Error('Canal Bluetooth sem método de escrita.');
    }
    // "Sem resposta" não avisa quando o buffer da impressora enche: a pausa evita etiqueta cortada.
    if (pausaMs > 0 && semResposta) await new Promise((r) => setTimeout(r, pausaMs));
  }
}

async function enviarEmBlocosSerial(porta: PortaSerial, dados: Uint8Array): Promise<void> {
  if (!porta.writable) throw new Error('Porta USB indisponível para escrita.');
  const escritor = porta.writable.getWriter();
  try {
    for (let i = 0; i < dados.length; i += TAMANHO_BLOCO_BYTES) {
      const bloco = dados.slice(i, i + TAMANHO_BLOCO_BYTES);
      await escritor.write(bloco);
    }
  } finally {
    escritor.releaseLock();
  }
}

/**
 * Envia o cupom ESC/POS diretamente se houver impressora Bluetooth ou Serial conectada.
 * Caso contrário, devolve `{ modo: 'navegador' }` para a tela acionar `window.print()`.
 */
export async function montarBufferCodigo(dados: DadosImpressaoCodigo): Promise<Uint8Array> {
  try {
    const { rasterizarEtiquetaCodigo } = await import('./rasterEtiqueta');
    const imagem = await rasterizarEtiquetaCodigo(dados);
    const final = [0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00];
    const inicio = [0x1b, 0x40, 0x1b, 0x61, 0x01];
    const buffer = new Uint8Array(inicio.length + imagem.length + final.length);
    buffer.set(inicio, 0);
    buffer.set(imagem, inicio.length);
    buffer.set(final, inicio.length + imagem.length);
    return buffer;
  } catch {
    // Sem canvas/fonte: cai no cupom só de texto (QR nativo da impressora).
    return gerarComandosEscPosCodigo(dados);
  }
}

export async function imprimirCodigoEscPos(dados: DadosImpressaoCodigo): Promise<{ modo: ModoImpressao }> {
  if (estadoAtual.status === 'conectada' && estadoAtual.tipo === 'bluetooth' && caracteristicaBt) {
    if (dispositivoBt?.gatt && dispositivoBt.gatt.connected === false) {
      await desconectarImpressora();
      return { modo: 'navegador' };
    }
    const buffer = await montarBufferCodigo(dados);
    try {
      await enviarEmBlocosBluetooth(caracteristicaBt, buffer);
      return { modo: 'bluetooth' };
    } catch {
      await desconectarImpressora();
      throw new Error('A conexão com a impressora Bluetooth caiu durante a impressão. Reconecte ou imprima pelo navegador.');
    }
  }

  if (estadoAtual.status === 'conectada' && estadoAtual.tipo === 'serial' && portaSerialAtiva) {
    const buffer = await montarBufferCodigo(dados);
    try {
      await enviarEmBlocosSerial(portaSerialAtiva, buffer);
      return { modo: 'serial' };
    } catch {
      await desconectarImpressora();
      throw new Error('Falha ao enviar para a impressora USB. Reconecte ou imprima pelo navegador.');
    }
  }

  return { modo: 'navegador' };
}

/** Envia bytes prontos para a impressora conectada (Bluetooth ou USB). */
export async function enviarParaImpressora(dados: Uint8Array): Promise<void> {
  const { status, tipo } = estadoAtual;
  try {
    if (status === 'conectada' && tipo === 'bluetooth' && caracteristicaBt) return await enviarEmBlocosBluetooth(caracteristicaBt, dados, 10);
    if (status === 'conectada' && tipo === 'serial' && portaSerialAtiva) return await enviarEmBlocosSerial(portaSerialAtiva, dados);
  } catch (erro) {
    await desconectarImpressora();
    throw new Error('A conexão com a impressora caiu.', { cause: erro });
  }
  throw new Error('A impressora não está conectada.');
}

/**
 * Aciona `window.print()` marcando o `<body>` para imprimir somente `.somente-impressao-codigo`
 * (etiqueta térmica 50/58/80 mm), evitando conflito com outros conteúdos ou `.copia-impressao`.
 */
/** Altura da etiqueta em mm: o Chrome não aceita `size: 50mm auto`, então a folha leva a altura medida do conteúdo. */
function alturaEtiquetaMm(): number {
  const caixa = document.querySelector<HTMLElement>('.somente-impressao-codigo');
  if (!caixa) return 100;
  const anterior = caixa.style.cssText;
  caixa.style.cssText = 'display:block;position:absolute;visibility:hidden;left:0;top:0;';
  const px = caixa.getBoundingClientRect().height;
  caixa.style.cssText = anterior;
  return px > 0 ? Math.ceil((px * 25.4) / 96) + 8 : 100;
}

export function acionarImpressaoNavegadorCodigo(papelMm?: number): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const largura = PAPEIS.includes(papelMm as never) ? (papelMm as number) : lerOpcoesEtiqueta().papelMm;
  document.body.classList.add(CLASSE_IMPRESSAO_CODIGO);
  // Folha da largura do rolo e altura do conteúdo, sem margens; o estilo fica só durante a impressão.
  const estilo = document.createElement('style');
  estilo.setAttribute('data-impressao-codigo', '');
  estilo.textContent = `@media print { @page { size: ${largura}mm ${alturaEtiquetaMm()}mm; margin: 0; } }`;
  document.body.appendChild(estilo);

  const limpar = () => {
    document.body.classList.remove(CLASSE_IMPRESSAO_CODIGO);
    estilo.remove();
  };

  window.addEventListener('afterprint', limpar, { once: true });
  try {
    window.print();
  } finally {
    window.setTimeout(limpar, 1000);
  }
}
