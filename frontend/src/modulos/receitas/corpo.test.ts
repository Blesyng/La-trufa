import { describe, it, expect } from 'vitest';
import type { ItemDespensa } from './api';
import { camposVazios, centavosParaReais, montarCorpo, novaLinha, type CamposReceita, type ContextoCorpo } from './corpo';

const DESPENSA = new Map<number, ItemDespensa>([
  [10, { id: 10, nome: 'Leite condensado', tipo: 'ingrediente', unidade_base: 'g', tamanho_embalagem_base: 395 }],
  [11, { id: 11, nome: 'Calda', tipo: 'ingrediente', unidade_base: 'ml', tamanho_embalagem_base: 500 }],
  [12, { id: 12, nome: 'Saquinho', tipo: 'embalagem', unidade_base: 'un', tamanho_embalagem_base: 100 }],
]);
const CONTEXTO: ContextoCorpo = { valorHora: '20,00', indiretosPercentual: '10.00', opcoes: [] };

function campos(extra: Partial<CamposReceita> = {}): CamposReceita {
  return {
    ...camposVazios(),
    nome: 'Dindin de Ninho',
    rendimento: '20',
    tempoMinutos: '60',
    validadeDias: '60',
    ingredientes: [novaLinha({ itemId: '10', quantidade: '395', unidade: 'g' })],
    embalagens: [novaLinha({ itemId: '12', quantidade: '1', unidade: 'un' })],
    ...extra,
  };
}

describe('corpo da receita', () => {
  it('junta ingredientes e embalagens em itens, com hora e indiretos da configuração', () => {
    const { erros, corpo } = montarCorpo(campos(), DESPENSA, CONTEXTO);
    expect(erros.linhas).toEqual({});
    expect(corpo).toEqual({
      nome: 'Dindin de Ninho',
      categoria: 'Dindins — Tradicionais',
      rendimento_unidades: '20',
      tempo_minutos: 60,
      validade_dias: 60,
      valor_hora: '20,00',
      indiretos_percentual: '10.00',
      markup_percentual: '0',
      itens: [
        { ingrediente_id: 10, quantidade: '395', unidade: 'g', perda_percentual: '0' },
        { ingrediente_id: 12, quantidade: '1', unidade: 'un', perda_percentual: '0' },
      ],
      opcoes: [],
    });
  });

  it('quantidade com vírgula vira texto com ponto; milhar ambíguo (1.500) é recusado', () => {
    const certo = montarCorpo(campos({ ingredientes: [novaLinha({ itemId: '10', quantidade: '1,5', unidade: 'kg' })] }), DESPENSA, CONTEXTO);
    expect(certo.corpo?.itens[0]).toMatchObject({ quantidade: '1.5', unidade: 'kg' });
    const linha = novaLinha({ itemId: '10', quantidade: '1.500', unidade: 'g' });
    const errado = montarCorpo(campos({ ingredientes: [linha] }), DESPENSA, CONTEXTO);
    expect(errado.corpo).toBeNull();
    expect(errado.erros.linhas[linha.chave]).toBeDefined();
  });

  it('unidade de outra família (litro para um item em gramas) é recusada', () => {
    const linha = novaLinha({ itemId: '10', quantidade: '1', unidade: 'L' });
    const r = montarCorpo(campos({ ingredientes: [linha] }), DESPENSA, CONTEXTO);
    expect(r.erros.linhas[linha.chave]).toMatch(/incompatível/);
  });

  it('nome, rendimento, tempo e validade inválidos viram erro junto do campo', () => {
    const r = montarCorpo(campos({ nome: '  ', rendimento: '0', tempoMinutos: 'abc', validadeDias: '9999' }), DESPENSA, CONTEXTO);
    expect(r.corpo).toBeNull();
    expect(r.erros.nome).toBeDefined();
    expect(r.erros.rendimento).toMatch(/maior que zero/);
    expect(r.erros.tempo).toBeDefined();
    expect(r.erros.validade).toBeDefined();
  });

  it('sem nenhum ingrediente não salva; tempo e validade vazios valem 0 e omitido', () => {
    const vazio = montarCorpo(campos({ ingredientes: [novaLinha()], embalagens: [] }), DESPENSA, CONTEXTO);
    expect(vazio.corpo).toBeNull();
    expect(vazio.erros.geral).toMatch(/pelo menos um ingrediente/);
    const r = montarCorpo(campos({ tempoMinutos: '', validadeDias: '' }), DESPENSA, CONTEXTO);
    expect(r.corpo?.tempo_minutos).toBe(0);
    expect(r.corpo).not.toHaveProperty('validade_dias');
  });

  it('na prévia, linha incompleta fica de fora e o nome vazio não bloqueia', () => {
    const r = montarCorpo(
      campos({ nome: '', ingredientes: [novaLinha({ itemId: '10', quantidade: '395', unidade: 'g' }), novaLinha({ itemId: '11', quantidade: '' })] }),
      DESPENSA,
      CONTEXTO,
      { modoPrevia: true }
    );
    expect(r.corpo?.itens.map((i) => i.ingrediente_id)).toEqual([10, 12]);
    expect(r.erros.linhas).toEqual({});
  });

  it('preserva perda e opções de bolo ao editar', () => {
    const contexto: ContextoCorpo = { ...CONTEXTO, opcoes: [{ grupo: 'tamanho', nome: 'Grande', custo_adicional: '2,00', preco_adicional: '10,00' }] };
    const r = montarCorpo(campos({ ingredientes: [novaLinha({ itemId: '10', quantidade: '395', unidade: 'g', perda: '5' })] }), DESPENSA, contexto);
    expect(r.corpo?.itens[0].perda_percentual).toBe('5');
    expect(r.corpo?.opcoes).toHaveLength(1);
  });

  it('centavos viram texto de reais', () => {
    expect(centavosParaReais(2000)).toBe('20,00');
    expect(centavosParaReais(5)).toBe('0,05');
  });
});
