// Dinheiro e percentuais da tela de custos. Tudo em inteiros: centavos para dinheiro e
// pontos-base (100 bp = 1%) para percentuais. Nada aqui usa ponto flutuante para valores.

/** 'R$ 6,00'. Negativo vira '-R$ 0,22' (lucro negativo precisa aparecer, nunca virar traço). */
export function reais(centavos: number): string {
  if (!Number.isSafeInteger(centavos)) return '—';
  const negativo = centavos < 0;
  const c = BigInt(Math.abs(centavos));
  const inteiro = (c / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const resto = (c % 100n).toString().padStart(2, '0');
  return `${negativo ? '-' : ''}R$ ${inteiro},${resto}`;
}

/** Texto para a API (reais com vírgula, sem milhar): 600 -> '6,00'. */
export function reaisParaEnvio(centavos: number): string {
  const c = BigInt(Math.max(0, centavos));
  return `${c / 100n},${(c % 100n).toString().padStart(2, '0')}`;
}

/** Pontos-base para o campo de texto: 2300 -> '23'; 2350 -> '23,5'; 2355 -> '23,55'. */
export function bpParaTexto(bp: number): string {
  const inteiro = Math.trunc(bp / 100);
  const resto = bp % 100;
  if (resto === 0) return String(inteiro);
  const fracao = String(resto).padStart(2, '0').replace(/0$/, '');
  return `${inteiro},${fracao}`;
}

/** Texto digitado ('23', '23,5', '23.55') para pontos-base; null se inválido ou com mais de 2 casas. */
export function textoParaBp(texto: string): number | null {
  const m = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(texto.trim());
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return bp <= 10000 ? bp : null;
}

/** Percentual da API (número com até 2 casas) para '75,08%'; null vira traço. */
export function percentual(valor: number | null): string {
  if (valor === null) return '—';
  return `${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(valor)}%`;
}

/** Pontos-base para exibição: 2300 -> '23%'; 2350 -> '23,5%'. */
export function bpParaExibir(bp: number): string {
  return `${bpParaTexto(bp)}%`;
}
