import { mensagemWhatsappCliente } from '../fidelidade/formatacao';
import type { PerfilCliente, Promocao } from './api';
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

const DIAS_SUMIDO = 30;

/** Mensagens prontas para chamar o cliente, conforme selos, tempo sem comprar, aniversário e sabor favorito. */
export function sugestoesParaCliente(c: PerfilCliente, promocao: Promocao, hoje = new Date()): { titulo: string; texto: string }[] {
  const nome = c.nome.trim().split(/\s+/)[0];
  const saida: { titulo: string; texto: string }[] = [];
  if (c.cartao) {
    saida.push({
      titulo: c.cartao.selos_atuais >= promocao.selos_necessarios ? 'Prêmio pronto' : 'Selos do cartão',
      texto: mensagemWhatsappCliente({
        nome: c.nome,
        selosAtuais: c.cartao.selos_atuais,
        selosNecessarios: promocao.selos_necessarios,
        saborFavorito: c.sabor_favorito,
        descricaoPremio: promocao.descricao_premio,
      }),
    });
  }
  if (c.data_nascimento && Number(c.data_nascimento.slice(5, 7)) === hoje.getMonth() + 1) {
    saida.push({ titulo: 'Aniversário', texto: `Oi, ${nome}! 🎂 Este mês é o seu aniversário e a La Truffa Doces deseja tudo de mais doce para você! 🍫` });
  }
  if (c.ultima_compra && hoje.getTime() - new Date(c.ultima_compra).getTime() > DIAS_SUMIDO * 86_400_000) {
    saida.push({ titulo: 'Saudade', texto: `Oi, ${nome}! Saudade de você por aqui 🍫 Quer ver os sabores de hoje?` });
  }
  if (c.sabor_favorito) {
    saida.push({ titulo: 'Tem o favorito', texto: `Oi, ${nome}! Hoje tem ${c.sabor_favorito} fresquinho na La Truffa Doces 😋 Quer que eu separe para você?` });
  }
  return saida;
}
