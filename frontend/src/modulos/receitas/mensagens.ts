// Textos da tela de receitas, em português simples. Nunca a mensagem técnica do axios.
// A mensagem `error` do servidor (400) é usada como vier, porque já é amigável.
import { MAX_NOME } from './dominio';

export const MSG_ERRO_LISTA = 'Não foi possível carregar as receitas.';
export const MSG_SEM_PERMISSAO_SALVAR = 'Você não tem permissão para salvar receitas.';
export const MSG_SEM_PERMISSAO_ALTERAR = 'Você não tem permissão para alterar receitas.';
export const MSG_SEM_PERMISSAO_CRIAR = 'Só o dono ou o gerente cadastra receitas. Você pode consultar as receitas já cadastradas.';
export const MSG_SEM_PERMISSAO_LER = 'Você não tem permissão para ver esta receita.';
export const MSG_NOME_EM_USO = 'Já existe uma receita com este nome.';
export const MSG_NAO_ENCONTRADA = 'Esta receita não foi encontrada.';
export const MSG_SUMIU = 'Esta receita não existe mais. Volte à lista e confira.';
export const MSG_FALHA_SALVAR = 'Não foi possível salvar agora. Tente de novo.';
export const MSG_FALHA_ALTERAR = 'Não foi possível alterar a receita agora. Tente de novo.';
export const MSG_FALHA_CARREGAR = 'Não foi possível carregar esta receita.';
export const MSG_PLANO = 'Limite do seu plano atingido';
export const EXPLICACAO_PLANO =
  'Seu plano já tem todas as receitas que ele permite. Para cadastrar mais, troque de plano.';
export const EXPLICACAO_VER_PLANOS =
  'A tela de planos mostra o que cada plano libera e como trocar de plano.';
export const MSG_ERRO_PREVIA = 'Não foi possível calcular a ficha agora.';
export const MSG_RESPOSTA_PREVIA = 'Resposta inesperada ao calcular a ficha.';
export const MSG_CUSTO_MUDOU = 'O preço de algum insumo mudou: revise o preço de venda';
export const MSG_MARGEM_SEM_PRECO = 'Sem preço: margem não se aplica';
export const MSG_BUSCA_INSUMOS = 'Não foi possível buscar os insumos agora.';
export const MSG_SEM_INSUMOS =
  'Nenhum insumo ativo encontrado. Cadastre os insumos na tela de Insumos.';

export function mensagemDeFalhaAoAlterar(status: number | null): string {
  if (status === 403) return MSG_SEM_PERMISSAO_ALTERAR;
  if (status === 404) return MSG_SUMIU;
  return MSG_FALHA_ALTERAR;
}

// Mensagens de validação (mesmo texto do insumos quando a regra é a mesma).
export const MSG_NOME_INVALIDO = `Digite o nome da receita (de 1 a ${MAX_NOME} letras).`;
export const MSG_RENDIMENTO_VAZIO = 'Informe quantas unidades a receita rende.';
export const MSG_QUANTIDADE_INVALIDA = 'Use um número com até 3 casas decimais, como 25 ou 1,5. Não use separador de milhar.';
export const MSG_MAIOR_QUE_ZERO = 'Use um número maior que zero.';
export const MSG_GRANDE_DEMAIS = 'Número grande demais.';
export const MSG_HORAS = 'Horas: use um número de 0 a 999.';
export const MSG_MINUTOS = 'Minutos: use um número de 0 a 59.';
export const MSG_MARKUP_VAZIO = 'Informe o markup em porcentagem. Ex.: 100.';
export const MSG_INSUMO_VAZIO = 'Escolha o insumo desta linha.';
export const MSG_UNIDADE_VAZIA = 'Escolha a unidade.';
export const MSG_UNIDADE_INCOMPATIVEL =
  'Unidade incompatível com o insumo: massa (g, kg), volume (ml, L) e contagem (un) não se misturam.';
export const MSG_OPCAO_NOME = 'Digite o nome da opção (de 1 a 80 letras).';
export const MSG_OPCAO_GRUPO = 'Escolha o grupo da opção.';
export const MSG_OPCAO_REPETIDA = 'Já existe uma opção com este nome neste grupo.';
export const MSG_MAX_INGREDIENTES = 'Uma receita aceita no máximo 100 ingredientes.';
export const MSG_MAX_OPCOES = 'Uma receita aceita no máximo 50 opções.';
