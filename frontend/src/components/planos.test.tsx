import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import PlanUpgradeModal from './PlanUpgradeModal';
import RecursoBloqueado from './RecursoBloqueado';
import { nomeDoRecurso, precoParaExibir, type PlanoResumo } from './recursosPlano';
import { formatCurrency } from '../utils/format';

const GRATIS: PlanoResumo = { codigo: 'gratis', nome: 'Grátis', preco_centavos: 0, limites: {}, recursos: ['receitas_ilimitadas'] };
const LOJA: PlanoResumo = { codigo: 'loja', nome: 'Loja', preco_centavos: 4990, limites: {}, recursos: ['loja_online', 'pdv'] };

const modalBase = {
  aberto: true,
  onFechar: () => undefined,
  planos: [GRATIS, LOJA],
  carregando: false,
  erro: false,
  onTentarNovamente: () => undefined,
  planoAtualCodigo: 'gratis',
  recursoSolicitado: null,
};

describe('preço e nomes de recurso', () => {
  it('preço vem de centavos: 4990 vira R$ 49,90 e zero vira Grátis, sem valor inventado', () => {
    expect(precoParaExibir(4990, formatCurrency).replace(/\s/g, " ")).toBe("R$ 49,90");
    expect(precoParaExibir(0, formatCurrency)).toBe('Grátis');
    expect(precoParaExibir(Number.NaN, formatCurrency)).toBe('Grátis');
  });

  it('recurso conhecido tem nome amigável e desconhecido cai em "este recurso"', () => {
    expect(nomeDoRecurso('pdv')).toBe('Ponto de venda (PDV)');
    expect(nomeDoRecurso('recurso_novo')).toBe('este recurso');
    expect(nomeDoRecurso(null)).toBe('este recurso');
  });
});

describe('RecursoBloqueado', () => {
  it('explica o recurso, cita o plano atual e chama onVerPlanos', () => {
    const aoVerPlanos = vi.fn();
    render(<RecursoBloqueado recurso="loja_online" planoAtual="Grátis" onVerPlanos={aoVerPlanos} />);
    expect(screen.getByRole('heading', { name: 'Loja online não está no seu plano' })).toBeInTheDocument();
    expect(screen.getByText('Grátis', { selector: 'strong' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver planos' }));
    expect(aoVerPlanos).toHaveBeenCalledTimes(1);
  });
});

describe('PlanUpgradeModal', () => {
  it('lista os planos com preço formatado e marca o plano atual', () => {
    render(<PlanUpgradeModal {...modalBase} />);
    const lista = screen.getByRole('list');
    expect(within(lista).getByRole('heading', { name: 'Loja' })).toBeInTheDocument();
    expect(within(lista).getByText(/49,90/)).toBeInTheDocument();
    expect(within(lista).getByText('Seu plano atual')).toBeInTheDocument();
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2);
  });

  it('com recurso pedido, diz se cada plano inclui o recurso', () => {
    render(<PlanUpgradeModal {...modalBase} recursoSolicitado="pdv" />);
    expect(screen.getByText(/Para usar ponto de venda \(pdv\)/i)).toBeInTheDocument();
    expect(screen.getByText('Não inclui este recurso.')).toBeInTheDocument();
    expect(screen.getByText('Inclui este recurso.')).toBeInTheDocument();
  });

  it('enquanto carrega, mostra o status e nenhum preço', () => {
    render(<PlanUpgradeModal {...modalBase} planos={[]} carregando />);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando os planos');
    expect(screen.queryByText(/49,90/)).not.toBeInTheDocument();
  });

  it('erro na lista mostra alerta e "Tentar de novo" chama o recarregamento', () => {
    const aoTentar = vi.fn();
    render(<PlanUpgradeModal {...modalBase} planos={[]} erro onTentarNovamente={aoTentar} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível carregar os planos');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(aoTentar).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/R\$/)).not.toBeInTheDocument();
  });

  it('sem planos devolvidos, mostra a mensagem de lista vazia (sem inventar planos)', () => {
    render(<PlanUpgradeModal {...modalBase} planos={[]} />);
    expect(screen.getByText('Nenhum plano disponível no momento.')).toBeInTheDocument();
  });
});
