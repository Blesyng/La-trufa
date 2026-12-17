// Períodos do relatório em datas 'AAAA-MM-DD' do calendário local da Camila (sem fuso: só texto).

export type TipoPeriodo = '7' | '15' | '30' | 'mes' | 'passado' | 'personalizado';

const dois = (n: number) => String(n).padStart(2, '0');

export function dataTexto(d: Date): string {
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
}

/** Primeiro e último dia do mês de `base` deslocado `deslocamento` meses (0 = este mês, -1 = passado). */
export function limitesDoMes(base: Date, deslocamento = 0): { de: string; ate: string } {
  const primeiro = new Date(base.getFullYear(), base.getMonth() + deslocamento, 1);
  const ultimo = new Date(primeiro.getFullYear(), primeiro.getMonth() + 1, 0);
  return { de: dataTexto(primeiro), ate: dataTexto(ultimo) };
}

/** 'AAAA-MM' do mês de `base` deslocado. */
export function mesTexto(base: Date, deslocamento = 0): string {
  const d = new Date(base.getFullYear(), base.getMonth() + deslocamento, 1);
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}`;
}

/** '2026-11-05' vira '05/11/2026'. */
export function dataParaExibir(texto: string): string {
  const [a, m, d] = texto.split('-');
  return `${d}/${m}/${a}`;
}

/** '2026-11' vira 'novembro de 2026'. */
export function mesParaExibir(mes: string): string {
  const [a, m] = mes.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(a, m - 1, 1));
}

/** '2026-11' vira 'nov'. */
export function mesCurto(mes: string): string {
  const [a, m] = mes.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', { month: 'short' }).format(new Date(a, m - 1, 1)).replace('.', '');
}

export function periodoDe(tipo: TipoPeriodo, hoje: Date = new Date()): { de: string; ate: string } | null {
  if (tipo === 'mes') return limitesDoMes(hoje, 0);
  if (tipo === 'passado') return limitesDoMes(hoje, -1);
  if (tipo === '7' || tipo === '15' || tipo === '30') {
    // Últimos N dias contando hoje.
    return { de: dataTexto(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - Number(tipo) + 1)), ate: dataTexto(hoje) };
  }
  return null;
}
