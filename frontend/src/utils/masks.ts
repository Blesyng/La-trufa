// Máscaras de documentos/telefone. O usuário digita só números e o campo se
// formata sozinho. Usado no cadastro de clientes e no login.

/** Remove tudo que não é dígito. */
export const onlyDigits = (v: string): string => (v || "").replace(/\D/g, "");

/** Telefone brasileiro: (00) 00000-0000 (celular) ou (00) 0000-0000 (fixo). */
export const maskPhone = (v: string): string => {
  const d = onlyDigits(v).slice(0, 11);
  if (d.length === 0) return "";
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};

/** CEP: 00000-000. */
export const maskCep = (v: string): string => {
  const d = onlyDigits(v).slice(0, 8);
  if (d.length <= 5) return d;
  return `${d.slice(0, 5)}-${d.slice(5)}`;
};

/** CPF (000.000.000-00) até 11 dígitos, ou CNPJ (00.000.000/0000-00) acima disso. */
export const maskCpfCnpj = (v: string): string => {
  const d = onlyDigits(v).slice(0, 14);
  if (d.length <= 11) {
    return d
      .replace(/^(\d{3})(\d)/, "$1.$2")
      .replace(/^(\d{3}\.\d{3})(\d)/, "$1.$2")
      .replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, "$1-$2");
  }
  return d
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2}\.\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{2}\.\d{3}\.\d{3})(\d)/, "$1/$2")
    .replace(/^(\d{2}\.\d{3}\.\d{3}\/\d{4})(\d)/, "$1-$2");
};

/**
 * Campo único que aceita CPF OU telefone (usado no login). Detecta pelo padrão:
 * "9" logo após o DDD (3ª posição) → celular; senão trata como CPF/CNPJ.
 */
export const maskCpfOrPhone = (v: string): string => {
  const d = onlyDigits(v);
  if (d.length >= 3 && d[2] === "9" && d.length <= 11) return maskPhone(d);
  return maskCpfCnpj(d);
};
