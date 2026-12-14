'use strict';
/**
 * Valores de referência por 100 g dos ingredientes comuns de confeitaria, achados pelo NOME do item.
 *
 * Fontes: TACO 4ª edição (UNICAMP) para energia, carboidrato, proteína, gorduras, fibra e sódio da
 * maioria; USDA FoodData Central para o que a TACO não traz (leite fluido, cacau, coco seco, avelã...)
 * e rótulos para marcas. A TACO não separa açúcares nem lactose: nesses itens são estimativas
 * (fruta = carboidrato menos fibra; leite = lactose; industrializado = rótulo comum).
 * O rótulo digitado pela loja sempre vale mais do que estes números.
 */
const COLUNAS = [
  'kcal', 'carboidratos_g', 'acucares_totais_g', 'acucares_adicionados_g', 'lactose_g', 'proteinas_g',
  'gorduras_totais_g', 'gorduras_saturadas_g', 'gorduras_trans_g', 'fibra_g', 'sodio_mg',
];

// [nomes, valores na ordem de COLUNAS, { densidade g/ml, unidade: peso de 1 un em g, marca: aceita sobras no nome }]
const ITENS = [
  // Leite e derivados
  [['leite integral', 'leite uht', 'leite de vaca', 'leite'], [61, 4.8, 4.8, 0, 4.8, 3.2, 3.3, 1.9, 0.1, 0, 64], { densidade: 1.03 }],
  [['leite semidesnatado', 'leite semi desnatado'], [46, 4.9, 4.9, 0, 4.9, 3.3, 1.5, 0.9, 0, 0, 60], { densidade: 1.03 }],
  [['leite desnatado'], [35, 4.9, 4.9, 0, 4.9, 3.4, 0.2, 0.1, 0, 0, 51], { densidade: 1.03 }],
  [['leite em po', 'leite po', 'leite ninho', 'ninho'], [497, 39.2, 39.2, 0, 39.2, 25.4, 26.9, 16.3, 0.9, 0, 323]],
  [['leite em po desnatado', 'leite desnatado em po'], [362, 53, 53, 0, 53, 34.7, 0.9, 0.6, 0, 0, 432]],
  [['leite condensado', 'leite moca', 'moca'], [313, 57, 56, 45, 11, 7.7, 6.7, 4.2, 0.2, 0, 94], { densidade: 1.3 }],
  [['creme de leite', 'creme de leite fresco', 'nata'], [221, 4.5, 4.5, 0, 4.5, 1.5, 22.5, 11.8, 0.6, 0, 52]],
  [['doce de leite'], [306, 59.5, 58, 48, 10, 5.5, 6, 3.7, 0, 0, 120], { densidade: 1.3 }],
  [['iogurte natural', 'iogurte integral'], [61, 4.7, 4.7, 0, 3.5, 3.5, 3.3, 2.1, 0.1, 0, 46], { densidade: 1.03 }],
  [['iogurte morango', 'iogurte de morango'], [70, 9.7, 9.5, 6, 3, 2.7, 2.3, 1.4, 0, 0.2, 38], { densidade: 1.03 }],
  [['cream cheese'], [350, 5.5, 3.8, 0, 3.8, 6.2, 34.4, 20.2, 1, 0, 314]],
  [['requeijao', 'requeijao cremoso'], [257, 2.4, 2.4, 0, 2.4, 9.6, 23.4, 13.7, 0.7, 0, 558]],
  [['manteiga sem sal', 'manteiga'], [758, 0, 0, 0, 0.1, 0.4, 86, 51.5, 2.8, 0, 4]],
  [['manteiga com sal'], [726, 0.1, 0.1, 0, 0.1, 0.4, 82.4, 49.2, 3.3, 0, 579]],
  // Coco
  [['leite de coco'], [166, 2.2, 2.2, 0, 0, 1, 18.4, 15.6, 0, 0.7, 44]],
  [['coco ralado', 'coco seco', 'coco desidratado', 'coco em flocos', 'flocos de coco'], [660, 23.7, 7.4, 0, 0, 6.9, 64.5, 57.2, 0, 16.3, 37]],
  [['coco fresco', 'coco fresco ralado', 'polpa de coco', 'coco'], [406, 10.4, 5, 0, 0, 3.7, 42, 30, 0, 5.4, 15]],
  [['agua de coco'], [22, 5.3, 5.2, 0, 0, 0, 0, 0, 0, 0.1, 2]],
  // Açúcares
  [['acucar', 'acucar refinado', 'acucar cristal', 'acucar demerara', 'acucar de confeiteiro', 'acucar impalpavel'], [387, 99.5, 99.5, 99.5, 0, 0.3, 0, 0, 0, 0, 12], { marca: true }],
  [['acucar mascavo'], [369, 94.5, 94.5, 94.5, 0, 0.8, 0.1, 0, 0, 0, 25]],
  [['dextrose'], [364, 91, 91, 91, 0, 0, 0, 0, 0, 0, 0]],
  [['glucose', 'glucose de milho', 'xarope de glucose', 'glicose', 'glicose de milho'], [310, 78, 40, 40, 0, 0, 0, 0, 0, 0, 60], { densidade: 1.4 }],
  [['mel', 'mel de abelha'], [309, 84, 82, 82, 0, 0, 0, 0, 0, 0, 6], { densidade: 1.42 }],
  [['melado', 'melaco'], [297, 76.6, 74, 74, 0, 0, 0, 0, 0, 0, 4], { densidade: 1.4 }],
  [['rapadura'], [352, 90.8, 90, 90, 0, 1, 0.1, 0, 0, 0, 22]],
  // Chocolate e cacau
  [['chocolate ao leite', 'chocolate'], [540, 59.6, 55, 47, 8, 7.2, 30.3, 17.5, 0.3, 2.2, 77]],
  [['chocolate meio amargo', 'chocolate amargo'], [475, 62.4, 50, 49, null, 4.9, 29.9, 13.1, 0.1, 4.9, 9]],
  [['chocolate branco'], [539, 59.2, 59, 50, 9, 5.9, 32.1, 19.4, 0, 0.2, 90]],
  [['chocolate em po', 'chocolate po', 'chocolate em po 50'], [308, 78.7, 50.9, 50, 0, 10, 6.9, 4, 0, 18.5, 11]],
  [['cacau em po', 'cacau po', 'cacau 100', 'cacau'], [228, 57.9, 1.8, 0, 0, 19.6, 13.7, 8.1, 0, 37, 21]],
  [['achocolatado', 'achocolatado em po', 'nescau', 'toddy'], [401, 91.2, 75, 75, null, 4.2, 2.2, 1.1, 0, 3.9, 65]],
  [['nutella', 'creme de avela'], [542, 58, 56, 50, 4, 6.3, 31, 11, 0, 3, 42]],
  // Biscoitos, farinhas e cereais
  [['oreo', 'negresco', 'biscoito oreo', 'biscoito recheado', 'bolacha recheada', 'biscoito recheado de chocolate'], [472, 70.5, 37, 37, null, 6.4, 19.6, 6.2, 0.1, 3, 239]],
  [['biscoito maisena', 'bolacha maisena', 'biscoito maria', 'bolacha maria'], [443, 75.2, 22, 22, null, 8.1, 12, 3.9, 0.1, 2.1, 352]],
  [['farinha de trigo', 'trigo'], [360, 75.1, 0.3, 0, 0, 9.8, 1.4, 0.3, 0, 2.3, 1]],
  [['amido de milho', 'maisena', 'maizena'], [361, 87.1, 0, 0, 0, 0.6, 0, 0, 0, 0.7, 8]],
  [['polvilho', 'polvilho doce'], [351, 86.8, 0, 0, 0, 0.4, 0, 0, 0, 0.2, 2]],
  [['aveia', 'aveia em flocos', 'flocos de aveia', 'farinha de aveia'], [394, 66.6, 1, 0, 0, 13.9, 8.5, 1.5, 0, 9.1, 5]],
  [['milho verde', 'milho'], [138, 28.6, 6.3, 0, 0, 6.6, 0.6, 0.2, 0, 3.9, 1]],
  [['milho verde em conserva', 'milho em conserva', 'milho em lata'], [98, 17.1, 4.4, 0, 0, 3.2, 2.4, 0.6, 0, 4.6, 260]],
  // Oleaginosas
  [['amendoim', 'amendoim torrado', 'amendoim cru'], [544, 20.3, 4, 0, 0, 27.2, 43.9, 8.7, 0, 8, 0]],
  [['pacoca', 'pacoquinha'], [487, 52.4, 38, 36, 0, 16, 26.1, 4.1, 0, 7.3, 167]],
  [['pasta de amendoim', 'pasta de amendoim integral'], [598, 22.3, 6, 0, 0, 22.2, 51.4, 10.3, 0, 5, 17]],
  [['castanha de caju', 'xerem de caju', 'xerem'], [570, 29.1, 6, 0, 0, 18.5, 46.3, 7.7, 0, 3.7, 125]],
  [['castanha do para', 'castanha do brasil'], [643, 15.1, 2.3, 0, 0, 14.5, 63.5, 15.3, 0, 7.9, 1]],
  [['nozes', 'noz'], [620, 18.4, 2.6, 0, 0, 14, 59.4, 5.6, 0, 7.2, 5]],
  [['amendoas', 'amendoa'], [581, 29.5, 4.5, 0, 0, 18.6, 47.3, 4.8, 0, 11.6, 279]],
  [['avela', 'avelas'], [628, 16.7, 4.3, 0, 0, 15, 60.8, 4.5, 0, 9.7, 0]],
  [['pistache'], [560, 27.2, 7.7, 0, 0, 20.2, 45.3, 5.9, 0, 10.6, 1]],
  // Frutas
  [['morango', 'morangos', 'polpa de morango'], [30, 6.8, 5.1, 0, 0, 0.9, 0.3, 0, 0, 1.7, 0]],
  [['maracuja', 'polpa de maracuja', 'suco de maracuja'], [39, 9.6, 9.1, 0, 0, 0.8, 0.2, 0, 0, 0.5, 8]],
  [['suco de limao', 'limao'], [22, 7.3, 1.7, 0, 0, 0.6, 0.1, 0, 0, 0, 0]],
  [['manga', 'polpa de manga'], [48, 12.5, 11.4, 0, 0, 0.4, 0.2, 0.1, 0, 1.1, 7]],
  [['abacaxi'], [48, 12.3, 11.3, 0, 0, 0.9, 0.1, 0, 0, 1, 0]],
  [['polpa de abacaxi'], [31, 7.8, 7.5, 0, 0, 0.5, 0.1, 0, 0, 0.3, 1]],
  [['uva', 'uvas'], [53, 13.6, 12.7, 0, 0, 0.7, 0.2, 0, 0, 0.9, 0]],
  [['suco de uva', 'suco de uva integral', 'polpa de uva'], [58, 14.7, 14.5, 0, 0, 0, 0, 0, 0, 0.2, 10]],
  [['uva passa', 'uvas passas', 'passas'], [299, 79.2, 65, 0, 0, 3.1, 0.5, 0.1, 0, 3.7, 11]],
  [['banana', 'banana prata', 'bananas'], [98, 26, 15, 0, 0, 1.3, 0.1, 0, 0, 2, 0]],
  [['banana nanica'], [92, 23.8, 14, 0, 0, 1.4, 0.1, 0, 0, 1.9, 0]],
  [['goiaba', 'polpa de goiaba'], [54, 13, 6.8, 0, 0, 1.1, 0.4, 0.1, 0, 6.2, 0]],
  [['goiabada', 'goiabada cremosa'], [269, 74.1, 65, 60, 0, 0.6, 0, 0, 0, 3.7, 4]],
  [['acerola', 'polpa de acerola'], [22, 5.5, 4.8, 0, 0, 0.6, 0, 0, 0, 0.7, 1]],
  [['caja', 'polpa de caja'], [26, 6.4, 5, 0, 0, 0.6, 0.2, 0, 0, 1.4, 7]],
  [['caju', 'polpa de caju'], [37, 9.4, 8.6, 0, 0, 0.5, 0.2, 0, 0, 0.8, 4]],
  [['cupuacu', 'polpa de cupuacu'], [49, 11.4, 9.8, 0, 0, 0.8, 0.6, 0.3, 0, 1.6, 1]],
  [['graviola', 'polpa de graviola'], [38, 9.8, 8.6, 0, 0, 0.6, 0.1, 0, 0, 1.2, 3]],
  [['acai', 'polpa de acai'], [58, 6.2, 3.6, 0, 0, 0.8, 3.9, 0.7, 0, 2.6, 5]],
  [['abacate'], [96, 6, 0.7, 0, 0, 1.2, 8.4, 2.3, 0, 6.3, 0]],
  [['kiwi'], [51, 11.5, 8.8, 0, 0, 1.3, 0.6, 0.1, 0, 2.7, 0]],
  [['mamao', 'polpa de mamao'], [40, 10.4, 9.4, 0, 0, 0.5, 0.1, 0, 0, 1, 2]],
  [['melancia'], [33, 8.1, 8, 0, 0, 0.9, 0, 0, 0, 0.1, 0]],
  [['pitanga', 'polpa de pitanga'], [19, 4.8, 4.1, 0, 0, 0.3, 0.1, 0, 0, 0.7, 5]],
  [['tamarindo'], [276, 72.5, 57, 0, 0, 3.2, 0.5, 0.1, 0, 6.4, 0]],
  [['umbu', 'polpa de umbu'], [34, 8.8, 7.5, 0, 0, 0.5, 0.1, 0, 0, 1.3, 6]],
  [['framboesa', 'framboesas'], [52, 11.9, 4.4, 0, 0, 1.2, 0.7, 0, 0, 6.5, 1]],
  [['laranja', 'suco de laranja'], [37, 8.7, 8.4, 0, 0, 0.7, 0, 0, 0, 0, 0]],
  [['batata doce'], [118, 28.2, 4.2, 0, 0, 1.3, 0.1, 0, 0, 2.6, 9]],
  // Outros
  [['ovo', 'ovos', 'ovo de galinha'], [143, 1.6, 0.4, 0, 0, 13, 8.9, 2.6, 0, 0, 168], { unidade: 50 }],
  [['gema', 'gemas', 'gema de ovo'], [353, 1.6, 0.6, 0, 0, 15.9, 30.8, 9.2, 0, 0, 45], { unidade: 18 }],
  [['clara', 'claras', 'clara de ovo'], [59, 0, 0, 0, 0, 13.4, 0.1, 0, 0, 0, 181], { unidade: 32 }],
  [['oleo', 'oleo de soja', 'oleo de milho', 'oleo vegetal'], [884, 0, 0, 0, 0, 0, 100, 15.2, 0.5, 0, 0], { densidade: 0.92 }],
  [['margarina', 'margarina sem sal', 'margarina com sal'], [594, 0, 0, 0, null, 0, 67.2, 21.9, 0.3, 0, 561]],
  [['gelatina em po', 'gelatina'], [380, 89.2, 80, 80, 0, 8.9, 0, 0, 0, 0, 235]],
  [['gelatina sem sabor', 'gelatina incolor', 'gelatina incolor sem sabor'], [335, 0, 0, 0, 0, 85.6, 0.1, 0.1, 0, 0, 196]],
  [['marshmallow'], [318, 81.3, 57.6, 57.6, 0, 1.8, 0.2, 0.1, 0, 0.1, 80]],
  [['cafe soluvel'], [353, 75.4, 0, 0, 0, 12.2, 0.5, 0.2, 0, 0, 37]],
  [['sal', 'sal refinado'], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 38758], { marca: true }],
  [['agua', 'agua filtrada', 'agua mineral', 'gelo'], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
];

/** Usados em quantidade mínima: contam como zero SE forem até 2% do peso da receita (ver calculo.js). */
const DESPREZIVEIS = /^(super liga neutra|super liga|emustab|corante|aroma|aromatizante|essencia|extrato de baunilha|baunilha|liga neutra|emulsificante|estabilizante|espessante|goma|cmc|acido citrico|conservante|sorbato|canela|cravo|noz moscada)\b/;

/** Mudam a composição: com elas o nome não basta, a loja precisa informar o rótulo. */
const MUDA_COMPOSICAO = /\b(diet|light|zero|sem acucar|sem adicao|reduzido|vegetal|vegano|vegana|fit|proteico|whey|sabor|sabores|saborizante|recheio|cobertura|calda|mistura|composto|soja|aveia|amendoas|arroz|bebida)\b/;
const ZERO_LACTOSE = /\b((zero|0|0%|sem|s|livre de|isento de|isenta de) (de )?lactose|lactose (zero|free|0)|deslactosad[oa]|lac ?free|zero ?lac|0 lac)\b/;
/** Baixo teor ainda pode ter até 1 g por 100 g: não é zero. */
const BAIXA_LACTOSE = /\b(baix[oa]|reduzid[oa]) (teor de |em )?lactose\b/;
/** Palavras que podem sobrar no nome sem mudar o alimento. */
const NEUTRAS = new Set(('de da do em com e a o para fresco fresca frescos congelado congelada natural maduro madura inteiro inteira '
  + 'polpa fruta picado picada ralado descascado pacote caixa lata caixinha saco tradicional original puro pura barra gotas nobre '
  + 'liquido longa vida uht nestle italac piracanjuba parmalat elege itambe tirol danone betania batavo camponesa vigor '
  + 'sococo ducoco copra premium granel kg g ml l litro un unidade tipo 1').split(' '));

const normalizar = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/%/g, '% ').replace(/[^a-z0-9% ]+/g, ' ').replace(/\s+/g, ' ').trim();

const INDICE = ITENS.flatMap(([nomes, valores, extra = {}]) => nomes.map((nome) => ({ nome, rotulo: nomes[0], valores, extra })))
  .sort((a, b) => b.nome.length - a.nome.length);

/** O nome (de ingrediente, sabor, receita ou categoria) diz que é zero lactose. */
const ehZeroLactose = (nome) => ZERO_LACTOSE.test(normalizar(nome));

/**
 * Referência para o nome, ou null. Ganha o termo mais longo. Termo de uma palavra só vale se o resto do
 * nome for neutro ("Morango congelado" sim; "Geleia de morango" não). Termo composto aceita marca.
 */
function buscarReferencia(nome) {
  let texto = normalizar(nome);
  if (!texto) return null;
  if (DESPREZIVEIS.test(texto)) return { rotulo: 'uso em pequena quantidade', desprezivel: true, por_100: null };
  const semLactose = ZERO_LACTOSE.test(texto);
  const baixaLactose = !semLactose && BAIXA_LACTOSE.test(texto);
  texto = normalizar(texto.replace(semLactose ? ZERO_LACTOSE : BAIXA_LACTOSE, ' '));
  for (const item of INDICE) {
    if (!` ${texto} `.includes(` ${item.nome} `)) continue;
    const resto = ` ${texto} `.replace(` ${item.nome} `, ' ').trim();
    if (MUDA_COMPOSICAO.test(resto)) return null;
    const composto = item.nome.includes(' ') || item.extra.marca;
    if (!composto && resto.split(' ').some((p) => p && !NEUTRAS.has(p) && !/^\d+(g|kg|ml|l|un)?$/.test(p))) return null;
    const por100 = Object.fromEntries(COLUNAS.map((c, i) => [c, item.valores[i]]));
    if (semLactose) por100.lactose_g = 0;
    if (baixaLactose) por100.lactose_g = null;
    return {
      rotulo: semLactose ? `${item.rotulo} zero lactose` : item.rotulo,
      desprezivel: false,
      por_100: por100,
      densidade: item.extra.densidade ?? 1,
      peso_unidade_g: item.extra.unidade ?? null,
    };
  }
  return null;
}

module.exports = { COLUNAS, buscarReferencia, ehZeroLactose };
