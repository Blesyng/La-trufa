// Textos das telas de entrada, em português simples. Ficam juntos para que as
// mensagens neutras (cadastro, esqueci a senha, reenvio) sejam sempre idênticas
// às do backend e nunca mudem por acidente em uma tela só.

export type CategoriaErro =
  | 'credenciais'
  | 'confirmar-email'
  | 'bloqueado'
  | 'limite'
  | 'invalido'
  | 'rede'
  | 'generico';

export const TEXTOS = {
  marca: 'La Truffa Doces',
  tagline: 'Gestão para confeitaria',

  emailVazio: 'Informe seu e-mail.',
  emailInvalido: 'Confira o e-mail. Ele precisa ser parecido com nome@exemplo.com.',
  senhaVazia: 'Informe sua senha.',
  senhaNovaVazia: 'Crie uma senha.',
  senhaCurta: 'A senha precisa ter pelo menos 10 caracteres.',
  senhaLonga: 'A senha pode ter no máximo 200 caracteres.',
  nomeLojaVazio: 'Informe o nome da sua loja.',
  nomeVazio: 'Informe seu nome.',
  codigoIncompleto: 'Digite os 6 números do código.',
  termosNaoAceitos: 'Para criar a conta, marque que leu e aceita os termos.',

  credenciais: 'Credenciais inválidas. Confira seu e-mail e sua senha.',
  confirmarEmail: 'Confirme seu e-mail para entrar.',
  bloqueado: 'Acesso indisponível. Fale com o suporte.',
  limite: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
  invalido: 'Confira os dados preenchidos e tente de novo.',
  rede: 'Não foi possível falar com o servidor. Verifique a internet e tente novamente.',
  generico: 'Não foi possível concluir agora. Tente novamente.',

  // Mensagens neutras do backend: exibidas exatamente assim, sem dizer se a conta existe.
  cadastroEnviado: 'Se os dados estiverem corretos, enviamos um e-mail de confirmação.',
  reenvioEnviado: 'Se o e-mail estiver aguardando confirmação, enviamos um novo link.',
  esqueciEnviado: 'Se o e-mail estiver cadastrado, enviamos um código de redefinição.',

  emailConfirmado: 'E-mail confirmado. Já pode entrar.',
  tokenInvalido: 'Link inválido ou expirado. Peça um novo e-mail de confirmação.',
  semToken: 'Este link está incompleto. Peça um novo e-mail de confirmação.',
  codigoInvalido: 'Código inválido ou expirado. Confira o código ou peça um novo.',
  senhaRedefinida: 'Senha redefinida. Entre com a nova senha.',
} as const;

/** Texto a mostrar para cada categoria de erro vinda da API. */
export function mensagemPara(categoria: CategoriaErro): string {
  switch (categoria) {
    case 'credenciais':
      return TEXTOS.credenciais;
    case 'confirmar-email':
      return TEXTOS.confirmarEmail;
    case 'bloqueado':
      return TEXTOS.bloqueado;
    case 'limite':
      return TEXTOS.limite;
    case 'invalido':
      return TEXTOS.invalido;
    case 'rede':
      return TEXTOS.rede;
    case 'generico':
      return TEXTOS.generico;
  }
}
