import type { ReceitaDetalhe } from './api';
import { milesimosDeNumero, milesimosParaTexto } from '../../utils/entradaNumerica';
import { unidadeBaseDe } from './dominio';
import { validarReceita, type CamposReceita, type LinhaIngrediente, type LinhaOpcao } from './validacao';

// Conversões entre o formulário (texto digitado) e a resposta da API (números em centavos e
// milésimos). Sem ponto flutuante para dinheiro: centavos viram dígitos da máscara.

let contador = 0;

/** Chave local e estável de uma linha nova (o DOM usa para ids e foco). */
export function novaChave(prefixo: 'l' | 'o'): string {
  contador += 1;
  return `${prefixo}${contador}`;
}

export function linhaIngredienteVazia(): LinhaIngrediente {
  return {
    chave: novaChave('l'),
    ingredienteId: null,
    nome: '',
    base: null,
    ativo: true,
    quantidade: '',
    unidade: '',
    perda: '',
  };
}

export function linhaOpcaoVazia(): LinhaOpcao {
  return { chave: novaChave('o'), grupo: '', nome: '', custoDigitos: '', precoDigitos: '' };
}

export function camposVazios(): CamposReceita {
  return {
    nome: '',
    rendimento: '',
    peso: '',
    horas: '',
    minutos: '',
    valorHoraDigitos: '',
    indiretos: '',
    markup: '',
    embalagemDigitos: '',
    ingredientes: [],
    opcoes: [],
  };
}

/** Centavos da API para dígitos da máscara ('' quando zero, para o campo mostrar a dica vazia). */
function centavosParaDigitos(centavos: number): string {
  return centavos > 0 ? String(Math.round(centavos)) : '';
}

/** Percentual da API para texto com vírgula (padrão de exibição em português). */
function percentualParaCampo(valor: number): string {
  return String(valor).replace('.', ',');
}

/** Resposta da API (GET /:id) para o formulário. */
export function campoDeReceita(receita: ReceitaDetalhe): CamposReceita {
  return {
    nome: receita.nome,
    rendimento: milesimosParaTexto(milesimosDeNumero(receita.rendimento_unidades), ','),
    peso: receita.peso_por_unidade_g === null ? '' : milesimosParaTexto(milesimosDeNumero(receita.peso_por_unidade_g), ','),
    horas: receita.horas > 0 ? String(receita.horas) : '',
    minutos: receita.minutos > 0 ? String(receita.minutos) : '',
    valorHoraDigitos: centavosParaDigitos(receita.valor_hora_centavos),
    indiretos: receita.indiretos_percentual > 0 ? percentualParaCampo(receita.indiretos_percentual) : '',
    markup: percentualParaCampo(receita.markup_percentual),
    embalagemDigitos: centavosParaDigitos(receita.embalagem_por_unidade_centavos),
    ingredientes: receita.itens.map((item) => ({
      chave: `i${item.id}`,
      ingredienteId: item.ingrediente_id,
      nome: item.nome,
      base: unidadeBaseDe(item.unidade),
      ativo: item.insumo_ativo,
      quantidade: milesimosParaTexto(milesimosDeNumero(item.quantidade), ','),
      unidade: item.unidade,
      perda: item.perda_percentual > 0 ? percentualParaCampo(item.perda_percentual) : '',
    })),
    opcoes: receita.opcoes.map((opcao) => ({
      chave: `o${opcao.id}`,
      grupo: opcao.grupo,
      nome: opcao.nome,
      custoDigitos: centavosParaDigitos(opcao.custo_adicional_centavos),
      precoDigitos: centavosParaDigitos(opcao.preco_adicional_centavos),
    })),
  };
}

/** Assinatura do corpo válido (ou null se o formulário tem erro). Usada pela ficha ao vivo. */
export function chaveDoCorpo(campos: CamposReceita): string | null {
  const { corpo } = validarReceita(campos);
  return corpo === null ? null : JSON.stringify(corpo);
}
