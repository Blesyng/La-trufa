import {
  ALERGENOS,
  LIMITE_BASE_MILESIMOS,
  TAMANHO_MAX_NOME,
  unidadeBaseDe,
  type UnidadeEmbalagem,
} from './dominio';
import { tamanhoBaseMilesimos } from './formatacao';
import {
  decimalParaMilesimos,
  milesimosParaTexto,
  MSG_MILHAR_AMBIGUO,
  pareceMilharAmbiguo,
  precoParaEnvio,
} from '../../utils/entradaNumerica';

// Validação do formulário, igual às regras do servidor (servico.js: validarCorpo).
// O servidor continua sendo a fonte da verdade: esta checagem só evita ida e volta inútil.

export interface CamposInsumo {
  nome: string;
  quantidadeEmbalagem: string;
  unidadeEmbalagem: UnidadeEmbalagem;
  /** Dígitos do preço (centavos), sem máscara. */
  precoDigitos: string;
  alergenos: string[];
  quantidadeEstoque: string;
  unidadeEstoque: UnidadeEmbalagem;
}

export type CampoErro = 'nome' | 'quantidade' | 'preco' | 'estoque';
export type ErrosInsumo = Partial<Record<CampoErro, string>>;

/** Corpo enviado à API. Preço e quantidades vão como TEXTO, nunca como número. */
export interface CorpoInsumo {
  nome: string;
  embalagem: { quantidade: string; unidade: UnidadeEmbalagem };
  preco: string;
  alergenos: string[];
  estoque_minimo?: { quantidade: string; unidade: UnidadeEmbalagem };
}

export interface ResultadoValidacao {
  erros: ErrosInsumo;
  corpo: CorpoInsumo | null;
}

export const MSG_NOME_INVALIDO = `Digite o nome do insumo (de 1 a ${TAMANHO_MAX_NOME} letras).`;
export const MSG_QUANTIDADE_INVALIDA = 'Use um número com até 3 casas decimais, como 1 ou 1,5. Não use separador de milhar.';
export const MSG_QUANTIDADE_ZERO = 'A quantidade precisa ser maior que zero.';
export const MSG_QUANTIDADE_GRANDE = 'Quantidade grande demais para esta unidade.';
export const MSG_PRECO_VAZIO = 'Informe o preço da embalagem, em reais.';
export const MSG_ESTOQUE_INVALIDO = 'Use um número com até 3 casas decimais, como 500 ou 0,5. Não use separador de milhar.';
export const MSG_ESTOQUE_OUTRA_FAMILIA = 'Escolha uma unidade da mesma família da embalagem (massa, volume ou unidades).';

/**
 * Valida o formulário. Na edição, estoque vazio vira 0 (é assim que se limpa o estoque
 * mínimo); na criação, estoque vazio não é enviado (o servidor usa 0).
 */
export function validarInsumo(campos: CamposInsumo, { edicao }: { edicao: boolean }): ResultadoValidacao {
  const erros: ErrosInsumo = {};

  const nome = campos.nome.trim();
  if (nome.length === 0 || nome.length > TAMANHO_MAX_NOME) erros.nome = MSG_NOME_INVALIDO;

  const quantidadeEmbalagem = decimalParaMilesimos(campos.quantidadeEmbalagem);
  if (pareceMilharAmbiguo(campos.quantidadeEmbalagem)) {
    erros.quantidade = MSG_MILHAR_AMBIGUO;
  } else if (quantidadeEmbalagem === null) {
    erros.quantidade = MSG_QUANTIDADE_INVALIDA;
  } else if (quantidadeEmbalagem === 0n) {
    erros.quantidade = MSG_QUANTIDADE_ZERO;
  } else if (tamanhoBaseMilesimos(quantidadeEmbalagem, campos.unidadeEmbalagem) > LIMITE_BASE_MILESIMOS) {
    erros.quantidade = MSG_QUANTIDADE_GRANDE;
  }

  if (campos.precoDigitos === '') erros.preco = MSG_PRECO_VAZIO;

  const estoqueTexto = campos.quantidadeEstoque.trim();
  const estoque = estoqueTexto === '' ? 0n : decimalParaMilesimos(estoqueTexto);
  if (pareceMilharAmbiguo(estoqueTexto)) {
    erros.estoque = MSG_MILHAR_AMBIGUO;
  } else if (estoque === null) {
    erros.estoque = MSG_ESTOQUE_INVALIDO;
  } else if (unidadeBaseDe(campos.unidadeEstoque) !== unidadeBaseDe(campos.unidadeEmbalagem)) {
    erros.estoque = MSG_ESTOQUE_OUTRA_FAMILIA;
  } else if (tamanhoBaseMilesimos(estoque, campos.unidadeEstoque) > LIMITE_BASE_MILESIMOS) {
    erros.estoque = MSG_QUANTIDADE_GRANDE;
  }

  if (Object.keys(erros).length > 0 || quantidadeEmbalagem === null) {
    return { erros, corpo: null };
  }

  const corpo: CorpoInsumo = {
    nome,
    embalagem: { quantidade: milesimosParaTexto(quantidadeEmbalagem, '.'), unidade: campos.unidadeEmbalagem },
    preco: precoParaEnvio(campos.precoDigitos),
    alergenos: ALERGENOS.map((alergeno) => alergeno.chave).filter((chave) => campos.alergenos.includes(chave)),
  };
  if (edicao || estoqueTexto !== '') {
    corpo.estoque_minimo = { quantidade: milesimosParaTexto(estoque ?? 0n, '.'), unidade: campos.unidadeEstoque };
  }
  return { erros, corpo };
}
