// Caminho interno seguro para redirecionamento (parâmetro `from`). Aceita só caminhos do
// próprio app ('/x'). Recusa '//' (URL de outro host), '/\' (navegadores tratam como '//'),
// barra invertida, caracteres de controle e qualquer esquema ('https:', 'javascript:').
export function caminhoInternoSeguro(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  if (!valor.startsWith('/') || valor.startsWith('//') || valor.startsWith('/\\')) return null;
  if (valor.includes('\\')) return null;
  if (valor.split('').some((letra) => letra.charCodeAt(0) < 32)) return null;

  // Confere com a URL de verdade: qualquer origem diferente da base é recusada.
  const base = 'http://app.interno';
  try {
    const url = new URL(valor, base);
    if (url.origin !== base) return null;
  } catch {
    return null;
  }
  return valor;
}

/** Lê o `from` do state do React Router (vem de Navigate), sem confiar no formato. */
export function lerFromDoEstado(estado: unknown): string | null {
  if (typeof estado !== 'object' || estado === null) return null;
  return caminhoInternoSeguro((estado as { from?: unknown }).from);
}
