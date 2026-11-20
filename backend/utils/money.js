// ============================================================================
// DINHEIRO EM CENTAVOS INTEIROS.
//
// Regra do módulo: nenhum valor monetário passa por ponto flutuante. A entrada
// (número, 'R$ 12,34', '12.34', '1.234,56') é lida como decimal exato e vira um
// racional (BigInt), e cada operação fecha em centavos inteiros com UM único
// arredondamento, "meio para cima em módulo" (half away from zero). Assim
// 0,1 + 0,2 vira exatamente 30 centavos, e 1,005 vira 101 centavos (o cliente
// lê "um real e meio centavo" e espera R$ 1,01).
//
// ENTRADA INVÁLIDA: as funções novas lançam erro (TypeError/RangeError), para
// que um valor ruim apareça na hora e não vire R$ 0,00 em silêncio. As funções
// de compatibilidade (num, round2, floor2) devolvem 0 para entrada inválida,
// como o módulo original fazia.
//
// AMBIGUIDADE DE SEPARADOR: quando há só um ponto, ele é separador decimal
// ('12.34' = 12,34 e '1.234' = 1,234). Pontos que se repetem, ou grupos de
// milhar de 3 dígitos, são lidos como milhar ('1.234.567' = 1234567).
// ============================================================================

const MAX_SEGURO = BigInt(Number.MAX_SAFE_INTEGER);

function erroValor(valor) {
    return new TypeError(`Valor monetário inválido: ${String(valor)}`);
}

// Divide n/d (d > 0) arredondando o resultado meio para cima em módulo.
function arredondarRacional(n, d) {
    const negativo = n < 0n;
    const abs = negativo ? -n : n;
    const q = (2n * abs + d) / (2n * d);
    return negativo ? -q : q;
}

// Converte entrada monetária em racional exato { n, d } com d > 0 (n já com sinal).
function paraRacional(valor) {
    let s;
    if (typeof valor === 'number') {
        if (!Number.isFinite(valor)) throw erroValor(valor);
        // toFixed(10) preserva o decimal que o número representa de fato
        // (1.005 vira "1.0050000000"), sem o erro binário do cálculo com escala.
        s = valor.toFixed(10);
        if (/e/i.test(s)) throw erroValor(valor);
    } else if (typeof valor === 'string') {
        s = valor;
    } else {
        throw erroValor(valor);
    }

    s = s.replace(/R\$/gi, '').replace(/\s/g, '');
    const negativo = /[-−]/.test(s) || /^\(.*\)$/.test(s);
    s = s.replace(/[-−+()]/g, '');
    if (s === '') throw erroValor(valor);

    const virg = s.lastIndexOf(',');
    const ponto = s.lastIndexOf('.');
    let sep = null;
    if (virg >= 0 && ponto >= 0) sep = virg > ponto ? ',' : '.';
    else if (virg >= 0 && s.indexOf(',') === virg) sep = ',';
    else if (ponto >= 0 && s.indexOf('.') === ponto) sep = '.';

    let inteiro = sep ? s.slice(0, s.lastIndexOf(sep)) : s;
    const frac = sep ? s.slice(s.lastIndexOf(sep) + 1) : '';
    if (inteiro === '') inteiro = '0';

    // Separadores restantes na parte inteira só valem como milhar: primeiro grupo
    // de 1 a 3 dígitos, os seguintes com exatamente 3.
    const grupos = inteiro.split(/[.,]/);
    if (grupos.length > 1) {
        if (!/^\d{1,3}$/.test(grupos[0]) || grupos.slice(1).some(g => !/^\d{3}$/.test(g))) {
            throw erroValor(valor);
        }
    }
    const digitos = grupos.join('');
    if (!/^\d+$/.test(digitos) || !/^\d*$/.test(frac)) throw erroValor(valor);

    const n = BigInt(digitos + frac) * (negativo ? -1n : 1n);
    const d = 10n ** BigInt(frac.length);
    return { n, d };
}

// Centavos vindos de outra conta do módulo precisam ser inteiros seguros.
function paraInteiroCentavos(centavos) {
    if (!Number.isSafeInteger(centavos)) {
        throw new TypeError(`Centavos devem ser inteiros: ${String(centavos)}`);
    }
    return BigInt(centavos);
}

// BigInt resultante volta para Number só se couber com segurança.
function paraNumeroSeguro(big) {
    if (big > MAX_SEGURO || big < -MAX_SEGURO) {
        throw new RangeError('Valor monetário fora do intervalo seguro.');
    }
    return Number(big);
}

// Entrada monetária -> centavos inteiros (arredondamento único, meio para cima em módulo).
function paraCentavos(valor) {
    const { n, d } = paraRacional(valor);
    return paraNumeroSeguro(arredondarRacional(n * 100n, d));
}

// Centavos -> texto 'R$ 1.234,56' (negativo: '-R$ 12,34').
function formatarCentavos(centavos) {
    const c = paraInteiroCentavos(centavos);
    const sinal = c < 0n ? '-' : '';
    const abs = c < 0n ? -c : c;
    const reais = String(abs / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const cents = String(abs % 100n).padStart(2, '0');
    return `${sinal}R$ ${reais},${cents}`;
}

// Centavos -> número em reais (só para exibir ou integrar com API externa).
function paraReais(centavos) {
    paraInteiroCentavos(centavos);
    return centavos / 100;
}

// Soma exata de centavos inteiros.
function somarCentavos(...valores) {
    const total = valores.reduce((acc, v) => acc + paraInteiroCentavos(v), 0n);
    return paraNumeroSeguro(total);
}

// Preço unitário em centavos x quantidade (aceita fracionada, ex.: 1,5 kg).
// Um único arredondamento, no resultado final.
function multiplicarCentavos(centavos, quantidade) {
    const c = paraInteiroCentavos(centavos);
    const { n, d } = paraRacional(quantidade);
    return paraNumeroSeguro(arredondarRacional(c * n, d));
}

// Parcela de um percentual sobre centavos: aplicarPercentual(1000, 10) = 100.
// O percentual aceita número ou texto ('7,5'). Arredondamento único.
function aplicarPercentual(centavos, percentual) {
    const c = paraInteiroCentavos(centavos);
    const { n, d } = paraRacional(percentual);
    return paraNumeroSeguro(arredondarRacional(c * n, d * 100n));
}

// Arredonda um preço para o múltiplo de `passo` centavos mais próximo
// (padrão 50 = "preço redondo" de R$ 0,50). Empate vai para longe de zero.
function arredondarPrecoRedondo(centavos, passo = 50) {
    const c = paraInteiroCentavos(centavos);
    const p = paraInteiroCentavos(passo);
    if (p <= 0n) throw new RangeError('O passo do preço redondo deve ser positivo.');
    return paraNumeroSeguro(arredondarRacional(c, p) * p);
}

// Rateio que fecha em centavos (método do maior resto). Distribui o `total`
// entre as `valores` (bases, não negativas) de forma que a soma das partes seja
// exatamente o total. Os centavos que sobram vão para quem teve o maior resto
// descartado; empate é decidido pela posição na lista. Devolve reais.
function ratearEmCentavos(valores, total) {
    const alvo = paraInteiroCentavos(paraCentavos(total));
    const base = valores.map(v => paraInteiroCentavos(paraCentavos(v)));
    if (base.some(b => b < 0n)) throw new RangeError('As bases do rateio não podem ser negativas.');

    const sinal = alvo < 0n ? -1n : 1n;
    const abs = alvo * sinal;
    if (base.length === 0) {
        if (abs !== 0n) throw new RangeError('Não há itens para ratear um total diferente de zero.');
        return [];
    }

    const soma = base.reduce((a, b) => a + b, 0n);
    let partes;
    if (soma === 0n) {
        // Base zerada (venda 100% de desconto): distribui igualmente, sem dividir por zero.
        const len = BigInt(base.length);
        const q = abs / len;
        const r = abs % len;
        partes = base.map((_, i) => q + (BigInt(i) < r ? 1n : 0n));
    } else {
        partes = base.map(b => (b * abs) / soma);
        const faltam = abs - partes.reduce((a, b) => a + b, 0n);
        const ordem = base
            .map((b, i) => ({ i, resto: (b * abs) % soma }))
            .sort((x, y) => (x.resto === y.resto ? x.i - y.i : (y.resto > x.resto ? 1 : -1)));
        for (let k = 0n; k < faltam; k++) {
            partes[ordem[Number(k % BigInt(ordem.length))].i] += 1n;
        }
    }
    return partes.map(c => Number(sinal * c) / 100);
}

// ----------------------------------------------------------------------------
// COMPATIBILIDADE com a API do módulo original (valores em reais, nunca lança).
// ----------------------------------------------------------------------------

// Número de dinheiro (sem arredondar), ou 0 se a entrada for inválida.
const num = (v) => {
    try {
        const { n, d } = paraRacional(v);
        return Number(n) / Number(d);
    } catch {
        return 0;
    }
};

// Fecha o valor em centavos e devolve reais. 0 se a entrada for inválida.
const round2 = (v) => {
    try {
        return paraCentavos(v) / 100;
    } catch {
        return 0;
    }
};

// Arredonda PARA BAIXO em reais (teto de resgate, saldo disponível). 0 se inválida.
const floor2 = (v) => {
    try {
        const { n, d } = paraRacional(v);
        const x = n * 100n;
        let q = x / d;
        if (x < 0n && x % d !== 0n) q -= 1n;
        return paraNumeroSeguro(q) / 100;
    } catch {
        return 0;
    }
};

module.exports = {
    paraCentavos,
    formatarCentavos,
    paraReais,
    somarCentavos,
    multiplicarCentavos,
    aplicarPercentual,
    arredondarPrecoRedondo,
    ratearEmCentavos,
    num,
    round2,
    floor2,
};
