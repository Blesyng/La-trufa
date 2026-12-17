// Regras puras das telas de venda. Dinheiro sempre em centavos inteiros; o servidor calcula o
// total de verdade (preço, custo e snapshots): aqui só se mostra e se soma para a Camila ver.

export type Canal = 'balcao' | 'whatsapp' | '99food';
export type FormaPagamento = 'pix' | 'dinheiro' | 'cartao';

// A ordem das chaves é a ordem das pílulas na tela.
export const ROTULO_CANAL: Record<Canal, string> = { balcao: 'Balcão', whatsapp: 'WhatsApp', '99food': '99Food' };
export const ROTULO_FORMA: Record<FormaPagamento, string> = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão' };
export const FORMAS: FormaPagamento[] = ['pix', 'dinheiro', 'cartao'];

export interface ProdutoVenda {
  id: number;
  nome: string;
  preco_centavos: number;
  /** Preço do sabor na 99Food. Opcional (campo novo): sem ele vale o preço normal. */
  preco_99food_centavos?: number | null;
  custo_unitario_centavos?: number | null;
  /** Saldo disponível no freezer (unidades prontas), vindo de GET /api/produtos. */
  saldo_unidades?: number;
}

/** "R$ 12,50" com espaço comum (serve para tela e para texto de WhatsApp). */
export function formatarReais(centavos: number): string {
  return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\s/g, ' ');
}

/** Centavos como texto em reais para a API ("12,50"). */
export function centavosParaTexto(centavos: number): string {
  const inteiro = Math.trunc(centavos);
  const reais = Math.trunc(inteiro / 100);
  const resto = String(Math.abs(inteiro % 100)).padStart(2, '0');
  return `${reais},${resto}`;
}

/** Texto digitado ("6,5", "6.50", "R$ 6") vira centavos inteiros; null se não for um valor válido. */
export function textoParaCentavos(texto: string): number | null {
  const limpo = texto.replace(/[R$\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) return null;
  const [reais, centavos = ''] = limpo.split('.');
  return Number(reais) * 100 + Number(centavos.padEnd(2, '0'));
}

/** O servidor aceita preço praticado de 1 centavo até R$ 10.000,00 (1.000.000 centavos). */
export const PRECO_MAXIMO_CENTAVOS = 1_000_000;

/** Mensagem de erro para um preço digitado; null quando vazio (vale o padrão) ou válido. */
export function erroDoPrecoDigitado(texto: string | undefined, nomeSabor: string): string | null {
  if (texto === undefined || texto.trim() === '') return null;
  const centavos = textoParaCentavos(texto);
  if (centavos === null) return `Preço inválido em ${nomeSabor}: use um valor como 5,00.`;
  if (centavos <= 0) return `O preço de ${nomeSabor} precisa ser maior que zero.`;
  if (centavos > PRECO_MAXIMO_CENTAVOS) return `O preço de ${nomeSabor} passa do máximo de R$ 10.000,00.`;
  return null;
}

/** Preço do sabor no canal: a 99 usa o preço próprio quando existe; Balcão e WhatsApp usam a tabela. */
export function precoNoCanal(produto: ProdutoVenda, canal: Canal): number {
  if (canal === '99food' && typeof produto.preco_99food_centavos === 'number' && produto.preco_99food_centavos > 0) {
    return produto.preco_99food_centavos;
  }
  return produto.preco_centavos;
}

/** Preço efetivo do sabor na venda: usa o preço digitado (se válido) ou o preço padrão do canal. */
export function precoDaVenda(produto: ProdutoVenda, canal: Canal, textoEditado?: string): number {
  if (textoEditado !== undefined && textoEditado.trim() !== '') {
    const parseado = textoParaCentavos(textoEditado);
    if (parseado !== null) return parseado;
  }
  return precoNoCanal(produto, canal);
}

export type Quantidades = Record<number, number>;

export interface LinhaVenda {
  quantidade: number;
  preco_centavos: number;
  alterado: boolean;
}

/**
 * Linhas de um sabor na venda. Com preço digitado, só `unidadesAlteradas` (padrão 1) saem por ele; as outras
 * ficam no preço do canal. Ex.: 4 un. a 5,00 com uma por 3,00 = [3 x 5,00, 1 x 3,00].
 */
export function linhasDoSabor(p: ProdutoVenda, canal: Canal, quantidade: number, texto?: string, unidadesAlteradas = 1): LinhaVenda[] {
  const padrao = precoNoCanal(p, canal);
  const preco = precoDaVenda(p, canal, texto);
  if (preco === padrao) return [{ quantidade, preco_centavos: padrao, alterado: false }];
  const alteradas = Math.min(quantidade, Math.max(1, unidadesAlteradas));
  return [
    ...(quantidade > alteradas ? [{ quantidade: quantidade - alteradas, preco_centavos: padrao, alterado: false }] : []),
    { quantidade: alteradas, preco_centavos: preco, alterado: true },
  ];
}

export function somarTotal(
  produtos: ProdutoVenda[],
  quantidades: Quantidades,
  canal: Canal,
  precos?: Record<number, string>,
  alteradas?: Record<number, number>
): number {
  return produtos.reduce((soma, p) => {
    const qtd = quantidades[p.id] ?? 0;
    if (qtd === 0) return soma;
    return soma + linhasDoSabor(p, canal, qtd, precos?.[p.id], alteradas?.[p.id]).reduce((s, l) => s + l.quantidade * l.preco_centavos, 0);
  }, 0);
}

export function contarUnidades(quantidades: Quantidades): number {
  return Object.values(quantidades).reduce((soma, q) => soma + q, 0);
}

/** Quantidade de 0 a 999 (limite do servidor). */
export function ajustarQuantidade(atual: number, delta: number): number {
  return Math.min(999, Math.max(0, atual + delta));
}

// ---------------------------------------------------------------------------
// Encomendas: o estado do pedido do servidor vira os rótulos que a Camila conhece.
// ---------------------------------------------------------------------------

export type StatusPedido = 'recebido' | 'sinal_pago' | 'em_producao' | 'pronto' | 'entregue' | 'cancelado';
export type RotuloEncomenda = 'Pendente' | 'Produzindo' | 'Entregue' | 'Cancelada';

export function rotuloEncomenda(status: StatusPedido): RotuloEncomenda {
  if (status === 'cancelado') return 'Cancelada';
  if (status === 'entregue') return 'Entregue';
  if (status === 'em_producao' || status === 'pronto') return 'Produzindo';
  return 'Pendente';
}

export interface ResumoPagamento {
  status: StatusPedido;
  total_centavos: number;
  pago_centavos: number;
  sinal_exigido_centavos: number;
}

/** Pago = total quitado. "Sinal pago" = sinal exigido já recebido, falta o saldo. */
export function situacaoPagamento(p: ResumoPagamento): 'pago' | 'sinal' | 'aberto' {
  if (p.total_centavos > 0 && p.pago_centavos >= p.total_centavos) return 'pago';
  if (p.pago_centavos > 0 && p.pago_centavos >= p.sinal_exigido_centavos) return 'sinal';
  return 'aberto';
}

export type AcaoEncomenda =
  | { tipo: 'sinal'; valor_centavos: number }
  | { tipo: 'saldo'; valor_centavos: number }
  | { tipo: 'status'; para: 'em_producao' | 'pronto' | 'entregue' };

/** Próximo passo natural da encomenda (o botão grande do cartão). Null = nada a fazer. */
export function proximaAcao(p: ResumoPagamento): AcaoEncomenda | null {
  if (p.status === 'cancelado' || p.status === 'entregue') return null;
  const faltaSinal = p.sinal_exigido_centavos - p.pago_centavos;
  if ((p.status === 'recebido' || p.status === 'sinal_pago') && faltaSinal > 0) {
    return { tipo: 'sinal', valor_centavos: faltaSinal };
  }
  if (p.status === 'recebido' || p.status === 'sinal_pago') return { tipo: 'status', para: 'em_producao' };
  if (p.status === 'em_producao') return { tipo: 'status', para: 'pronto' };
  const saldo = p.total_centavos - p.pago_centavos;
  if (saldo > 0) return { tipo: 'saldo', valor_centavos: saldo };
  return { tipo: 'status', para: 'entregue' };
}

export function formatarData(iso: string | null | undefined): string {
  if (!iso) return '';
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return '';
  return data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** dd/mm a partir de uma data ISO (validade do código). */
export function formatarDiaMes(iso: string | null | undefined): string {
  return formatarData(iso).slice(0, 5);
}

/** 'AAAA-MM-DD' (campo de data) vira ISO às 18h locais; fora do formato vira null. */
export function dataParaIso(valor: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
  return new Date(`${valor}T18:00:00`).toISOString();
}

/** ISO vira 'AAAA-MM-DD' no horário local (para preencher o campo de data). */
export function isoParaData(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

export function hojeIso(): string {
  return isoParaData(new Date().toISOString());
}

/** "AAAA-MM-DD" do servidor para dd/mm/aaaa. */
export function dataNascimentoBr(valor: string | null | undefined): string {
  const m = valor ? /^(\d{4})-(\d{2})-(\d{2})/.exec(valor) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** Telefone guardado (55DDDNÚMERO) para exibir: (11) 91234-5678. */
export function formatarTelefone(telefone: string | null | undefined): string {
  if (!telefone) return '';
  const d = telefone.replace(/^55/, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return telefone;
}

// ---------------------------------------------------------------------------
// Abas das Encomendas (Hoje / Próximas / Concluídas), com os dias no fuso de São Paulo.
// ---------------------------------------------------------------------------

export type FiltroEncomendas = 'hoje' | 'proximas' | 'concluidas';
export const FILTROS_ENCOMENDAS: FiltroEncomendas[] = ['hoje', 'proximas', 'concluidas'];

export function filtroDaUrl(valor: string | null | undefined): FiltroEncomendas {
  return FILTROS_ENCOMENDAS.find((f) => f === valor) ?? 'hoje';
}

/** 'AAAA-MM-DD' do dia em America/Sao_Paulo (independe do fuso do aparelho). */
export function diaSaoPaulo(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
}

function somarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const ABERTOS = 'recebido,sinal_pago,em_producao,pronto';
const DESDE_SEMPRE = '2000-01-01T00:00:00.000Z';

/**
 * Parâmetros de GET /api/pedidos para cada aba. Hoje inclui as atrasadas (ainda abertas);
 * Próximas começa amanhã; Concluídas = entregues e canceladas, mais recentes primeiro.
 * O Brasil não tem horário de verão desde 2019, então o fuso é -03:00 fixo.
 */
export function paramsDoFiltro(filtro: FiltroEncomendas, agora: Date = new Date()): Record<string, string> {
  const hoje = diaSaoPaulo(agora);
  if (filtro === 'hoje') {
    return { status: ABERTOS, entrega_de: DESDE_SEMPRE, entrega_ate: `${hoje}T23:59:59.999-03:00`, ordem: 'entrega', direcao: 'asc' };
  }
  if (filtro === 'proximas') {
    return { status: ABERTOS, entrega_de: `${somarDias(hoje, 1)}T00:00:00.000-03:00`, ordem: 'entrega', direcao: 'asc' };
  }
  return { status: 'entregue,cancelado', entrega_de: DESDE_SEMPRE, ordem: 'entrega', direcao: 'desc' };
}
