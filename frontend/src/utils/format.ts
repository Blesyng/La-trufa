// Formatação centralizada de moeda (Real). Antes cada tela definia sua própria
// cópia idêntica de formatCurrency — agora todas importam esta.
// Aceita null/undefined (tratados como 0) para servir de drop-in nas telas que
// lidam com preços possivelmente vazios.
export const formatCurrency = (value: number | string | null | undefined): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value ?? 0));

// Centavos inteiros (vindos da API) para 'R$ 1.234,56'. Valor inválido ou negativo vira um traço.
// Mantém BigInt: nada de ponto flutuante na conversão (R-075, veio de modulos/insumos).
export function reaisDeCentavos(centavos: number): string {
  if (!Number.isSafeInteger(centavos) || centavos < 0) return '—';
  const c = BigInt(centavos);
  const reais = (c / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const centavosTexto = (c % 100n).toString().padStart(2, '0');
  return `R$ ${reais},${centavosTexto}`;
}

// Datas SEMPRE com locale 'pt-BR' explícito. Sem o locale, o navegador usa o
// idioma do aparelho e 03/08 vira 08/03 num celular em inglês — bug real que
// já apareceu em vencimento de plano, validade de cupom e data de venda.
// Aceitam null/undefined e devolvem '—', porque a maioria das telas já fazia
// esse ternário na mão.
const TRACO = '—';

// dd/mm/aaaa — o formato curto padrão das listagens.
export const formatDate = (value: string | number | Date | null | undefined): string =>
  value ? new Date(value).toLocaleDateString('pt-BR') : TRACO;

// dd/mm/aaaa hh:mm:ss — usado onde o horário exato importa (auditoria, recibos).
export const formatDateTime = (value: string | number | Date | null | undefined): string =>
  value ? new Date(value).toLocaleString('pt-BR') : TRACO;

// dd/mm, hh:mm — versão enxuta para feeds e cards, onde o ano é ruído.
export const formatDateTimeShort = (value: string | number | Date | null | undefined): string =>
  value
    ? new Date(value).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : TRACO;

// hh:mm — só a hora.
export const formatTime = (value: string | number | Date | null | undefined): string =>
  value ? new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : TRACO;

// Formata CPF ou CNPJ para exibição. Detecta automaticamente pelo tamanho
// (11 dígitos = CPF, 14 dígitos = CNPJ). Se vazio, retorna null.
// Escolhido para fazer aqui no frontend: a API só devolve o valor bruto,
// e cada tela que o exibe decide se quer mostrar ou não.
export const formatCpfCnpj = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const digitos = value.replace(/\D/g, '');
  if (digitos.length === 11) {
    // CPF: 000.000.000-00
    return digitos.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  }
  if (digitos.length === 14) {
    // CNPJ: 00.000.000/0000-00
    return digitos.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  }
  return null;
};
