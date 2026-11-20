// Validação de documentos brasileiros. Usado no checkout da loja, onde o CPF
// do comprador é obrigatório e vai gravado no comprovante (imutável) — um CPF
// inválido ali só é descoberto quando já não dá mais para corrigir.

function onlyDigits(s) {
    return String(s == null ? '' : s).replace(/\D/g, '');
}

// Dígitos verificadores do CPF (módulo 11).
function cpfValido(valor) {
    const cpf = onlyDigits(valor);
    if (cpf.length !== 11) return false;
    // Rejeita as sequências repetidas (000..., 111...), que passam no módulo 11.
    if (/^(\d)\1{10}$/.test(cpf)) return false;

    for (const [ate, posDigito] of [[9, 9], [10, 10]]) {
        let soma = 0;
        for (let i = 0; i < ate; i++) soma += Number(cpf[i]) * (ate + 1 - i);
        const resto = (soma * 10) % 11;
        const digito = resto === 10 ? 0 : resto;
        if (digito !== Number(cpf[posDigito])) return false;
    }
    return true;
}

// Dígitos verificadores do CNPJ (módulo 11, pesos próprios — diferente do CPF).
function cnpjValido(valor) {
    const cnpj = onlyDigits(valor);
    if (cnpj.length !== 14) return false;
    if (/^(\d)\1{13}$/.test(cnpj)) return false;

    const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    for (const [pesos, posDigito] of [[pesos1, 12], [pesos2, 13]]) {
        let soma = 0;
        for (let i = 0; i < pesos.length; i++) soma += Number(cnpj[i]) * pesos[i];
        const resto = soma % 11;
        const digito = resto < 2 ? 0 : 11 - resto;
        if (digito !== Number(cnpj[posDigito])) return false;
    }
    return true;
}

// CPF (pessoa física) OU CNPJ (pessoa jurídica) — usado nos cadastros que
// aceitam os dois documentos (loja, cliente/consignado). Decide qual checar
// pela quantidade de dígitos.
function cpfCnpjValido(valor) {
    const digitos = onlyDigits(valor);
    if (digitos.length === 11) return cpfValido(digitos);
    if (digitos.length === 14) return cnpjValido(digitos);
    return false;
}

// CEP brasileiro: 8 dígitos. Não valida existência (isso é papel da consulta
// de frete, que devolve erro se a transportadora não atender o CEP).
function cepValido(valor) {
    return onlyDigits(valor).length === 8;
}

// E-mail: checagem de formato simples (não confirma existência da caixa).
// Fonte única — antes só existia como EMAIL_RE dentro de routes/buyer.js,
// sem ser compartilhada com o cadastro de loja/cliente (que não validavam
// nada).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function emailValido(valor) {
    return typeof valor === 'string' && EMAIL_RE.test(valor.trim());
}

// Telefone brasileiro: DDD (11-99) + número. Fixo tem 8 dígitos locais (10 no
// total), celular tem 9 dígitos locais começando em 9 (11 no total) — é esse
// formato de 11 dígitos que o WhatsApp exige pra número novo no Brasil.
function telefoneValido(valor) {
    const tel = onlyDigits(valor);
    if (tel.length !== 10 && tel.length !== 11) return false;
    const ddd = Number(tel.slice(0, 2));
    if (ddd < 11 || ddd > 99) return false;
    if (tel.length === 11 && tel[2] !== '9') return false;
    return true;
}

function formatarCpf(valor) {
    const cpf = onlyDigits(valor);
    if (cpf.length !== 11) return valor || '';
    return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
}

function formatarCep(valor) {
    const cep = onlyDigits(valor);
    if (cep.length !== 8) return valor || '';
    return `${cep.slice(0, 5)}-${cep.slice(5)}`;
}

// Formata CNPJ (14 dígitos): 00.000.000/0000-00
function formatarCnpj(valor) {
    const cnpj = onlyDigits(valor);
    if (cnpj.length !== 14) return valor || '';
    return `${cnpj.slice(0, 2)}.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-${cnpj.slice(12)}`;
}

// Exporta CPF/CNPJ para uso público (API de vitrine, checkout, etc).
// CDC (art. 6º, III) exige identificação clara do fornecedor, logo CNPJ formatado é exibido.
// LGPD considera CPF como dado pessoal de pessoa física: NUNCA é exposto publicamente.
// Retorna null se for CPF ou vazio — o frontend não exibe o que for null.
// Regra: 11 dígitos = CPF (não expor), 14 dígitos = CNPJ (formatar e expor).
function exporCpfCnpjPublico(valor) {
    if (!valor) return null;
    const digitos = onlyDigits(valor);
    if (digitos.length === 14) {
        // CNPJ: formata e expõe
        return formatarCnpj(valor);
    }
    // CPF (11 dígitos) ou qualquer outro tamanho: não expõe
    return null;
}

module.exports = { onlyDigits, cpfValido, cnpjValido, cpfCnpjValido, cepValido, emailValido, telefoneValido, formatarCpf, formatarCep, formatarCnpj, exporCpfCnpjPublico };
