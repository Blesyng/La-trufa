// Validação de documentos/contato brasileiros. Espelha as regras do backend
// (validação de CPF, CNPJ, telefone e CEP) só para dar erro amigável antes de
// gastar uma requisição; quem valida de verdade é sempre o servidor.

export function telefoneValido(valor: string): boolean {
  const tel = valor.replace(/\D/g, '');
  if (tel.length !== 10 && tel.length !== 11) return false;
  const ddd = Number(tel.slice(0, 2));
  if (ddd < 11 || ddd > 99) return false;
  if (tel.length === 11 && tel[2] !== '9') return false;
  return true;
}

export function cpfValido(valor: string): boolean {
  const cpf = valor.replace(/\D/g, '');
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  for (const [ate, posDigito] of [[9, 9], [10, 10]] as const) {
    let soma = 0;
    for (let i = 0; i < ate; i++) soma += Number(cpf[i]) * (ate + 1 - i);
    const resto = (soma * 10) % 11;
    const digito = resto === 10 ? 0 : resto;
    if (digito !== Number(cpf[posDigito])) return false;
  }
  return true;
}

export function cnpjValido(valor: string): boolean {
  const cnpj = valor.replace(/\D/g, '');
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;
  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  for (const [pesos, posDigito] of [[pesos1, 12], [pesos2, 13]] as const) {
    let soma = 0;
    for (let i = 0; i < pesos.length; i++) soma += Number(cnpj[i]) * pesos[i];
    const resto = soma % 11;
    const digito = resto < 2 ? 0 : 11 - resto;
    if (digito !== Number(cnpj[posDigito])) return false;
  }
  return true;
}

export function cpfCnpjValido(valor: string): boolean {
  const digitos = valor.replace(/\D/g, '');
  if (digitos.length === 11) return cpfValido(digitos);
  if (digitos.length === 14) return cnpjValido(digitos);
  return false;
}

export function cepValido(valor: string): boolean {
  return valor.replace(/\D/g, '').length === 8;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function emailValido(valor: string): boolean {
  return EMAIL_RE.test(valor.trim());
}

export function nomeCompletoValido(valor: string): boolean {
  return valor.trim().split(/\s+/).length >= 2;
}
