import { describe, it, expect } from 'vitest';
import type { ReceitaDetalhe } from '../receitas/api';
import { listaDeCompras, linkWhatsApp, rendimentoEscalonado, textoOrcamento } from './calculos';
import { bpParaExibir, bpParaTexto, percentual, reais, reaisParaEnvio, textoParaBp } from './moeda';
import { ladoReduzido } from './foto';

// Dindin de Ninho (rende 20): 395 g de leite condensado, 100 g de Ninho; saquinho e palito por unidade.
const RECEITA = {
  id: 1,
  nome: 'Dindin de Ninho',
  rendimento_unidades: 20,
  itens: [
    { id: 1, ingrediente_id: 10, nome: 'Leite condensado', quantidade: 395, unidade: 'g', perda_percentual: 0, insumo_ativo: true, tipo: 'ingrediente' },
    { id: 2, ingrediente_id: 11, nome: 'Leite Ninho', quantidade: 100, unidade: 'g', perda_percentual: 0, insumo_ativo: true, tipo: 'ingrediente' },
    { id: 3, ingrediente_id: 12, nome: 'Saquinho', quantidade: 1, unidade: 'un', perda_percentual: 0, insumo_ativo: true, tipo: 'embalagem' },
  ],
  ficha: {
    insumos: [
      { nome: 'Leite condensado', custo_centavos: 650 },
      { nome: 'Leite Ninho', custo_centavos: 623 },
    ],
    embalagens: [{ nome: 'Saquinho', custo_centavos: 240, custo_por_unidade_centavos: 12 }],
  },
} as unknown as ReceitaDetalhe;

const DESPENSA = [
  { id: 10, tamanho_embalagem_base: 395, unidade_base: 'g' as const },
  { id: 11, tamanho_embalagem_base: 400, unidade_base: 'g' as const },
  { id: 12, tamanho_embalagem_base: 100, unidade_base: 'un' as const },
];

describe('lista de compras do escalonar', () => {
  it('x1: quantidades da receita, embalagem por unidade vezes o rendimento (1 x 20 = 20 un)', () => {
    const linhas = listaDeCompras(RECEITA, DESPENSA, 1);
    expect(linhas.map((l) => [l.nome, l.quantidade])).toEqual([
      ['Leite condensado', '395 g'],
      ['Leite Ninho', '100 g'],
      ['Saquinho', '20 un'],
    ]);
  });

  it('x3 multiplica quantidade e custo; embalagem = 1 x 20 x 3 = 60 un', () => {
    const linhas = listaDeCompras(RECEITA, DESPENSA, 3);
    expect(linhas[0]).toMatchObject({ quantidade: '1.185 g', custoCentavos: 1950 });
    expect(linhas[2]).toMatchObject({ quantidade: '60 un', custoCentavos: 720 });
  });

  it('x10: quantas embalagens inteiras comprar, arredondando para cima', () => {
    const linhas = listaDeCompras(RECEITA, DESPENSA, 10);
    expect(linhas[0]).toMatchObject({ quantidade: '3.950 g', embalagens: 10, tamanhoEmbalagem: '395 g' });
    // 1.000 g de Ninho em embalagens de 400 g = 2,5 -> 3
    expect(linhas[1]).toMatchObject({ quantidade: '1.000 g', embalagens: 3 });
    expect(linhas[2]).toMatchObject({ quantidade: '200 un', embalagens: 2 });
  });

  it('item que saiu da despensa fica sem embalagens, mas ainda aparece', () => {
    const linhas = listaDeCompras(RECEITA, [], 2);
    expect(linhas[0].embalagens).toBeNull();
    expect(linhas).toHaveLength(3);
  });

  it('rendimento do lote escalonado', () => {
    expect(rendimentoEscalonado(RECEITA, 5)).toBe(100);
  });
});

describe('texto do orçamento de WhatsApp (formato do sistema antigo)', () => {
  it('traz receita, rendimento, custo unitário e preço de venda', () => {
    const texto = textoOrcamento({ nome: 'Dindin de Ninho', rendimento: 20, custoUnitarioCentavos: 138, precoCentavos: 600 });
    expect(texto).toBe(
      ['*Orçamento: Dindin de Ninho*', '---', '*Rendimento:* 20 unidades', '*Custo Unitário:* R$ 1,38', '*Preço de Venda:* R$ 6,00', '', '_Gerado por La Truffa Doces_'].join('\n')
    );
  });

  it('o link do WhatsApp codifica o texto e aceita telefone com DDD', () => {
    expect(linkWhatsApp('oi *x*', '(11) 91234-5678')).toBe('https://api.whatsapp.com/send?phone=5511912345678&text=oi%20*x*');
    expect(linkWhatsApp('oi')).toBe('https://api.whatsapp.com/send?text=oi');
  });
});

describe('dinheiro e percentual em inteiros', () => {
  it('reais mostra centavos, milhar e lucro negativo', () => {
    expect(reais(600)).toBe('R$ 6,00');
    expect(reais(123456)).toBe('R$ 1.234,56');
    expect(reais(-22)).toBe('-R$ 0,22');
    expect(reais(5)).toBe('R$ 0,05');
  });

  it('reaisParaEnvio gera o texto que o servidor aceita', () => {
    expect(reaisParaEnvio(600)).toBe('6,00');
    expect(reaisParaEnvio(5)).toBe('0,05');
    expect(reaisParaEnvio(123456)).toBe('1234,56');
  });

  it('pontos-base de ida e volta: 23, 23,5 e 23,55', () => {
    expect(bpParaTexto(2300)).toBe('23');
    expect(bpParaTexto(2350)).toBe('23,5');
    expect(bpParaTexto(2355)).toBe('23,55');
    expect(textoParaBp('23')).toBe(2300);
    expect(textoParaBp('23,5')).toBe(2350);
    expect(textoParaBp('23.55')).toBe(2355);
    expect(bpParaExibir(350)).toBe('3,5%');
  });

  it('percentual inválido: mais de 2 casas, texto, acima de 100', () => {
    expect(textoParaBp('23,555')).toBeNull();
    expect(textoParaBp('abc')).toBeNull();
    expect(textoParaBp('101')).toBeNull();
    expect(textoParaBp('')).toBeNull();
    expect(textoParaBp('100')).toBe(10000);
  });

  it('margem em pt-BR e traço quando não existe', () => {
    expect(percentual(75.08)).toBe('75,08%');
    expect(percentual(null)).toBe('—');
  });
});

describe('redução da foto', () => {
  it('limita o lado maior a 480 px mantendo a proporção e nunca aumenta', () => {
    expect(ladoReduzido(4000, 3000)).toEqual({ largura: 480, altura: 360 });
    expect(ladoReduzido(300, 200)).toEqual({ largura: 300, altura: 200 });
  });
});
