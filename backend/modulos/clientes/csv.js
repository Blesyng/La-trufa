'use strict';
/**
 * CSV de clientes, sem biblioteca externa.
 *
 * Leitura (importação): aceita ';' ou ',' como separador (detectado pelo cabeçalho), campos
 * entre aspas, aspas escapadas ("") e quebra de linha dentro de aspas. BOM do Excel é ignorado.
 * Aspas que ficam abertas até o fim do arquivo são erro do arquivo inteiro (ErroCsv).
 *
 * Escrita (exportação): campos com separador, aspas ou quebra de linha vão entre aspas.
 * Injeção de fórmula: valor que começa por = + - @ tab ou CR ganha apóstrofo na frente,
 * para o Excel e o Planilhas não executarem a célula como fórmula.
 */

const BOM = '﻿';
const CARACTERES_FORMULA = ['=', '+', '-', '@', '\t', '\r'];

class ErroCsv extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroCsv';
  }
}

function semBom(texto) {
  return texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto;
}

/** Separador pelo cabeçalho: conta ';' e ',' fora de aspas na primeira linha. Empate = ','. */
function detectarSeparador(texto) {
  const origem = semBom(texto);
  let dentroDeAspas = false;
  let pontoVirgula = 0;
  let virgula = 0;
  for (const c of origem) {
    if (c === '"') dentroDeAspas = !dentroDeAspas;
    else if (!dentroDeAspas && (c === '\n' || c === '\r')) break;
    else if (!dentroDeAspas && c === ';') pontoVirgula += 1;
    else if (!dentroDeAspas && c === ',') virgula += 1;
  }
  return pontoVirgula > virgula ? ';' : ',';
}

/**
 * Lê o texto em registros: [{ linha, campos }]. `linha` é o número da linha física onde o
 * registro começa (1 = cabeçalho). Linhas totalmente vazias voltam como campos [''].
 */
function parsearCsv(texto, separador = detectarSeparador(texto)) {
  const origem = semBom(texto);
  const registros = [];
  let campo = '';
  let campos = [];
  let dentroDeAspas = false;
  let linha = 1;
  let inicioLinha = 1;

  const fecharCampo = () => {
    campos.push(campo);
    campo = '';
  };
  const fecharRegistro = () => {
    fecharCampo();
    registros.push({ linha: inicioLinha, campos });
    campos = [];
  };

  let i = 0;
  while (i < origem.length) {
    const c = origem[i];
    if (dentroDeAspas) {
      if (c === '"') {
        if (origem[i + 1] === '"') {
          campo += '"';
          i += 2;
          continue;
        }
        dentroDeAspas = false;
        i += 1;
        continue;
      }
      if (c === '\n') linha += 1;
      campo += c;
      i += 1;
      continue;
    }
    // Aspas só abrem campo quando são o primeiro caractere dele.
    if (c === '"' && campo === '') {
      dentroDeAspas = true;
      i += 1;
      continue;
    }
    if (c === separador) {
      fecharCampo();
      i += 1;
      continue;
    }
    if (c === '\r' || c === '\n') {
      if (c === '\r' && origem[i + 1] === '\n') i += 1;
      fecharRegistro();
      linha += 1;
      inicioLinha = linha;
      i += 1;
      continue;
    }
    campo += c;
    i += 1;
  }

  if (dentroDeAspas) throw new ErroCsv('Aspas não fechadas no arquivo.');
  if (campo !== '' || campos.length > 0) fecharRegistro();
  return registros;
}

/** Protege contra injeção de fórmula: prefixa apóstrofo se o valor começa como fórmula. */
function protegerFormula(valor) {
  const texto = valor === null || valor === undefined ? '' : String(valor);
  return CARACTERES_FORMULA.includes(texto[0]) ? `'${texto}` : texto;
}

/** Um campo de saída: protege a fórmula e, se preciso, põe entre aspas (aspas dobradas). */
function escaparCampo(valor, separador = ';') {
  const texto = protegerFormula(valor);
  if (/["\r\n]/.test(texto) || texto.includes(separador)) {
    return `"${texto.replace(/"/g, '""')}"`;
  }
  return texto;
}

/** Monta o CSV de saída (com BOM para o Excel reconhecer o UTF-8). */
function gerarCsv(cabecalho, linhas, separador = ';') {
  const todas = [cabecalho, ...linhas];
  const corpo = todas.map((campos) => campos.map((v) => escaparCampo(v, separador)).join(separador));
  return `${BOM}${corpo.join('\r\n')}\r\n`;
}

module.exports = {
  ErroCsv,
  detectarSeparador,
  parsearCsv,
  protegerFormula,
  escaparCampo,
  gerarCsv,
};
