import { describe, expect, it } from 'vitest';
import { House, Package, Users, UserRound, ShoppingCart } from 'lucide-react';
import { agruparPorGrupo, dividirBarraInferior, itensDeMenu } from './menu';
import { nomeCompleto, papelDoPerfil, nomeDaLoja, primeiroNome, emailDoPerfil } from './perfil';
import type { RotaModulo } from '../tipos';

const elemento = {} as unknown as RotaModulo['elemento'];

const rotas: RotaModulo[] = [
  { caminho: '/conta', elemento, menu: { rotulo: 'Minha conta', icone: UserRound, grupo: 'conta', ordem: 2 } },
  { caminho: '/vendas', elemento, menu: { rotulo: 'Vendas', icone: ShoppingCart, grupo: 'vendas', ordem: 1 }, recurso: 'pdv' },
  { caminho: '/', elemento, menu: { rotulo: 'Início', icone: House, grupo: 'principal', ordem: 0 } },
  { caminho: '/equipe', elemento, papeis: ['owner', 'manager'], menu: { rotulo: 'Equipe', icone: Users, grupo: 'conta', ordem: 1 } },
  { caminho: '/insumos', elemento, menu: { rotulo: 'Insumos', icone: Package, grupo: 'producao', ordem: 1 } },
  { caminho: '/insumos/:id', elemento },
];

describe('itensDeMenu', () => {
  it('ordena por grupo (principal, producao, vendas, conta) e depois por ordem', () => {
    expect(itensDeMenu(rotas, 'owner').map((i) => i.caminho)).toEqual([
      '/',
      '/insumos',
      '/vendas',
      '/conta',
    ]);
  });

  it('item de rota com papel insuficiente não aparece no menu', () => {
    const caminhos = itensDeMenu(rotas, 'staff').map((i) => i.caminho);
    expect(caminhos).not.toContain('/equipe');
    expect(caminhos).toContain('/conta');
  });

  it('sem papel conhecido, rotas restritas somem e as livres continuam', () => {
    const caminhos = itensDeMenu(rotas, null).map((i) => i.caminho);
    expect(caminhos).not.toContain('/equipe');
    expect(caminhos).toEqual(expect.arrayContaining(['/', '/conta']));
  });

  it('rota sem menu nunca entra, mesmo com parâmetro', () => {
    expect(itensDeMenu(rotas, 'owner').map((i) => i.caminho)).not.toContain('/insumos/:id');
  });

  it('o recurso do plano fica anotado no item (o item continua visível)', () => {
    const vendas = itensDeMenu(rotas, 'owner').find((i) => i.caminho === '/vendas');
    expect(vendas?.recurso).toBe('pdv');
  });
});

describe('itens escondidos na v1.2', () => {
  it('Equipe e Loja continuam como rota, mas nunca entram no menu (nem para o dono)', () => {
    const comLoja: RotaModulo[] = [
      ...rotas,
      { caminho: '/loja', elemento, menu: { rotulo: 'Loja', icone: ShoppingCart, grupo: 'vendas', ordem: 9 } },
    ];
    const caminhos = itensDeMenu(comLoja, 'owner').map((i) => i.caminho);
    expect(caminhos).not.toContain('/equipe');
    expect(caminhos).not.toContain('/loja');
  });
});

describe('dividirBarraInferior', () => {
  const com = (...c: string[]): RotaModulo[] =>
    c.map((caminho) => ({ caminho, elemento, menu: { rotulo: caminho, icone: House, grupo: 'principal', ordem: 0 } }));

  const rotasCompletas: RotaModulo[] = [
    { caminho: '/receitas', elemento, menu: { rotulo: 'Receitas', icone: House, grupo: 'producao', ordem: 2 } },
    { caminho: '/', elemento, menu: { rotulo: 'Início', icone: House, grupo: 'principal', ordem: 0 } },
    { caminho: '/vender', elemento, menu: { rotulo: 'Vender', icone: ShoppingCart, grupo: 'vendas', ordem: 1 } },
    { caminho: '/fidelidade-painel', elemento, menu: { rotulo: 'Fidelidade', icone: House, grupo: 'vendas', ordem: 2 } },
    {
      caminho: '/financeiro',
      elemento,
      papeis: ['owner', 'manager'],
      menu: { rotulo: 'Financeiro', icone: House, grupo: 'vendas', ordem: 50 },
    },
    { caminho: '/conta', elemento, menu: { rotulo: 'Minha conta', icone: UserRound, grupo: 'conta', ordem: 2 } },
  ];

  it('para owner e manager, barra segue [Início, Financeiro, Fidelidade, Receitas] e /vender vai para Mais', () => {
    for (const papel of ['owner', 'manager'] as const) {
      const { barra, mais } = dividirBarraInferior(itensDeMenu(rotasCompletas, papel));
      expect(barra.map((b) => b.rotulo)).toEqual(['Início', 'Financeiro', 'Fidelidade', 'Receitas']);
      expect(barra.map((b) => b.caminho)).toEqual(['/', '/financeiro', '/fidelidade-painel', '/receitas']);
      expect(mais.map((m) => m.caminho)).toContain('/vender');
      expect(mais.map((m) => m.caminho)).toContain('/conta');
    }
  });

  it('para staff, Financeiro some da barra (papel restrito) e /vender continua na folha Mais', () => {
    const { barra, mais } = dividirBarraInferior(itensDeMenu(rotasCompletas, 'staff'));
    expect(barra.map((b) => b.rotulo)).toEqual(['Início', 'Fidelidade', 'Receitas']);
    expect(barra.map((b) => b.caminho)).toEqual(['/', '/fidelidade-painel', '/receitas']);
    expect(mais.map((m) => m.caminho)).not.toContain('/financeiro');
    expect(mais.map((m) => m.caminho)).toContain('/vender');
  });

  it('só entram na barra os slots cuja rota existe, mantendo o resto em Mais', () => {
    const { barra, mais } = dividirBarraInferior(itensDeMenu(com('/receitas', '/', '/insumos', '/fidelidade-painel', '/conta'), 'owner'));
    expect(barra.map((b) => b.caminho)).toEqual(['/', '/fidelidade-painel', '/receitas']);
    expect(mais.map((m) => m.caminho).sort()).toEqual(['/conta', '/insumos']);
  });
});

describe('agruparPorGrupo', () => {
  it('mantém a ordem dos grupos e omite grupos vazios', () => {
    const blocos = agruparPorGrupo(itensDeMenu(rotas, 'owner'));
    expect(blocos.map((b) => b.rotulo)).toEqual(['Principal', 'Produção', 'Vendas', 'Conta']);
    expect(blocos.find((b) => b.grupo === 'conta')?.itens.map((i) => i.rotulo)).toEqual(['Minha conta']);
  });
});

describe('leitura do perfil da sessão', () => {
  const perfil = { id: 1, nome: 'Ana Souza', email: 'ana@loja.exemplo', papel: 'owner', organization: { nome: 'Doces da Ana' } };

  it('lê papel, nome da loja e primeiro nome', () => {
    expect(papelDoPerfil(perfil)).toBe('owner');
    expect(nomeDaLoja(perfil)).toBe('Doces da Ana');
    expect(primeiroNome(perfil)).toBe('Ana');
    expect(nomeCompleto(perfil)).toBe('Ana Souza');
    expect(emailDoPerfil(perfil)).toBe('ana@loja.exemplo');
  });

  it('papel desconhecido ou ausente vira null, e os textos têm reserva', () => {
    expect(papelDoPerfil({ papel: 'admin' })).toBeNull();
    expect(papelDoPerfil(null)).toBeNull();
    expect(nomeDaLoja({ organization: 'texto' })).toBeNull();
    expect(primeiroNome(null)).toBe('por aqui');
    expect(emailDoPerfil({})).toBe('Sem e-mail cadastrado');
  });
});
