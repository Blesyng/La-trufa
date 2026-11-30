// Modelos de impressão e seus tamanhos de papel (mm).
export const FORMATOS = {
  'poster-a5': { rotulo: 'Pôster A5', descricao: 'Cartaz para o balcão (148 × 210 mm)', pagina: 'A5', larguraMm: 148, alturaMm: 210 },
  'poster-a4': { rotulo: 'Pôster A4', descricao: 'Cartaz grande (210 × 297 mm)', pagina: 'A4', larguraMm: 210, alturaMm: 297 },
  'etiquetas-12': { rotulo: 'Etiquetas A4 · 12', descricao: '12 por folha (2 × 6, 99 × 46 mm)', pagina: 'A4', larguraMm: 99, alturaMm: 46, colunas: 2, linhas: 6 },
  'etiquetas-24': { rotulo: 'Etiquetas A4 · 24', descricao: '24 por folha (3 × 8, 66 × 34 mm)', pagina: 'A4', larguraMm: 66, alturaMm: 34, colunas: 3, linhas: 8 },
  termica: { rotulo: 'Térmica 50 × 30', descricao: 'Rolo de etiquetas, 1 por página (50 × 30 mm)', pagina: '50mm 30mm', larguraMm: 50, alturaMm: 30 },
} as const;

export type ChaveFormato = keyof typeof FORMATOS;
