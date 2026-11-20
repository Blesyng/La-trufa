'use strict';
/**
 * Motor de custo e preço do La-Doces (módulo puro: sem banco, sem Express, sem rede).
 * Todo valor de dinheiro é centavo inteiro ou fração exata; ver racional.js.
 */
const unidades = require('./unidades');
const custo = require('./custo');
const preco = require('./preco');

module.exports = {
  ...unidades,
  ...custo,
  ...preco,
};
