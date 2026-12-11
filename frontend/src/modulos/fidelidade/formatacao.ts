/** Máscara de WhatsApp enquanto digita: (11) 99999-8888. */
export function mascararWhatsapp(texto: string): string {
  let d = texto.replace(/\D/g, '');
  if (d.startsWith('55') && d.length > 11) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length === 0) return '';
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** WhatsApp guardado (5511999998888) para exibir. */
export function exibirWhatsapp(guardado: string): string {
  return mascararWhatsapp(guardado.replace(/^55/, ''));
}

/** Link do WhatsApp com texto pronto. */
export function linkWhatsapp(guardado: string, texto?: string): string | null {
  const d = guardado.replace(/\D/g, '');
  if (d === '') return null;
  const numero = d.startsWith('55') && d.length >= 12 ? d : `55${d}`;
  return `https://wa.me/${numero}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
}

/** Confere se o WhatsApp informado tem pelo menos DDD + 8 dígitos. */
export function whatsappValido(valor: string | null | undefined): valor is string {
  if (!valor) return false;
  return valor.replace(/\D/g, '').length >= 10;
}

export function dinheiro(centavos: string | number | null | undefined): string {
  const valor = Math.trunc(Number(centavos ?? 0));
  if (!Number.isSafeInteger(valor)) return 'R$ 0,00';
  const negativo = valor < 0;
  const abs = BigInt(Math.abs(valor));
  const reais = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${negativo ? '-' : ''}R$ ${reais},${frac}`;
}

export function dataCurta(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export function dataHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export const NOME_CANAL: Record<string, string> = {
  whatsapp: 'WhatsApp',
  '99food': '99Food',
  ifood: 'iFood',
  balcao: 'Balcão',
  loja: 'Loja',
  manual: 'Manual',
};

export const nomeCanal = (c: string | null | undefined) => (c ? NOME_CANAL[c] ?? c : '');

export const NOME_STATUS_PEDIDO: Record<string, string> = {
  recebido: 'Recebido',
  sinal_pago: 'Sinal pago',
  em_producao: 'Em preparo',
  pronto: 'Pronto',
  entregue: 'Entregue',
  cancelado: 'Cancelado',
};

export const nomeStatusPedido = (status: string | null | undefined): string =>
  status ? NOME_STATUS_PEDIDO[status] ?? status : '';

/** Normaliza usuário do Instagram removendo '@' ou URL inicial. */
export function limparInstagram(valor: string | null | undefined): string {
  if (!valor) return '';
  return valor
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .replace(/^@+/, '')
    .replace(/\/+$/, '')
    .trim();
}

export function exibirInstagram(valor: string | null | undefined): string {
  const usuario = limparInstagram(valor);
  return usuario ? `@${usuario}` : '';
}

export function linkInstagram(valor: string | null | undefined): string | null {
  const usuario = limparInstagram(valor);
  return usuario ? `https://instagram.com/${encodeURIComponent(usuario)}` : null;
}

/** Valida URL de foto de produto para evitar protocolos inseguros. */
export function urlFotoSegura(foto: string | null | undefined): string | null {
  if (!foto) return null;
  const limpa = foto.trim();
  if (/^(https?:\/\/|\/|data:image\/)/i.test(limpa)) return limpa;
  return null;
}

export interface DadosMensagemWhatsappCliente {
  nome: string;
  selosAtuais: number;
  selosNecessarios: number;
  saborFavorito?: string | null;
  descricaoPremio?: string | null;
}

/** Mensagem personalizada de WhatsApp para o cliente do Cartão Fidelidade. */
export function mensagemWhatsappCliente({
  nome,
  selosAtuais,
  selosNecessarios,
  saborFavorito,
  descricaoPremio,
}: DadosMensagemWhatsappCliente): string {
  const primeiroNome = nome.trim().split(/\s+/)[0] || 'cliente';
  const meta = Math.max(1, Math.floor(selosNecessarios || 10));
  const selos = Math.max(0, Math.floor(selosAtuais || 0));
  const premio = descricaoPremio?.trim() || 'dindin grátis';
  const favorito = saborFavorito?.trim();
  const fraseFavorito = favorito ? ` Já temos ${favorito} fresquinho por aqui 😋` : '';

  if (selos >= meta) {
    return `Oi, ${primeiroNome}! 🎉 Parabéns! Você já completou seu Cartão Fidelidade da La Truffa Doces e pode resgatar seu prêmio (${premio})!${fraseFavorito} Me chama aqui para escolher o seu sabor!`;
  }

  if (selos > 0) {
    const faltam = meta - selos;
    const textoSelos = selos === 1 ? '1 selo' : `${selos} selos`;
    const textoFaltam = faltam === 1 ? 'falta só 1 compra' : `faltam só ${faltam} compras`;
    return `Oi, ${primeiroNome}! Tudo bem? 🍫 Passando pela La Truffa Doces para avisar que você já tem ${textoSelos} no Cartão Fidelidade — ${textoFaltam} para ganhar seu ${premio}!${fraseFavorito}`;
  }

  return `Oi, ${primeiroNome}! Seja muito bem-vindo(a) ao Clube La Truffa Doces! 🍫✨ Quando quiser experimentar nossos dindins gourmet e doces fresquinhos, é só chamar por aqui — cada compra vale selo no seu Cartão Fidelidade!`;
}

export interface ItemPedidoWhatsapp {
  nome: string;
  quantidade: number;
  precoCentavos: number;
}

/** Monta resumo de pedido rápido do cardápio para enviar ao WhatsApp da loja. */
export function mensagemPedidoWhatsapp({
  loja,
  itens,
  totalCentavos,
}: {
  loja?: string | null;
  itens: ItemPedidoWhatsapp[];
  totalCentavos: number;
}): string {
  const nomeLoja = loja?.trim() || 'La Truffa Doces';
  const linhas = itens.map(
    (item) => `- ${item.quantidade}x ${item.nome} (${dinheiro(item.precoCentavos * item.quantidade)})`
  );
  return `Olá, ${nomeLoja}! 🍫 Gostaria de fazer um pedido:\n\n${linhas.join('\n')}\n\n*Total estimado:* ${dinheiro(totalCentavos)}\n\nPode confirmar a disponibilidade e a entrega?`;
}
