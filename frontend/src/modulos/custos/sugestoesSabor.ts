// Catálogo curado e utilitários puros para autocomplete e sugestão de nome de sabores.
// Sem efeitos colaterais nem acesso a rede — usado no cadastro de sabores e receitas.

export const SABORES_POPULARES: readonly string[] = [
  'Ninho com Nutella',
  'Morango com Nutella',
  'Oreo',
  'Maracujá',
  'Paçoca',
  'Prestígio',
  'Ovomaltine',
  'Pudim',
  'Coco Cremoso',
  'Brigadeiro',
  'Limão Siciliano',
  'Doce de Leite',
  'KitKat',
  'Sensação',
  'Pistache',
  'Mousse de Chocolate',
  'Danoninho',
  'Beijinho',
  'Abacaxi ao Vinho',
  'Chiclete',
  'Uva',
  'Mousse de Morango',
  'Ninho com Morango',
  'Torta de Limão',
  'Churros',
];

/** Normaliza texto removendo acentos, padronizando minúsculas e espaços simples. */
export function normalizarTextoSabor(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Tira do nome de uma receita o sufixo interno "(receita base)", que não deve ir para o cardápio. */
export function nomeLimpoDeSabor(texto: string): string {
  return texto.replace(/\s*\(\s*receita(?:\s+base)?\s*\)\s*$/i, '').trim();
}

/**
 * Filtra sugestões de sabor sem diferenciar maiúsculas ou acentos.
 * Combina sugestões extras (receitas/produtos já cadastrados) com o catálogo curado, sem duplicatas.
 */
export function filtrarSugestoesSabor(
  texto: string,
  extras: readonly string[] = [],
  limite = 8,
): string[] {
  if (limite <= 0) return [];

  const vistos = new Set<string>();
  const candidatos: string[] = [];

  for (const item of [...extras, ...SABORES_POPULARES]) {
    const limpo = nomeLimpoDeSabor(item).replace(/\s+/g, ' ');
    if (!limpo) continue;
    const chave = normalizarTextoSabor(limpo);
    if (!chave || vistos.has(chave)) continue;
    vistos.add(chave);
    candidatos.push(limpo);
  }

  const termo = normalizarTextoSabor(texto);
  if (!termo) return candidatos.slice(0, limite);

  const palavras = termo.split(' ').filter(Boolean);
  const comeca: string[] = [];
  const contemFrase: string[] = [];
  const contemPalavras: string[] = [];

  for (const candidato of candidatos) {
    const norm = normalizarTextoSabor(candidato);
    if (norm.startsWith(termo)) {
      comeca.push(candidato);
    } else if (norm.includes(termo)) {
      contemFrase.push(candidato);
    } else if (palavras.length > 1 && palavras.every((palavra) => norm.includes(palavra))) {
      contemPalavras.push(candidato);
    }
  }

  return [...comeca, ...contemFrase, ...contemPalavras].slice(0, limite);
}

const TERMOS_BASE_CONTEM: readonly string[] = [
  'leite condensado',
  'creme de leite',
  'liga neutra',
  'emulsificante',
  'saquinho',
  'palito',
  'adesivo',
  'etiqueta',
  'embalagem',
  'caixa',
];

const PADRAO_LEITE_COMUM =
  /^leite(?:\s+(?:integral|desnatado|semidesnatado|semi[\s-]desnatado|uht|liquido|de\s+vaca|fresco|pasteurizado|zero\s+lactose|longa\s+vida|tipo\s+[abc]))*$/;

const PADRAO_BASE_INICIO =
  /^(?:acucar|agua|manteiga|margarina|sal|oleo|glucose|glicose|fermento|bicarbonato|amido\s+de\s+milho|gelatina\s+sem\s+sabor)\b/;

const APELIDOS_PROTAGONISTAS: ReadonlyArray<{ padrao: RegExp; rotulo: string }> = [
  { padrao: /\bninho\b/, rotulo: 'Ninho' },
  { padrao: /\bnutella\b/, rotulo: 'Nutella' },
  { padrao: /\boreo\b/, rotulo: 'Oreo' },
  { padrao: /\bkit\s*kat\b/, rotulo: 'KitKat' },
  { padrao: /\bovomaltine\b/, rotulo: 'Ovomaltine' },
  { padrao: /\bpacoca\b/, rotulo: 'Paçoca' },
  { padrao: /\bprestigio\b/, rotulo: 'Prestígio' },
  { padrao: /\bdanoninho\b/, rotulo: 'Danoninho' },
  { padrao: /\bdoce\s+de\s+leite\b/, rotulo: 'Doce de Leite' },
  { padrao: /\bleite\s+de\s+coco\b/, rotulo: 'Coco' },
  { padrao: /\bcoco\b/, rotulo: 'Coco' },
  { padrao: /\bpistache\b/, rotulo: 'Pistache' },
  { padrao: /\blimao\s+siciliano\b/, rotulo: 'Limão Siciliano' },
];

const PREPOSICOES_MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'e', 'ao', 'a', 'em']);

function ehIngredienteBaseGenerico(norm: string): boolean {
  if (!norm) return true;
  if (
    /\bninho\b/.test(norm) ||
    /\bleite\s+em\s+po\b/.test(norm) ||
    /\bdoce\s+de\s+leite\b/.test(norm) ||
    /\bleite\s+de\s+coco\b/.test(norm)
  ) {
    return false;
  }
  if (PADRAO_LEITE_COMUM.test(norm)) return true;
  if (PADRAO_BASE_INICIO.test(norm)) return true;
  return TERMOS_BASE_CONTEM.some((termo) => norm.includes(termo));
}

function capitalizarNomeSabor(texto: string): string {
  return texto
    .split(/\s+/)
    .filter(Boolean)
    .map((palavra, indice) => {
      const minuscula = palavra.toLowerCase();
      if (indice > 0 && PREPOSICOES_MINUSCULAS.has(minuscula)) return minuscula;
      // Preserva grafia intencional interna como KitKat.
      if (/[A-Z]/.test(palavra.slice(1)) && /[a-z]/.test(palavra)) return palavra;
      return minuscula.charAt(0).toUpperCase() + minuscula.slice(1);
    })
    .join(' ');
}

function extrairProtagonista(nomeOriginal: string): string | null {
  const limpo = nomeOriginal.trim().replace(/\s+/g, ' ');
  const norm = normalizarTextoSabor(limpo);
  if (ehIngredienteBaseGenerico(norm)) return null;

  for (const { padrao, rotulo } of APELIDOS_PROTAGONISTAS) {
    if (padrao.test(norm)) return rotulo;
  }

  if (/^leite\s+em\s+po\b/.test(norm)) return 'Leite em Pó';

  let nome = limpo
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|g|gr|ml|l|un|und)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  nome = nome
    .replace(
      /^(?:polpa|suco|concentrado|pasta|creme|geleia|geléia|calda|cobertura|recheio|essencia|essência|extrato|po|pó|biscoito|bolacha|fruta|pedacos|pedaços)\s+(?:de|da|do|sabor)\s+/i,
      '',
    )
    .replace(/^(?:biscoito|bolacha)\s+/i, '')
    .replace(
      /\s+(?:em\s+p[oó]|ralad[oa]|picad[oa]|fresc[oa]|congelad[oa]|triturad[oa]|esfarelad[oa]|natural|integral|concentrad[oa]|em\s+flocos|em\s+gotas)$/i,
      '',
    )
    .replace(/^[-–—,:;]+|[-–—,:;]+$/g, '')
    .trim();

  if (!nome) return null;
  if (ehIngredienteBaseGenerico(normalizarTextoSabor(nome))) return null;
  return capitalizarNomeSabor(nome);
}

function prefixoDaCategoria(categoria?: string): string {
  if (!categoria) return '';
  const norm = normalizarTextoSabor(categoria);
  if (!norm || norm === 'outros') return '';
  if (norm.includes('dindin')) return 'Dindin de';
  if (norm.includes('trufa') || norm.includes('bombom')) return 'Trufa de';
  if (norm.includes('bolo de pote')) return 'Bolo de Pote de';
  if (norm.includes('bolo')) return 'Bolo de';
  if (norm.includes('sorvete')) return 'Sorvete de';
  if (norm.includes('cone')) return 'Cone de';
  if (norm.includes('brownie')) return 'Brownie de';
  if (norm.includes('brigadeiro')) return 'Brigadeiro de';
  return '';
}

/**
 * Monta um nome natural usando os 1–2 sabores protagonistas da lista de ingredientes,
 * ignorando ingredientes base genéricos e embalagens.
 */
export function sugerirNomePorIngredientes(
  nomesIngredientes: readonly string[],
  categoria?: string,
): string {
  const protagonistas: string[] = [];
  const vistos = new Set<string>();

  for (const nome of nomesIngredientes) {
    const protagonista = extrairProtagonista(nome);
    if (!protagonista) continue;
    const chave = normalizarTextoSabor(protagonista);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    protagonistas.push(protagonista);
    if (protagonistas.length === 2) break;
  }

  if (protagonistas.length === 0) return '';
  const baseSabor =
    protagonistas.length === 1
      ? protagonistas[0]
      : `${protagonistas[0]} com ${protagonistas[1]}`;

  const prefixo = prefixoDaCategoria(categoria);
  if (!prefixo) return baseSabor;

  const radicalPrefixo = normalizarTextoSabor(prefixo.replace(/\s+de$/i, ''));
  if (normalizarTextoSabor(baseSabor).startsWith(radicalPrefixo)) {
    return baseSabor;
  }
  return `${prefixo} ${baseSabor}`;
}
