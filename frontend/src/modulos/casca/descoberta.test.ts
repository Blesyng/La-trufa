import { describe, expect, it, vi } from 'vitest';
import { House } from 'lucide-react';
import { montarRotas, nomeDoModulo, validarRota } from './descoberta';
import { ROTAS_DESCOBERTAS } from './rotasDescobertas';
import type { RotaModulo } from '../tipos';

// Componente falso preguiçoso: o que importa é que `elemento` exista.
const elementoFalso = { $$typeof: Symbol.for('react.lazy') } as unknown as RotaModulo['elemento'];
const rotaValida = (caminho: string, extras: Partial<RotaModulo> = {}): RotaModulo => ({
  caminho,
  elemento: elementoFalso,
  ...extras,
});

const opcoes = (emDev = true) => {
  const aviso = vi.fn();
  return { opcoes: { emDev, aviso }, aviso };
};

describe('descoberta de rotas', () => {
  it('um módulo válido aparece na lista, com a rota e o menu', () => {
    const { opcoes: o } = opcoes();
    const rotas = montarRotas(
      {
        '../insumos/rotas.tsx': {
          rotas: [rotaValida('/insumos', { menu: { rotulo: 'Insumos', icone: House, grupo: 'producao', ordem: 1 } })],
        },
      },
      o
    );
    expect(rotas.map((r) => r.caminho)).toEqual(['/insumos']);
    expect(rotas[0].menu?.rotulo).toBe('Insumos');
  });

  it('módulo sem a lista "rotas" é ignorado com aviso e não quebra os outros', () => {
    const { opcoes: o, aviso } = opcoes();
    const rotas = montarRotas(
      {
        '../quebrado/rotas.tsx': { rotas: 'não é lista' },
        '../receitas/rotas.tsx': { rotas: [rotaValida('/receitas')] },
      },
      o
    );
    expect(rotas.map((r) => r.caminho)).toEqual(['/receitas']);
    expect(aviso).toHaveBeenCalledWith(expect.stringContaining('"quebrado"'));
  });

  it('rota com caminho que não começa com barra é ignorada com aviso', () => {
    const { opcoes: o, aviso } = opcoes();
    const rotas = montarRotas({ '../x/rotas.tsx': { rotas: [rotaValida('sem-barra'), rotaValida('/ok')] } }, o);
    expect(rotas.map((r) => r.caminho)).toEqual(['/ok']);
    expect(aviso).toHaveBeenCalledWith(expect.stringContaining('caminho inválido'));
  });

  it('rota sem elemento é ignorada', () => {
    const { opcoes: o, aviso } = opcoes();
    const semElemento = { caminho: '/vazia' } as unknown as RotaModulo;
    const rotas = montarRotas({ '../x/rotas.tsx': { rotas: [semElemento] } }, o);
    expect(rotas).toEqual([]);
    expect(aviso).toHaveBeenCalledWith(expect.stringContaining('não tem elemento'));
  });

  it('papel desconhecido em "papeis" torna a rota inválida', () => {
    const verificada = validarRota({
      caminho: '/x',
      elemento: elementoFalso,
      papeis: ['admin'],
    });
    expect(verificada.ok).toBe(false);
  });

  it('menu inválido não derruba a rota: ela continua, sem menu, com aviso', () => {
    const { opcoes: o, aviso } = opcoes();
    const rotas = montarRotas(
      {
        '../x/rotas.tsx': {
          rotas: [rotaValida('/x', { menu: { rotulo: 'X', icone: House, grupo: 'inexistente', ordem: 1 } as unknown as RotaModulo['menu'] })],
        },
      },
      o
    );
    expect(rotas).toHaveLength(1);
    expect(rotas[0].menu).toBeUndefined();
    expect(aviso).toHaveBeenCalledWith(expect.stringContaining('menu inválido'));
  });

  it('caminho duplicado em desenvolvimento lança erro claro com as duas origens', () => {
    const { opcoes: o } = opcoes(true);
    expect(() =>
      montarRotas(
        {
          '../insumos/rotas.tsx': { rotas: [rotaValida('/recurso')] },
          '../receitas/rotas.tsx': { rotas: [rotaValida('/recurso')] },
        },
        o
      )
    ).toThrow(/Caminho duplicado "\/recurso".*"insumos".*"receitas"/);
  });

  it('caminho duplicado em produção mantém a primeira rota e avisa', () => {
    const { opcoes: o, aviso } = opcoes(false);
    const rotas = montarRotas(
      {
        '../insumos/rotas.tsx': { rotas: [rotaValida('/recurso', { recurso: 'pdv' })] },
        '../receitas/rotas.tsx': { rotas: [rotaValida('/recurso')] },
      },
      o
    );
    expect(rotas).toHaveLength(1);
    expect(rotas[0].recurso).toBe('pdv');
    expect(aviso).toHaveBeenCalledWith(expect.stringContaining('Mantida a primeira'));
  });

  it('a ordem de origem é estável: módulos são lidos pelo nome do arquivo', () => {
    const { opcoes: o } = opcoes();
    const rotas = montarRotas(
      {
        '../zeta/rotas.tsx': { rotas: [rotaValida('/zeta')] },
        '../alfa/rotas.tsx': { rotas: [rotaValida('/alfa')] },
      },
      o
    );
    expect(rotas.map((r) => r.caminho)).toEqual(['/alfa', '/zeta']);
  });

  it('nomeDoModulo tira o nome da pasta do caminho do arquivo', () => {
    expect(nomeDoModulo('../entrada/rotas.tsx')).toBe('entrada');
  });

  it('a descoberta real (import.meta.glob) encontra as rotas da casca', () => {
    const caminhos = ROTAS_DESCOBERTAS.map((r) => r.caminho);
    expect(caminhos).toEqual(expect.arrayContaining(['/', '/conta', '/equipe']));
    expect(new Set(caminhos).size).toBe(caminhos.length);
  });
});
