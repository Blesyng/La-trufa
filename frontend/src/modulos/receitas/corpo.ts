import {
  LIMITE_QUANTIDADE_MILESIMOS,
  LIMITE_RENDIMENTO_MILESIMOS,
  MAX_HORAS,
  MAX_ITENS,
  MAX_NOME,
  unidadeBaseDe,
  type UnidadeEmbalagem,
} from './dominio';
import type { ItemDespensa } from './api';
import { decimalParaMilesimos, milesimosParaTexto, MSG_MILHAR_AMBIGUO, pareceMilharAmbiguo } from '../../utils/entradaNumerica';

// Formulário da receita -> corpo da API (POST /api/receitas, PUT /:id e POST /calcular).
// Valida igual ao servidor (servico.js: validarReceitaEntrada) para mostrar o erro junto do campo.
// Quantidades saem como TEXTO com ponto; dinheiro em reais como texto; nada usa ponto flutuante.

/** Linha de ingrediente ou de embalagem. Embalagem: a quantidade vale POR UNIDADE produzida. */
export interface LinhaItem {
  chave: string;
  /** id do item da despensa como texto ('' = ainda não escolheu). */
  itemId: string;
  quantidade: string;
  unidade: UnidadeEmbalagem | '';
  /** Perda em % (texto com ponto); preservada ao editar, não aparece na tela. */
  perda: string;
}

export interface CamposReceita {
  nome: string;
  categoria: string;
  rendimento: string;
  /** Tempo de trabalho em minutos (texto de dígitos). */
  tempoMinutos: string;
  /** Validade em dias (texto de dígitos; vazio = não informar). */
  validadeDias: string;
  ingredientes: LinhaItem[];
  embalagens: LinhaItem[];
}

/** Contexto que NÃO está na tela mas vai no corpo: hora e indiretos (os da configuração) e opções de bolo preservadas. */
export interface ContextoCorpo {
  /** Reais como texto: '20,00'. */
  valorHora: string;
  indiretosPercentual: string;
  opcoes: { grupo: string; nome: string; custo_adicional: string; preco_adicional: string }[];
}

export interface CorpoReceita {
  nome: string;
  categoria: string;
  rendimento_unidades: string;
  tempo_minutos: number;
  validade_dias?: number;
  valor_hora: string;
  indiretos_percentual: string;
  markup_percentual: string;
  itens: { ingrediente_id: number; quantidade: string; unidade: UnidadeEmbalagem; perda_percentual: string }[];
  opcoes: ContextoCorpo['opcoes'];
}

export interface ErrosReceita {
  nome?: string;
  rendimento?: string;
  tempo?: string;
  validade?: string;
  geral?: string;
  /** Erro por linha (chave da linha). */
  linhas: Record<string, string>;
}

export interface Resultado {
  erros: ErrosReceita;
  corpo: CorpoReceita | null;
}

let contador = 0;
export function novaLinha(parcial: Partial<LinhaItem> = {}): LinhaItem {
  contador += 1;
  return { chave: `linha-${contador}`, itemId: '', quantidade: '', unidade: '', perda: '0', ...parcial };
}

export function camposVazios(): CamposReceita {
  return {
    nome: '',
    categoria: 'Dindins — Tradicionais',
    rendimento: '',
    tempoMinutos: '',
    validadeDias: '',
    ingredientes: [novaLinha()],
    embalagens: [],
  };
}

/** Centavos -> '20,00' (texto de reais para a API). */
export function centavosParaReais(centavos: number): string {
  const c = Math.max(0, Math.round(centavos));
  return `${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')}`;
}

function validarLinha(linha: LinhaItem, despensa: ReadonlyMap<number, ItemDespensa>, tipo: 'ingrediente' | 'embalagem') {
  if (linha.itemId === '') return { erro: tipo === 'embalagem' ? 'Escolha a embalagem.' : 'Escolha o ingrediente.' };
  const item = despensa.get(Number(linha.itemId));
  if (!item) return { erro: 'Este item não está mais na despensa.' };
  if (pareceMilharAmbiguo(linha.quantidade)) return { erro: MSG_MILHAR_AMBIGUO };
  const q = decimalParaMilesimos(linha.quantidade);
  if (q === null) return { erro: 'Use um número com até 3 casas, como 395 ou 1,5.' };
  if (q === 0n) return { erro: 'A quantidade precisa ser maior que zero.' };
  if (q > LIMITE_QUANTIDADE_MILESIMOS) return { erro: 'Quantidade grande demais.' };
  if (linha.unidade === '') return { erro: 'Escolha a unidade.' };
  if (unidadeBaseDe(linha.unidade) !== item.unidade_base) {
    return { erro: 'Unidade incompatível: massa, volume e unidades não se misturam.' };
  }
  return {
    item: {
      ingrediente_id: item.id,
      quantidade: milesimosParaTexto(q, '.'),
      unidade: linha.unidade,
      perda_percentual: linha.perda || '0',
    },
  };
}

/** Valida e monta o corpo. `modoPrevia`: linhas incompletas são ignoradas (a ficha ao vivo não grita enquanto se digita). */
export function montarCorpo(
  campos: CamposReceita,
  despensa: ReadonlyMap<number, ItemDespensa>,
  contexto: ContextoCorpo,
  { modoPrevia = false }: { modoPrevia?: boolean } = {}
): Resultado {
  const erros: ErrosReceita = { linhas: {} };

  const nome = campos.nome.trim() || (modoPrevia ? 'Prévia' : '');
  if (nome.length === 0 || nome.length > MAX_NOME) erros.nome = `Digite o nome da receita (de 1 a ${MAX_NOME} letras).`;

  const rend = decimalParaMilesimos(campos.rendimento);
  if (campos.rendimento.trim() === '') erros.rendimento = 'Informe quantas unidades a receita rende.';
  else if (pareceMilharAmbiguo(campos.rendimento)) erros.rendimento = MSG_MILHAR_AMBIGUO;
  else if (rend === null) erros.rendimento = 'Use um número com até 3 casas, como 20 ou 1,5.';
  else if (rend === 0n) erros.rendimento = 'O rendimento precisa ser maior que zero.';
  else if (rend > LIMITE_RENDIMENTO_MILESIMOS) erros.rendimento = 'Número grande demais.';

  let tempo = 0;
  if (campos.tempoMinutos.trim() !== '') {
    if (!/^\d{1,5}$/.test(campos.tempoMinutos.trim()) || Number(campos.tempoMinutos) > MAX_HORAS * 60 + 59) {
      erros.tempo = 'Use os minutos de trabalho, só números. Ex.: 90.';
    } else tempo = Number(campos.tempoMinutos.trim());
  }

  let validade: number | undefined;
  if (campos.validadeDias.trim() !== '') {
    if (!/^\d{1,4}$/.test(campos.validadeDias.trim()) || Number(campos.validadeDias) < 1 || Number(campos.validadeDias) > 3650) {
      erros.validade = 'Use os dias de validade, de 1 a 3650.';
    } else validade = Number(campos.validadeDias.trim());
  }

  const itens: CorpoReceita['itens'] = [];
  const lerLinhas = (linhas: LinhaItem[], tipo: 'ingrediente' | 'embalagem') => {
    for (const linha of linhas) {
      const vazia = linha.itemId === '' && linha.quantidade.trim() === '';
      if (vazia) continue;
      const r = validarLinha(linha, despensa, tipo);
      if ('erro' in r && r.erro !== undefined) {
        // Na prévia a linha incompleta fica de fora e a tela não grita enquanto a pessoa digita.
        if (!modoPrevia) erros.linhas[linha.chave] = r.erro;
      } else if ('item' in r && r.item) itens.push(r.item);
    }
  };
  lerLinhas(campos.ingredientes, 'ingrediente');
  lerLinhas(campos.embalagens, 'embalagem');
  if (itens.length > MAX_ITENS) erros.geral = 'Uma receita aceita no máximo 100 itens.';
  if (!modoPrevia && itens.length === 0 && Object.keys(erros.linhas).length === 0) {
    erros.geral = 'Adicione pelo menos um ingrediente.';
  }

  const invalido = Object.keys(erros.linhas).length > 0 || erros.nome || erros.rendimento || erros.tempo || erros.validade || erros.geral;
  if (invalido || rend === null) return { erros, corpo: null };

  return {
    erros,
    corpo: {
      nome,
      categoria: campos.categoria,
      rendimento_unidades: milesimosParaTexto(rend, '.'),
      tempo_minutos: tempo,
      ...(validade !== undefined ? { validade_dias: validade } : {}),
      valor_hora: contexto.valorHora,
      indiretos_percentual: contexto.indiretosPercentual,
      markup_percentual: '0',
      itens,
      opcoes: contexto.opcoes,
    },
  };
}
