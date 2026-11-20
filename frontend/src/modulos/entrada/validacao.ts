import { emailValido } from '../../utils/validacao';
import { TEXTOS } from './textos';

export const SENHA_MIN = 10;
export const SENHA_MAX = 200;
export const CODIGO_TAMANHO = 6;

/** E-mail obrigatório e em formato válido. Devolve a mensagem ou undefined. */
export function erroEmail(valor: string): string | undefined {
  const texto = valor.trim();
  if (!texto) return TEXTOS.emailVazio;
  if (!emailValido(texto)) return TEXTOS.emailInvalido;
  return undefined;
}

/** Senha no login: só exige preenchimento (contas antigas podem ter senha curta). */
export function erroSenhaLogin(valor: string): string | undefined {
  if (!valor) return TEXTOS.senhaVazia;
  if (valor.length > SENHA_MAX) return TEXTOS.senhaLonga;
  return undefined;
}

/** Senha nova (cadastro e redefinição): 10 a 200 caracteres, mesmas regras do backend. */
export function erroSenhaNova(valor: string): string | undefined {
  if (!valor) return TEXTOS.senhaNovaVazia;
  if (valor.length < SENHA_MIN) return TEXTOS.senhaCurta;
  if (valor.length > SENHA_MAX) return TEXTOS.senhaLonga;
  return undefined;
}

/** Código de 6 dígitos. O campo já só aceita dígitos; isto cobre o caso de faltar algum. */
export function erroCodigo(valor: string): string | undefined {
  return /^\d{6}$/.test(valor) ? undefined : TEXTOS.codigoIncompleto;
}

/** Deixa só dígitos e no máximo 6 caracteres (campo do código). */
export function normalizarCodigo(valor: string): string {
  return valor.replace(/\D/g, '').slice(0, CODIGO_TAMANHO);
}

export type NivelForca = 0 | 1 | 2 | 3 | 4;

/**
 * Força da senha por pontos: tamanho (10 e 14+), mais de um tipo de caractere
 * (letra e número, ou maiúscula e minúscula) e símbolo. Vazia = nível 0.
 */
export function forcaSenha(senha: string): { nivel: NivelForca; rotulo: string } {
  if (!senha) return { nivel: 0, rotulo: '' };
  let pontos = 0;
  if (senha.length >= SENHA_MIN) pontos++;
  if (senha.length >= 14) pontos++;
  if ((/[a-zà-ÿ]/i.test(senha) && /\d/.test(senha)) || (/[a-zà-ÿ]/.test(senha) && /[A-ZÀ-Ý]/.test(senha))) pontos++;
  if (/[^a-zA-Z0-9à-ÿÀ-Ý]/.test(senha)) pontos++;
  const nivel = Math.max(1, Math.min(4, pontos)) as NivelForca;
  const rotulos = ['', 'Fraca', 'Razoável', 'Boa', 'Forte'];
  return { nivel, rotulo: rotulos[nivel] };
}

const ROTAS_DE_ENTRADA = ['/entrar', '/cadastrar', '/confirmar-email', '/esqueci-senha', '/redefinir-senha'];

/** true se houver caractere de controle (código 0 a 31, ou 127). */
function temCaractereDeControle(texto: string): boolean {
  return Array.from(texto).some((letra) => {
    const codigo = letra.charCodeAt(0);
    return codigo < 32 || codigo === 127;
  });
}

/** Converte o `from` guardado pela navegação (texto ou objeto de Location) em caminho. */
function caminhoDoValor(valor: unknown): string | null {
  if (typeof valor === 'string') return valor;
  if (typeof valor === 'object' && valor !== null && 'pathname' in valor) {
    const { pathname, search, hash } = valor as { pathname: unknown; search?: unknown; hash?: unknown };
    if (typeof pathname !== 'string') return null;
    return pathname + (typeof search === 'string' ? search : '') + (typeof hash === 'string' ? hash : '');
  }
  return null;
}

/**
 * Só aceita caminho interno que comece com uma barra só. Recusa '//host', 'https://x',
 * barra invertida (que o navegador trata como '//'), caracteres de controle e as
 * próprias telas de entrada (evita laço de volta para o login).
 */
export function caminhoInternoSeguro(valor: unknown): string | null {
  const caminho = caminhoDoValor(valor);
  if (caminho === null) return null;
  if (!caminho.startsWith('/') || caminho.startsWith('//')) return null;
  if (caminho.includes('\\') || temCaractereDeControle(caminho)) return null;
  try {
    const base = 'http://interno.invalido';
    const url = new URL(caminho, base);
    if (url.origin !== base) return null;
    if (ROTAS_DE_ENTRADA.includes(url.pathname)) return null;
  } catch {
    return null;
  }
  return caminho;
}

/** Destino depois do login: o `from` guardado, se for seguro; senão a página inicial. */
export function destinoAposEntrar(estado: unknown): string {
  const from = typeof estado === 'object' && estado !== null && 'from' in estado
    ? (estado as { from: unknown }).from
    : undefined;
  return caminhoInternoSeguro(from) ?? '/';
}

/** Move o foco para um campo pelo id (usado para levar o cursor ao primeiro erro). */
export function focarCampo(id: string): void {
  document.getElementById(id)?.focus();
}
