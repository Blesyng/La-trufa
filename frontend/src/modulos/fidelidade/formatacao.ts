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
export function linkWhatsapp(guardado: string, texto?: string): string {
  const d = guardado.replace(/\D/g, '');
  const numero = d.startsWith('55') ? d : `55${d}`;
  return `https://wa.me/${numero}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
}

export function dinheiro(centavos: string | number | null | undefined): string {
  const n = Number(centavos ?? 0) / 100;
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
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
