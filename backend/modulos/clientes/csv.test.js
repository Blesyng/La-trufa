'use strict';
/**
 * Testes puros do CSV de clientes (sem banco): separador, aspas, quebra de linha dentro de
 * aspas, BOM, aspas abertas e neutralização de injeção de fórmula.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  ErroCsv,
  detectarSeparador,
  parsearCsv,
  protegerFormula,
  escaparCampo,
  gerarCsv,
} = require('./csv');

describe('csv: separador', () => {
  it('detecta ponto e vírgula quando o cabeçalho usa ;', () => {
    assert.equal(detectarSeparador('nome;telefone;email\nAna;11;a@x.com'), ';');
  });

  it('detecta vírgula quando o cabeçalho usa ,', () => {
    assert.equal(detectarSeparador('nome,telefone,email\nAna,11,a@x.com'), ',');
  });

  it('ignora separador que está dentro de aspas no cabeçalho', () => {
    assert.equal(detectarSeparador('"nome;completo",telefone\nAna,11'), ',');
  });

  it('lê as mesmas linhas com ; e com ,', () => {
    const comPontoVirgula = parsearCsv('nome;telefone\nAna;11999999999\nBia;11888888888');
    const comVirgula = parsearCsv('nome,telefone\nAna,11999999999\nBia,11888888888');
    assert.deepEqual(comPontoVirgula.map((r) => r.campos), comVirgula.map((r) => r.campos));
    assert.deepEqual(comVirgula[2].campos, ['Bia', '11888888888'], 'o índice 0 é o cabeçalho');
  });
});

describe('csv: aspas e quebras de linha', () => {
  it('campo entre aspas aceita separador e aspas escapadas ("")', () => {
    const [, linha] = parsearCsv('nome;observacoes\nAna;"gosta de ""bolo""; sem nozes"');
    assert.deepEqual(linha.campos, ['Ana', 'gosta de "bolo"; sem nozes']);
  });

  it('quebra de linha dentro de aspas faz parte do campo e não quebra o registro', () => {
    const registros = parsearCsv('nome;observacoes\n"Ana";"linha um\nlinha dois"\nBia;x');
    assert.equal(registros.length, 3);
    assert.equal(registros[1].campos[1], 'linha um\nlinha dois');
    assert.equal(registros[2].linha, 4, 'a linha física da Bia é a 4, depois da quebra interna');
    assert.deepEqual(registros[2].campos, ['Bia', 'x']);
  });

  it('aceita CRLF e ignora BOM do Excel no começo', () => {
    const registros = parsearCsv('﻿nome;telefone\r\nAna;11999999999\r\n');
    assert.deepEqual(registros.map((r) => r.campos), [['nome', 'telefone'], ['Ana', '11999999999']]);
  });

  it('aspas que nunca fecham são erro do arquivo inteiro (ErroCsv)', () => {
    assert.throws(() => parsearCsv('nome;observacoes\nAna;"sem fechar\nBia;x'), ErroCsv);
  });

  it('numera a linha de cada registro a partir do cabeçalho (linha 1)', () => {
    const registros = parsearCsv('nome\nAna\n\nBia');
    assert.deepEqual(registros.map((r) => r.linha), [1, 2, 3, 4]);
  });
});

describe('csv: injeção de fórmula e escrita', () => {
  it('protegerFormula põe apóstrofo antes de =, +, -, @, tab e CR', () => {
    for (const inicio of ['=', '+', '-', '@', '\t', '\r']) {
      assert.equal(protegerFormula(`${inicio}SOMA(A1)`), `'${inicio}SOMA(A1)`);
    }
  });

  it('protegerFormula não mexe em valor comum e trata null como vazio', () => {
    assert.equal(protegerFormula('Ana Maria'), 'Ana Maria');
    assert.equal(protegerFormula(null), '');
    assert.equal(protegerFormula(undefined), '');
  });

  it('escaparCampo põe entre aspas quando há separador, aspas ou quebra, dobrando as aspas', () => {
    assert.equal(escaparCampo('a;b', ';'), '"a;b"');
    assert.equal(escaparCampo('diz "oi"', ';'), '"diz ""oi"""');
    assert.equal(escaparCampo('x\ny', ';'), '"x\ny"');
  });

  it('gerarCsv neutraliza fórmula e mantém o escape (=HYPERLINK com aspas)', () => {
    const csv = gerarCsv(['nome'], [['=HYPERLINK("http://x")']], ';');
    const celula = csv.split('\r\n')[1];
    assert.equal(celula, '"\'=HYPERLINK(""http://x"")"');
    assert.ok(!celula.startsWith('=') && !celula.startsWith('"='));
  });

  it('gerarCsv começa com BOM, usa CRLF e volta a ler igual com parsearCsv', () => {
    const cabecalho = ['nome', 'observacoes'];
    const linhas = [['Ana; Maria', 'diz "oi"\nvolta'], ['Bia', '']];
    const csv = gerarCsv(cabecalho, linhas, ';');
    assert.equal(csv.charCodeAt(0), 0xfeff);
    assert.ok(csv.includes('\r\n'));
    const lidos = parsearCsv(csv).map((r) => r.campos);
    assert.deepEqual(lidos, [cabecalho, ...linhas]);
  });
});
