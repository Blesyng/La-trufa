import {
  LIMITE_QUANTIDADE_MILESIMOS,
  LIMITE_RENDIMENTO_MILESIMOS,
  MAX_HORAS,
  MAX_ITENS,
  MAX_NOME,
  MAX_NOME_OPCAO,
  MAX_OPCOES,
  PERCENTUAL_INDIRETOS,
  PERCENTUAL_MARKUP,
  PERCENTUAL_PERDA,
  unidadeBaseDe,
  type GrupoOpcao,
  type UnidadeBase,
  type UnidadeEmbalagem,
} from './dominio';
import {
  decimalParaMilesimos,
  milesimosParaTexto,
  MSG_MILHAR_AMBIGUO,
  pareceMilharAmbiguo,
  precoParaEnvio,
} from '../../utils/entradaNumerica';
import {
  MSG_GRANDE_DEMAIS,
  MSG_HORAS,
  MSG_INSUMO_VAZIO,
  MSG_MAIOR_QUE_ZERO,
  MSG_MARKUP_VAZIO,
  MSG_MAX_INGREDIENTES,
  MSG_MAX_OPCOES,
  MSG_MINUTOS,
  MSG_NOME_INVALIDO,
  MSG_OPCAO_GRUPO,
  MSG_OPCAO_NOME,
  MSG_OPCAO_REPETIDA,
  MSG_QUANTIDADE_INVALIDA,
  MSG_RENDIMENTO_VAZIO,
  MSG_UNIDADE_INCOMPATIVEL,
  MSG_UNIDADE_VAZIA,
} from './mensagens';

// Validação do formulário de receita, espelhando as regras do servidor
// (backend/modulos/receitas/servico.js: validarReceitaEntrada). O servidor continua sendo a
// fonte da verdade: esta checagem só evita ida e volta inútil e mostra o erro junto do campo.
// Dinheiro sai como TEXTO em reais ('12,50'); quantidades e percentuais saem com ponto decimal
// e sem separador de milhar. Nada aqui usa ponto flutuante para somar ou comparar valores.

/** Linha de ingrediente do formulário. `base` é a família do insumo escolhido (null = ainda não escolheu). */
export interface LinhaIngrediente {
  chave: string;
  ingredienteId: number | null;
  nome: string;
  base: UnidadeBase | null;
  ativo: boolean;
  quantidade: string;
  unidade: UnidadeEmbalagem | '';
  perda: string;
}

/** Linha de opção de bolo. Dinheiro como dígitos digitados (máscara de centavos). */
export interface LinhaOpcao {
  chave: string;
  grupo: GrupoOpcao | '';
  nome: string;
  custoDigitos: string;
  precoDigitos: string;
}

export interface CamposReceita {
  nome: string;
  rendimento: string;
  peso: string;
  horas: string;
  minutos: string;
  valorHoraDigitos: string;
  indiretos: string;
  markup: string;
  embalagemDigitos: string;
  ingredientes: LinhaIngrediente[];
  opcoes: LinhaOpcao[];
}

/** Erros por id do campo no DOM (ex.: 'receita-nome', 'ingrediente-l1-quantidade'), na ordem da tela. */
export type ErrosReceita = Record<string, string>;

export interface ItemCorpo {
  ingrediente_id: number;
  quantidade: string;
  unidade: UnidadeEmbalagem;
  perda_percentual?: string;
}

export interface OpcaoCorpo {
  grupo: GrupoOpcao;
  nome: string;
  custo_adicional: string;
  preco_adicional: string;
}

/** Corpo exato de POST /api/receitas, PUT /api/receitas/:id e POST /api/receitas/calcular. */
export interface CorpoReceita {
  nome: string;
  rendimento_unidades: string;
  peso_por_unidade_g: string | null;
  horas: number;
  minutos: number;
  valor_hora: string;
  indiretos_percentual: string;
  markup_percentual: string;
  embalagem_por_unidade: string;
  itens: ItemCorpo[];
  opcoes: OpcaoCorpo[];
}

export interface ResultadoReceita {
  erros: ErrosReceita;
  corpo: CorpoReceita | null;
}

type Analise = { ok: true; texto: string } | { ok: false; erro: string };

const PERCENTUAL_RE = /^\d{1,6}(?:[.,]\d{1,2})?$/;

/** Texto decimal normalizado (ponto) em centésimos, em BigInt. Só para comparar limites. */
function centesimos(textoPonto: string): bigint {
  const [inteiro, fracao = ''] = textoPonto.split('.');
  return BigInt(inteiro) * 100n + BigInt((fracao + '00').slice(0, 2));
}

/** Quantidade com até 3 casas, em milésimos dentro do limite. Vazio usa a mensagem indicada. */
export function analisarQuantidade(digitado: string, maximoMilesimos: bigint, mensagemVazio: string): Analise {
  const texto = digitado.trim();
  if (texto === '') return { ok: false, erro: mensagemVazio };
  if (pareceMilharAmbiguo(texto)) return { ok: false, erro: MSG_MILHAR_AMBIGUO };
  const milesimos = decimalParaMilesimos(texto);
  if (milesimos === null) return { ok: false, erro: MSG_QUANTIDADE_INVALIDA };
  if (milesimos === 0n) return { ok: false, erro: MSG_MAIOR_QUE_ZERO };
  if (milesimos > maximoMilesimos) return { ok: false, erro: MSG_GRANDE_DEMAIS };
  return { ok: true, texto: milesimosParaTexto(milesimos, '.') };
}

/** Percentual com até as casas do servidor (vírgula ou ponto), de 0 até o máximo. */
export function analisarPercentual(
  digitado: string,
  limite: { maximo: string; casas: number }
): Analise {
  const texto = digitado.trim();
  const mensagem = `Use um percentual com até ${limite.casas} casas decimais, como 10 ou 10,5. De 0 a ${limite.maximo.replace('.', ',')}.`;
  if (pareceMilharAmbiguo(texto)) return { ok: false, erro: MSG_MILHAR_AMBIGUO };
  if (!PERCENTUAL_RE.test(texto)) return { ok: false, erro: mensagem };
  const normal = texto.replace(',', '.');
  if (centesimos(normal) > centesimos(limite.maximo)) return { ok: false, erro: mensagem };
  return { ok: true, texto: normal };
}

/** Inteiro de 0 até `maximo`. Campo vazio vale 0 (horas e minutos não são obrigatórios). */
function analisarInteiro(digitado: string, maximo: number, mensagem: string): { ok: true; valor: number } | { ok: false; erro: string } {
  const texto = digitado.trim();
  if (texto === '') return { ok: true, valor: 0 };
  if (!/^\d{1,4}$/.test(texto)) return { ok: false, erro: mensagem };
  const valor = Number(texto);
  if (valor > maximo) return { ok: false, erro: mensagem };
  return { ok: true, valor };
}

/** Id do campo de cada linha, no mesmo padrão usado pelo DOM. */
export const idCampoIngrediente = (chave: string, parte: 'insumo' | 'quantidade' | 'unidade' | 'perda' | 'remover') =>
  `ingrediente-${chave}-${parte}`;
export const idCampoOpcao = (chave: string, parte: 'grupo' | 'nome' | 'custo' | 'preco' | 'remover') =>
  `opcao-${chave}-${parte}`;

/**
 * Valida o formulário inteiro. Os erros entram na ordem em que os campos aparecem na tela, para
 * o foco ir ao primeiro erro. O corpo só existe se não houver erro nenhum.
 */
export function validarReceita(campos: CamposReceita): ResultadoReceita {
  const erros: ErrosReceita = {};

  const nome = campos.nome.trim();
  if (nome.length < 1 || nome.length > MAX_NOME) erros['receita-nome'] = MSG_NOME_INVALIDO;

  const rendimento = analisarQuantidade(campos.rendimento, LIMITE_RENDIMENTO_MILESIMOS, MSG_RENDIMENTO_VAZIO);
  if (!rendimento.ok) erros['receita-rendimento'] = rendimento.erro;

  let peso: string | null = null;
  if (campos.peso.trim() !== '') {
    const analise = analisarQuantidade(campos.peso, LIMITE_RENDIMENTO_MILESIMOS, MSG_QUANTIDADE_INVALIDA);
    if (analise.ok) peso = analise.texto;
    else erros['receita-peso'] = analise.erro;
  }

  if (campos.ingredientes.length > MAX_ITENS) erros['receita-ingredientes'] = MSG_MAX_INGREDIENTES;
  const itens: ItemCorpo[] = [];
  for (const linha of campos.ingredientes) {
    if (linha.ingredienteId === null) erros[idCampoIngrediente(linha.chave, 'insumo')] = MSG_INSUMO_VAZIO;

    const quantidade = analisarQuantidade(linha.quantidade, LIMITE_QUANTIDADE_MILESIMOS, 'Informe a quantidade deste ingrediente.');
    if (!quantidade.ok) erros[idCampoIngrediente(linha.chave, 'quantidade')] = quantidade.erro;

    let unidadeOk = false;
    if (linha.unidade === '') {
      erros[idCampoIngrediente(linha.chave, 'unidade')] = MSG_UNIDADE_VAZIA;
    } else if (linha.base !== null && unidadeBaseDe(linha.unidade) !== linha.base) {
      erros[idCampoIngrediente(linha.chave, 'unidade')] = MSG_UNIDADE_INCOMPATIVEL;
    } else {
      unidadeOk = true;
    }

    let perda: string | undefined;
    let perdaOk = true;
    if (linha.perda.trim() !== '') {
      const analise = analisarPercentual(linha.perda, PERCENTUAL_PERDA);
      if (analise.ok) perda = analise.texto;
      else {
        perdaOk = false;
        erros[idCampoIngrediente(linha.chave, 'perda')] = analise.erro;
      }
    }

    if (linha.ingredienteId !== null && quantidade.ok && unidadeOk && perdaOk && linha.unidade !== '') {
      itens.push({
        ingrediente_id: linha.ingredienteId,
        quantidade: quantidade.texto,
        unidade: linha.unidade,
        ...(perda !== undefined ? { perda_percentual: perda } : {}),
      });
    }
  }

  const horas = analisarInteiro(campos.horas, MAX_HORAS, MSG_HORAS);
  if (!horas.ok) erros['receita-horas'] = horas.erro;
  const minutos = analisarInteiro(campos.minutos, 59, MSG_MINUTOS);
  if (!minutos.ok) erros['receita-minutos'] = minutos.erro;

  let indiretos = '0';
  if (campos.indiretos.trim() !== '') {
    const analise = analisarPercentual(campos.indiretos, PERCENTUAL_INDIRETOS);
    if (analise.ok) indiretos = analise.texto;
    else erros['receita-indiretos'] = analise.erro;
  }

  let markup = '';
  if (campos.markup.trim() === '') {
    erros['receita-markup'] = MSG_MARKUP_VAZIO;
  } else {
    const analise = analisarPercentual(campos.markup, PERCENTUAL_MARKUP);
    if (analise.ok) markup = analise.texto;
    else erros['receita-markup'] = analise.erro;
  }

  if (campos.opcoes.length > MAX_OPCOES) erros['receita-opcoes'] = MSG_MAX_OPCOES;
  const opcoes: OpcaoCorpo[] = [];
  const vistas = new Set<string>();
  for (const linha of campos.opcoes) {
    const nomeOpcao = linha.nome.trim();
    if (linha.grupo === '') erros[idCampoOpcao(linha.chave, 'grupo')] = MSG_OPCAO_GRUPO;
    if (nomeOpcao.length < 1 || nomeOpcao.length > MAX_NOME_OPCAO) {
      erros[idCampoOpcao(linha.chave, 'nome')] = MSG_OPCAO_NOME;
    } else if (linha.grupo !== '') {
      const chave = `${linha.grupo}|${nomeOpcao.toLowerCase()}`;
      if (vistas.has(chave)) erros[idCampoOpcao(linha.chave, 'nome')] = MSG_OPCAO_REPETIDA;
      vistas.add(chave);
    }
    if (linha.grupo !== '' && nomeOpcao.length >= 1 && nomeOpcao.length <= MAX_NOME_OPCAO) {
      opcoes.push({
        grupo: linha.grupo,
        nome: nomeOpcao,
        custo_adicional: precoParaEnvio(linha.custoDigitos),
        preco_adicional: precoParaEnvio(linha.precoDigitos),
      });
    }
  }

  if (Object.keys(erros).length > 0 || !horas.ok || !minutos.ok || !rendimento.ok || markup === '') {
    return { erros, corpo: null };
  }

  const corpo: CorpoReceita = {
    nome,
    rendimento_unidades: rendimento.ok ? rendimento.texto : '',
    peso_por_unidade_g: peso,
    horas: horas.valor,
    minutos: minutos.valor,
    valor_hora: precoParaEnvio(campos.valorHoraDigitos),
    indiretos_percentual: indiretos,
    markup_percentual: markup,
    embalagem_por_unidade: precoParaEnvio(campos.embalagemDigitos),
    itens,
    opcoes,
  };
  return { erros, corpo };
}

/** Primeiro campo com erro na ordem da tela (ou null). */
export function primeiroErro(erros: ErrosReceita): string | null {
  const chaves = Object.keys(erros);
  return chaves.length > 0 ? chaves[0] : null;
}
