// Extração centralizada da mensagem de erro da API. O backend responde sempre
// no formato `{ error: string }`. Assim o mesmo erro aparece com o mesmo texto
// em todas as telas.
// De propósito NÃO cai para `err.message`: em erro de axios ele é técnico
// ("Request failed with status code 500") e o usuário deve ver o texto padrão
// que a tela escolheu.
export const mensagemDeErro = (err: unknown, padrao = 'Não foi possível concluir. Tente novamente.'): string => {
  const doBackend = (err as { response?: { data?: { error?: unknown } } } | null | undefined)?.response?.data?.error;
  return typeof doBackend === 'string' && doBackend ? doBackend : padrao;
};
