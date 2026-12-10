import { describe, expect, it } from 'vitest';
import { centavosParaTexto, diaSaoPaulo, filtroDaUrl, formatarReais, paramsDoFiltro, precoNoCanal, proximaAcao, ROTULO_CANAL, rotuloEncomenda, situacaoPagamento, textoParaCentavos } from './dominio';
import { linkConversa, linkWhatsApp, mensagemDoCodigo, reciboComSinal50, resumoDoPedido } from './mensagens';

const PEDIDO = {
  cliente: 'Maria',
  itens: [
    { quantidade: 10, nome: 'Ninho', total_centavos: 6000 },
    { quantidade: 5, nome: 'Oreo', total_centavos: 3000 },
  ],
  total_centavos: 9000,
  status: 'Pendente',
  entrega_em: '2026-12-20T18:00:00.000Z',
};

describe('textos de WhatsApp do legado', () => {
  it('resumo do pedido', () => {
    expect(resumoDoPedido(PEDIDO)).toBe(`*Olá, Maria!* 🍬
Aqui está o resumo do seu pedido:

- 10x Ninho: R$ 60,00
- 5x Oreo: R$ 30,00

*Total:* R$ 90,00
*Status:* Pendente
*Previsão de Entrega:* 20/12/2026

Agradecemos a preferência!`);
  });

  it('resumo sem data diz "A combinar"', () => {
    expect(resumoDoPedido({ ...PEDIDO, entrega_em: null })).toContain('*Previsão de Entrega:* A combinar\n');
  });

  it('recibo com sinal de 50%', () => {
    expect(reciboComSinal50(PEDIDO)).toBe(
      'Olá, *Maria*! Tudo bem? 🧁\n\n' +
        'Aqui está o resumo da sua encomenda na *La Truffa Doces*:\n\n' +
        '▫️ 10x Ninho - R$ 60,00\n' +
        '▫️ 5x Oreo - R$ 30,00\n' +
        '\n📅 *Data de Entrega:* 20/12/2026\n' +
        '💰 *Valor Total:* R$ 90,00\n\n' +
        '⚠️ Para confirmar sua encomenda, pedimos um sinal de 50% do valor total:\n' +
        '*Sinal (50%):* R$ 45,00\n\n' +
        'O restante (R$ 45,00) deverá ser pago no momento da entrega.\n\n' +
        'Agradecemos a preferência! 🥰'
    );
  });

  it('código de fidelidade e links', () => {
    expect(mensagemDoCodigo('K7M2', '2026-12-15T15:00:00.000Z', 'https://x.test/fidelidade')).toBe(
      'Obrigada pela compra! 🍫 Seu código do Cartão Fidelidade La Truffa: *K7M2* (válido até 15/12).\nDigite em https://x.test/fidelidade e ganhe seu selo!'
    );
    expect(linkWhatsApp('oi', '5511912345678')).toBe('https://api.whatsapp.com/send?phone=5511912345678&text=oi');
    expect(linkWhatsApp('a b')).toBe('https://api.whatsapp.com/send?text=a%20b');
    expect(linkConversa('5511912345678')).toBe('https://wa.me/5511912345678');
  });
});

describe('canais e abas das encomendas', () => {
  it('Balcão usa o preço de tabela e tem rótulo', () => {
    const p = { id: 1, nome: 'Ninho', preco_centavos: 600, preco_99food_centavos: 750 };
    expect(precoNoCanal(p, 'balcao')).toBe(600);
    expect(precoNoCanal(p, '99food')).toBe(750);
    expect(Object.values(ROTULO_CANAL)).toEqual(['Balcão', 'WhatsApp', '99Food']);
  });

  it('dia em São Paulo e parâmetros de cada aba', () => {
    // 02:00Z de 11/12 ainda é 23:00 de 10/12 em São Paulo.
    const agora = new Date('2026-12-11T02:00:00Z');
    expect(diaSaoPaulo(agora)).toBe('2026-12-10');
    expect(paramsDoFiltro('hoje', agora)).toMatchObject({ entrega_ate: '2026-12-10T23:59:59.999-03:00', direcao: 'asc' });
    expect(paramsDoFiltro('proximas', agora)).toMatchObject({ entrega_de: '2026-12-11T00:00:00.000-03:00', direcao: 'asc' });
    expect(paramsDoFiltro('concluidas', agora)).toMatchObject({ status: 'entregue,cancelado', direcao: 'desc' });
    expect(filtroDaUrl('proximas')).toBe('proximas');
    expect(filtroDaUrl('lixo')).toBe('hoje');
    expect(filtroDaUrl(null)).toBe('hoje');
  });
});

describe('dinheiro e estados', () => {
  it('formata e converte reais sem ponto flutuante no total', () => {
    expect(formatarReais(1234)).toBe('R$ 12,34');
    expect(centavosParaTexto(650)).toBe('6,50');
    expect(centavosParaTexto(5)).toBe('0,05');
    expect(textoParaCentavos('6,5')).toBe(650);
    expect(textoParaCentavos('R$ 1.234,56')).toBe(123456);
    expect(textoParaCentavos('abc')).toBeNull();
    expect(textoParaCentavos('1,234')).toBeNull();
  });

  it('rótulos e próxima ação da encomenda', () => {
    const base = { total_centavos: 9000, pago_centavos: 0, sinal_exigido_centavos: 4500 };
    expect(rotuloEncomenda('recebido')).toBe('Pendente');
    expect(rotuloEncomenda('pronto')).toBe('Produzindo');
    expect(proximaAcao({ ...base, status: 'recebido' })).toEqual({ tipo: 'sinal', valor_centavos: 4500 });
    expect(proximaAcao({ ...base, status: 'sinal_pago', pago_centavos: 4500 })).toEqual({ tipo: 'status', para: 'em_producao' });
    expect(proximaAcao({ ...base, status: 'em_producao', pago_centavos: 4500 })).toEqual({ tipo: 'status', para: 'pronto' });
    expect(proximaAcao({ ...base, status: 'pronto', pago_centavos: 4500 })).toEqual({ tipo: 'saldo', valor_centavos: 4500 });
    expect(proximaAcao({ ...base, status: 'pronto', pago_centavos: 9000 })).toEqual({ tipo: 'status', para: 'entregue' });
    expect(proximaAcao({ ...base, status: 'entregue', pago_centavos: 9000 })).toBeNull();
    expect(situacaoPagamento({ ...base, status: 'recebido', pago_centavos: 9000 })).toBe('pago');
    expect(situacaoPagamento({ ...base, status: 'recebido', pago_centavos: 4500 })).toBe('sinal');
    expect(situacaoPagamento({ ...base, status: 'recebido' })).toBe('aberto');
  });
});
