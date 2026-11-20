import { describe, it, expect } from 'vitest';
import {
  analisarPercentual,
  analisarQuantidade,
  idCampoIngrediente,
  primeiroErro,
  validarReceita,
  type CamposReceita,
  type LinhaIngrediente,
  type LinhaOpcao,
} from './validacao';
import {
  MSG_MAIOR_QUE_ZERO,
  MSG_MARKUP_VAZIO,
  MSG_MINUTOS,
  MSG_NOME_INVALIDO,
  MSG_OPCAO_REPETIDA,
  MSG_RENDIMENTO_VAZIO,
  MSG_UNIDADE_INCOMPATIVEL,
  MSG_INSUMO_VAZIO,
} from './mensagens';
import { MSG_MILHAR_AMBIGUO } from '../../utils/entradaNumerica';

/** Formulário válido da Trufa de Maracujá (exemplo do backend). Cada teste altera só o que precisa. */
function camposTrufa(extra: Partial<CamposReceita> = {}): CamposReceita {
  return {
    nome: 'Trufa de Maracujá',
    rendimento: '25',
    peso: '',
    horas: '1',
    minutos: '30',
    valorHoraDigitos: '1500',
    indiretos: '10',
    markup: '100',
    embalagemDigitos: '',
    ingredientes: [
      linha('l1', 1, 'Chocolate meio amargo', 'g', '400', 'g'),
      linha('l2', 2, 'Creme de leite', 'g', '150', 'g'),
    ],
    opcoes: [],
    ...extra,
  };
}

function linha(chave: string, ingredienteId: number, nome: string, base: 'g' | 'ml' | 'un', quantidade: string, unidade: LinhaIngrediente['unidade']): LinhaIngrediente {
  return { chave, ingredienteId, nome, base, ativo: true, quantidade, unidade, perda: '' };
}

function opcao(chave: string, grupo: LinhaOpcao['grupo'], nome: string, custo = '', preco = ''): LinhaOpcao {
  return { chave, grupo, nome, custoDigitos: custo, precoDigitos: preco };
}

describe('quantidades e percentuais (mesmas regras do servidor)', () => {
  it('vírgula e ponto são o mesmo decimal e saem com ponto', () => {
    expect(analisarQuantidade('1,5', 10n ** 14n, 'vazio')).toEqual({ ok: true, texto: '1.5' });
    expect(analisarQuantidade('1.5', 10n ** 14n, 'vazio')).toEqual({ ok: true, texto: '1.5' });
    expect(analisarQuantidade('25', 10n ** 14n, 'vazio')).toEqual({ ok: true, texto: '25' });
  });

  it('1.500 é recusado com a mensagem de milhar ambíguo (não vira 1,5)', () => {
    expect(analisarQuantidade('1.500', 10n ** 14n, 'vazio')).toEqual({ ok: false, erro: MSG_MILHAR_AMBIGUO });
    expect(analisarPercentual('1.500', { maximo: '99.99', casas: 2 })).toEqual({ ok: false, erro: MSG_MILHAR_AMBIGUO });
  });

  it('vazio, zero e formato inválido têm mensagem própria', () => {
    expect(analisarQuantidade('  ', 10n ** 14n, MSG_RENDIMENTO_VAZIO)).toEqual({ ok: false, erro: MSG_RENDIMENTO_VAZIO });
    expect(analisarQuantidade('0', 10n ** 14n, 'vazio')).toEqual({ ok: false, erro: MSG_MAIOR_QUE_ZERO });
    expect(analisarQuantidade('1,2345', 10n ** 14n, 'vazio').ok).toBe(false);
  });

  it('percentual aceita até 2 casas e respeita o teto (1000 para indiretos)', () => {
    expect(analisarPercentual('10,5', { maximo: '1000', casas: 2 })).toEqual({ ok: true, texto: '10.5' });
    expect(analisarPercentual('1000', { maximo: '1000', casas: 2 })).toEqual({ ok: true, texto: '1000' });
    expect(analisarPercentual('1000,01', { maximo: '1000', casas: 2 }).ok).toBe(false);
    expect(analisarPercentual('10,123', { maximo: '1000', casas: 2 }).ok).toBe(false);
    expect(analisarPercentual('-1', { maximo: '1000', casas: 2 }).ok).toBe(false);
  });
});

describe('validarReceita: corpo exato do contrato', () => {
  it('monta o corpo da Trufa com dinheiro como texto em reais e quantidades com ponto', () => {
    const { erros, corpo } = validarReceita(camposTrufa());
    expect(erros).toEqual({});
    expect(corpo).toEqual({
      nome: 'Trufa de Maracujá',
      rendimento_unidades: '25',
      peso_por_unidade_g: null,
      horas: 1,
      minutos: 30,
      valor_hora: '15,00',
      indiretos_percentual: '10',
      markup_percentual: '100',
      embalagem_por_unidade: '0,00',
      itens: [
        { ingrediente_id: 1, quantidade: '400', unidade: 'g' },
        { ingrediente_id: 2, quantidade: '150', unidade: 'g' },
      ],
      opcoes: [],
    });
  });

  it('dinheiro vazio vira 0,00 e indiretos vazio vira 0 (sem número JSON em dinheiro)', () => {
    const { corpo } = validarReceita(camposTrufa({ valorHoraDigitos: '', indiretos: '', embalagemDigitos: '' }));
    expect(corpo?.valor_hora).toBe('0,00');
    expect(corpo?.embalagem_por_unidade).toBe('0,00');
    expect(corpo?.indiretos_percentual).toBe('0');
    expect(typeof corpo?.valor_hora).toBe('string');
  });

  it('perda, peso e opções entram só quando preenchidos', () => {
    const { corpo } = validarReceita(camposTrufa({
      peso: '12,5',
      ingredientes: [{ ...linha('l1', 1, 'Chocolate meio amargo', 'g', '400', 'g'), perda: '2,5' }],
      opcoes: [opcao('o1', 'tamanho', '20 cm', '1000', '2500')],
    }));
    expect(corpo?.peso_por_unidade_g).toBe('12.5');
    expect(corpo?.itens[0]).toEqual({ ingrediente_id: 1, quantidade: '400', unidade: 'g', perda_percentual: '2.5' });
    expect(corpo?.opcoes).toEqual([
      { grupo: 'tamanho', nome: '20 cm', custo_adicional: '10,00', preco_adicional: '25,00' },
    ]);
  });

  it('horas e minutos viram números; minutos e horas vazias valem 0', () => {
    const { corpo } = validarReceita(camposTrufa({ horas: '', minutos: '' }));
    expect(corpo?.horas).toBe(0);
    expect(corpo?.minutos).toBe(0);
  });
});

describe('validarReceita: erros por campo, na ordem da tela', () => {
  it('nome vazio e rendimento vazio geram erro no campo certo', () => {
    const { erros, corpo } = validarReceita(camposTrufa({ nome: '   ', rendimento: '' }));
    expect(corpo).toBeNull();
    expect(erros['receita-nome']).toBe(MSG_NOME_INVALIDO);
    expect(erros['receita-rendimento']).toBe(MSG_RENDIMENTO_VAZIO);
    expect(primeiroErro(erros)).toBe('receita-nome');
  });

  it('nome com mais de 120 caracteres é recusado', () => {
    expect(validarReceita(camposTrufa({ nome: 'a'.repeat(121) })).erros['receita-nome']).toBe(MSG_NOME_INVALIDO);
  });

  it('minutos 60 é recusado (0 a 59)', () => {
    expect(validarReceita(camposTrufa({ minutos: '60' })).erros['receita-minutos']).toBe(MSG_MINUTOS);
  });

  it('markup vazio é obrigatório', () => {
    expect(validarReceita(camposTrufa({ markup: '' })).erros['receita-markup']).toBe(MSG_MARKUP_VAZIO);
  });

  it('ingrediente sem insumo escolhido gera erro no campo do insumo', () => {
    const semInsumo = { ...linha('l1', 1, 'x', 'g', '400', 'g'), ingredienteId: null };
    const { erros } = validarReceita(camposTrufa({ ingredientes: [semInsumo] }));
    expect(erros[idCampoIngrediente('l1', 'insumo')]).toBe(MSG_INSUMO_VAZIO);
  });

  it('unidade de outra família que o insumo é recusada (massa com ml)', () => {
    const errada = linha('l1', 1, 'Chocolate meio amargo', 'g', '400', 'ml');
    const { erros, corpo } = validarReceita(camposTrufa({ ingredientes: [errada] }));
    expect(corpo).toBeNull();
    expect(erros[idCampoIngrediente('l1', 'unidade')]).toBe(MSG_UNIDADE_INCOMPATIVEL);
  });

  it('quantidade do ingrediente com 1.500 é recusada como milhar ambíguo', () => {
    const { erros } = validarReceita(camposTrufa({ ingredientes: [linha('l1', 1, 'x', 'g', '1.500', 'g')] }));
    expect(erros[idCampoIngrediente('l1', 'quantidade')]).toBe(MSG_MILHAR_AMBIGUO);
  });

  it('perda acima de 99,99 é recusada', () => {
    const { erros } = validarReceita(camposTrufa({
      ingredientes: [{ ...linha('l1', 1, 'x', 'g', '10', 'g'), perda: '100' }],
    }));
    expect(erros[idCampoIngrediente('l1', 'perda')]).toBeDefined();
  });

  it('opção sem grupo ou sem nome gera erro; mesmo nome no mesmo grupo é repetido', () => {
    const { erros } = validarReceita(camposTrufa({
      opcoes: [
        opcao('o1', 'massa', 'Integral'),
        opcao('o2', 'massa', 'integral'),
        opcao('o3', '', 'Sem grupo'),
      ],
    }));
    expect(erros['opcao-o2-nome']).toBe(MSG_OPCAO_REPETIDA);
    expect(erros['opcao-o3-grupo']).toBeDefined();
    expect(erros['opcao-o1-nome']).toBeUndefined();
  });

  it('mesmo nome em grupos diferentes não é repetido', () => {
    const { erros, corpo } = validarReceita(camposTrufa({
      opcoes: [opcao('o1', 'massa', 'Limão'), opcao('o2', 'recheio', 'Limão')],
    }));
    expect(erros).toEqual({});
    expect(corpo?.opcoes).toHaveLength(2);
  });

  it('o primeiro erro é o campo que aparece primeiro na tela', () => {
    const { erros } = validarReceita(camposTrufa({ nome: '', markup: '' }));
    expect(primeiroErro(erros)).toBe('receita-nome');
    expect(Object.keys(erros)).toEqual(['receita-nome', 'receita-markup']);
    expect(primeiroErro({})).toBeNull();
  });
});

describe('validarReceita: unidade permitida pela família do insumo', () => {
  it('insumo de contagem (un) aceita só un', () => {
    const ovo = linha('l1', 3, 'Ovo', 'un', '2', 'kg');
    expect(validarReceita(camposTrufa({ ingredientes: [ovo] })).erros[idCampoIngrediente('l1', 'unidade')]).toBe(MSG_UNIDADE_INCOMPATIVEL);
    const ok = linha('l1', 3, 'Ovo', 'un', '2', 'un');
    expect(validarReceita(camposTrufa({ ingredientes: [ok] })).erros).toEqual({});
  });

  it('insumo de volume aceita ml e L', () => {
    const creme = linha('l1', 2, 'Leite', 'ml', '1', 'L');
    expect(validarReceita(camposTrufa({ ingredientes: [creme] })).erros).toEqual({});
  });

  it('linha sem unidade pede a escolha', () => {
    const semUnidade = linha('l1', 1, 'x', 'g', '10', '');
    expect(validarReceita(camposTrufa({ ingredientes: [semUnidade] })).erros[idCampoIngrediente('l1', 'unidade')]).toBeDefined();
  });
});
