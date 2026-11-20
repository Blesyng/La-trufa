'use strict';
/**
 * Números exatos do motor de custo e preço.
 *
 * Racional = { n, d } em BigInt, com d > 0 e forma reduzida.
 * Motivo: o custo unitário pode cair em fração de centavo (ex.: 206,8 centavos).
 * A fração fica exata em toda a cadeia de cálculo e o arredondamento acontece
 * UMA vez, no fim, pela regra de utils/money.js (paraCentavos, meio para cima
 * em módulo). Nenhum valor passa por número de ponto flutuante.
 *
 * Este arquivo também concentra a validação de entrada numérica (lança erro
 * claro; nunca devolve zero em silêncio).
 */
const money = require('../../utils/money');

// Texto aceito para quantidade e percentual: sinal opcional, dígitos, e no máximo
// um separador decimal (vírgula ou ponto). Sem separador de milhar.
const TEXTO_DECIMAL = /^[+-]?\d+(?:[.,]\d+)?$/;
// Casas decimais usadas ao transformar uma fração em texto para o arredondamento.
// Ver paraTexto: o corte é seguro porque a fronteira de meio centavo tem poucas casas.
const CASAS_TEXTO = 40;

const abs = (x) => (x < 0n ? -x : x);

function mdc(a, b) {
  let x = abs(a);
  let y = abs(b);
  while (y !== 0n) {
    [x, y] = [y, x % y];
  }
  return x;
}

function ehRacional(x) {
  return x !== null && typeof x === 'object' && typeof x.n === 'bigint' && typeof x.d === 'bigint' && x.d > 0n;
}

// Cria racional reduzido. Denominador zero é erro de programação.
function criar(n, d = 1n) {
  if (typeof n !== 'bigint' || typeof d !== 'bigint') {
    throw new TypeError('Racional precisa de numerador e denominador BigInt.');
  }
  if (d === 0n) throw new RangeError('Denominador zero.');
  let num = n;
  let den = d;
  if (den < 0n) {
    num = -num;
    den = -den;
  }
  const g = mdc(num, den) || 1n;
  return Object.freeze({ n: num / g, d: den / g });
}

// Lê número ou texto decimal como fração exata. Número com notação científica é recusado.
function decimal(valor, nome = 'Valor') {
  let texto;
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor)) {
      throw new TypeError(`${nome} precisa ser um número finito (recebido: ${String(valor)}).`);
    }
    texto = String(valor);
    if (/e/i.test(texto)) {
      throw new TypeError(`${nome} em notação científica não é aceito (${texto}). Informe o valor por extenso.`);
    }
  } else if (typeof valor === 'string') {
    texto = valor.trim();
  } else {
    throw new TypeError(`${nome} precisa ser número ou texto numérico.`);
  }
  if (!TEXTO_DECIMAL.test(texto)) {
    throw new TypeError(`${nome} não é um número válido: "${texto}".`);
  }
  const negativo = texto.startsWith('-');
  const limpo = texto.replace(/^[+-]/, '');
  const sep = limpo.search(/[.,]/);
  const inteiro = sep < 0 ? limpo : limpo.slice(0, sep);
  const frac = sep < 0 ? '' : limpo.slice(sep + 1);
  const n = BigInt(inteiro + frac) * (negativo ? -1n : 1n);
  return criar(n, 10n ** BigInt(frac.length));
}

function negativo(a) {
  return a.n < 0n;
}

function positivo(valor, nome) {
  const r = decimal(valor, nome);
  if (r.n <= 0n) throw new RangeError(`${nome} precisa ser maior que zero.`);
  return r;
}

function naoNegativo(valor, nome) {
  const r = decimal(valor, nome);
  if (negativo(r)) throw new RangeError(`${nome} não pode ser negativo.`);
  return r;
}

// Percentual não negativo (ex.: 10 = 10%). O limite superior fica com quem chama.
function percentual(valor, nome) {
  return naoNegativo(valor, nome);
}

// Centavos inteiros de entrada: inteiro seguro e não negativo.
function inteiroCentavos(valor, nome) {
  if (!Number.isSafeInteger(valor)) {
    throw new TypeError(`${nome} precisa ser um número inteiro de centavos (recebido: ${String(valor)}).`);
  }
  if (valor < 0) throw new RangeError(`${nome} não pode ser negativo.`);
  return criar(BigInt(valor));
}

// Inteiro seguro e não negativo (horas, minutos, etc.). Devolve BigInt.
function inteiroNaoNegativo(valor, nome) {
  if (!Number.isSafeInteger(valor)) {
    throw new TypeError(`${nome} precisa ser um número inteiro (recebido: ${String(valor)}).`);
  }
  if (valor < 0) throw new RangeError(`${nome} não pode ser negativo.`);
  return BigInt(valor);
}

function soma(a, b) {
  return criar(a.n * b.d + b.n * a.d, a.d * b.d);
}

function subtrai(a, b) {
  return criar(a.n * b.d - b.n * a.d, a.d * b.d);
}

function multiplica(a, b) {
  return criar(a.n * b.n, a.d * b.d);
}

function divide(a, b) {
  if (b.n === 0n) throw new RangeError('Divisão por zero no cálculo de custo ou preço.');
  return criar(a.n * b.d, a.d * b.n);
}

function produto(...fatores) {
  return fatores.reduce((acc, f) => multiplica(acc, f), criar(1n));
}

function somaLista(valores) {
  return valores.reduce((acc, v) => soma(acc, v), criar(0n));
}

function compara(a, b) {
  const x = a.n * b.d;
  const y = b.n * a.d;
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

// Piso e teto exatos (menor/maior inteiro): usados em limites de preço, não em arredondamento de dinheiro.
function piso(a) {
  let q = a.n / a.d;
  if (a.n < 0n && a.n % a.d !== 0n) q -= 1n;
  return q;
}

function teto(a) {
  let q = a.n / a.d;
  if (a.n > 0n && a.n % a.d !== 0n) q += 1n;
  return q;
}

// Converte BigInt para Number só se for inteiro seguro.
function paraSeguro(big) {
  const numero = Number(big);
  if (!Number.isSafeInteger(numero)) {
    throw new RangeError('Valor monetário fora do intervalo seguro.');
  }
  return numero;
}

// Texto decimal, truncado após CASAS_TEXTO casas. Usado só para entregar a fração
// ao money.paraCentavos. Corte e arredondamento não se confundem aqui: uma fronteira de
// meio centavo tem poucas casas, então o corte nunca a atravessa.
function paraTexto(a, casas = CASAS_TEXTO) {
  const sinal = a.n < 0n ? '-' : '';
  const magnitude = abs(a.n);
  const inteiro = magnitude / a.d;
  let resto = magnitude % a.d;
  let frac = '';
  for (let i = 0; i < casas && resto !== 0n; i += 1) {
    resto *= 10n;
    frac += (resto / a.d).toString();
    resto %= a.d;
  }
  return `${sinal}${inteiro}${frac ? `.${frac}` : ''}`;
}

// Texto exato para exibição e auditoria: "n/d" (ex.: "1034/5" = 206,8 centavos).
function fracao(a) {
  return `${a.n}/${a.d}`;
}

// Arredonda a fração para múltiplo de `passo` centavos (1, 50 ou 100).
// Uma única chamada à regra de utils/money.js: o valor é dividido pelo passo
// e fechado em centavos, meio para cima em módulo.
function arredondarParaPasso(a, passo) {
  const p = BigInt(passo);
  const k = money.paraCentavos(paraTexto(criar(a.n, a.d * p * 100n)));
  return paraSeguro(BigInt(k) * p);
}

// Percentual com 2 casas (ex.: 50,048 -> 50.05), pela mesma regra de centavos.
function duasCasas(a) {
  return money.paraCentavos(paraTexto(a)) / 100;
}

module.exports = {
  ehRacional,
  criar,
  decimal,
  negativo,
  positivo,
  naoNegativo,
  percentual,
  inteiroCentavos,
  inteiroNaoNegativo,
  soma,
  subtrai,
  multiplica,
  divide,
  produto,
  somaLista,
  compara,
  piso,
  teto,
  paraSeguro,
  paraTexto,
  fracao,
  arredondarParaPasso,
  duasCasas,
};
