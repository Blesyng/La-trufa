import { formatarData, formatarDiaMes, formatarReais } from './dominio';

// Textos de WhatsApp. Resumo e recibo são os do sistema antigo (legado v1.1), palavra por palavra;
// só a data sai como dd/mm/aaaa. O código de fidelidade é texto novo e curto.

export interface ItemTexto {
  quantidade: number;
  nome: string;
  total_centavos: number;
}

export interface PedidoTexto {
  cliente: string;
  itens: ItemTexto[];
  total_centavos: number;
  /** Pendente, Produzindo, Entregue ou Pago (os rótulos do sistema antigo). */
  status: string;
  /** ISO da entrega; vazio vira "A combinar". */
  entrega_em: string | null;
}

export function resumoDoPedido(p: PedidoTexto): string {
  const itens = p.itens.map((i) => `- ${i.quantidade}x ${i.nome}: ${formatarReais(i.total_centavos)}`).join('\n');
  return `*Olá, ${p.cliente}!* 🍬
Aqui está o resumo do seu pedido:

${itens}

*Total:* ${formatarReais(p.total_centavos)}
*Status:* ${p.status}
*Previsão de Entrega:* ${formatarData(p.entrega_em) || 'A combinar'}

Agradecemos a preferência!`;
}

export function reciboComSinal50(p: PedidoTexto): string {
  const metade = p.total_centavos / 2;
  let texto = `Olá, *${p.cliente}*! Tudo bem? 🧁\n\n`;
  texto += 'Aqui está o resumo da sua encomenda na *La Truffa Doces*:\n\n';
  for (const i of p.itens) texto += `▫️ ${i.quantidade}x ${i.nome} - ${formatarReais(i.total_centavos)}\n`;
  texto += `\n📅 *Data de Entrega:* ${formatarData(p.entrega_em) || 'A combinar'}\n`;
  texto += `💰 *Valor Total:* ${formatarReais(p.total_centavos)}\n\n`;
  texto += '⚠️ Para confirmar sua encomenda, pedimos um sinal de 50% do valor total:\n';
  texto += `*Sinal (50%):* ${formatarReais(metade)}\n\n`;
  texto += `O restante (${formatarReais(metade)}) deverá ser pago no momento da entrega.\n\n`;
  texto += 'Agradecemos a preferência! 🥰';
  return texto;
}

export function mensagemDoCodigo(codigo: string, expiraEm: string | null | undefined, linkCartao: string): string {
  const validade = formatarDiaMes(expiraEm);
  return `Obrigada pela compra! 🍫 Seu código do Cartão Fidelidade La Truffa: *${codigo}*${
    validade ? ` (válido até ${validade})` : ''
  }.\nDigite em ${linkCartao} e ganhe seu selo!`;
}

/** Link do WhatsApp. Sem telefone abre a escolha de contato. */
export function linkWhatsApp(texto: string, telefone?: string | null): string {
  const numero = telefone ? telefone.replace(/\D/g, '') : '';
  return `https://api.whatsapp.com/send?${numero ? `phone=${numero}&` : ''}text=${encodeURIComponent(texto)}`;
}

/** Só abrir a conversa (toque no número do cliente). */
export function linkConversa(telefone: string): string {
  return `https://wa.me/${telefone.replace(/\D/g, '')}`;
}

export function linkDoCartao(): string {
  return `${window.location.origin}/fidelidade`;
}
