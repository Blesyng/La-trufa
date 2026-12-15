import { mensagemDeErro as mensagemPadrao } from '../../utils/apiError';

/** O contrato da Trufinha usa {erro}; o resto do sistema usa {error}. Aceita os dois. */
export const mensagemDeErro = (e: unknown, padrao: string): string => {
  const d = (e as { response?: { data?: { erro?: unknown } } } | null)?.response?.data?.erro;
  return typeof d === 'string' && d ? d : mensagemPadrao(e, padrao);
};
