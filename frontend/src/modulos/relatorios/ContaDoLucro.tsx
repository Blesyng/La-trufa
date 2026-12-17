import React from 'react';
import { Link } from 'react-router-dom';
import { reais } from '../custos/moeda';
import type { ContaLucro } from './api';

// "Para onde foi o dinheiro": a conta do lucro linha a linha. Só mostra o que o servidor calculou.

export const Linha: React.FC<{ rotulo: string; valor: string; ajuda?: string; forte?: boolean }> = ({ rotulo, valor, ajuda, forte }) => (
  <div className="flex items-baseline justify-between gap-3 py-2">
    <dt className={`min-w-0 text-sm ${forte ? 'font-extrabold text-titulo' : 'text-text-main'}`}>
      {rotulo}
      {ajuda && <span className="block text-xs font-normal text-text-muted">{ajuda}</span>}
    </dt>
    <dd className={`shrink-0 text-sm ${forte ? 'font-extrabold text-titulo' : 'font-bold text-text-main'}`}>{valor}</dd>
  </div>
);

const ContaDoLucro: React.FC<{ conta: ContaLucro }> = ({ conta: c }) => {
  const menos = (v: number) => (v > 0 ? `-${reais(v)}` : reais(v));
  const { avisos } = c;
  const semCusto = avisos.sabores_sem_custo.map((s) => s.nome).join(', ');
  return (
    <div className="space-y-3">
      <dl className="divide-y divide-border-subtle" data-testid="conta-do-lucro">
        <Linha forte rotulo="Faturamento" valor={reais(c.faturamento_centavos)} />
        <Linha rotulo="Ingredientes" valor={menos(c.ingredientes_centavos)} />
        <Linha rotulo="Embalagem" valor={menos(c.embalagem_centavos)} />
        <Linha rotulo="Mão de obra" ajuda="O seu trabalho no que foi vendido" valor={menos(c.mao_obra_centavos)} />
        <Linha rotulo="99Food" ajuda="Taxas e cupom" valor={menos(c.taxas_99_centavos)} />
        {c.mensalidade_99_centavos > 0 && <Linha rotulo="Mensalidade da 99" valor={menos(c.mensalidade_99_centavos)} />}
        <Linha rotulo="Cartão" valor={menos(c.taxa_cartao_centavos)} />
        <Linha rotulo="Entrega própria" valor={menos(c.entrega_propria_centavos)} />
        <Linha rotulo="Contas da casa" ajuda="Gás, energia, anúncios, outros" valor={menos(c.contas_centavos)} />
        <Linha rotulo="Utensílios" valor={menos(c.utensilios_centavos)} />
        <Linha rotulo="Perdas" ajuda="Ingredientes e embalagem" valor={menos(c.perdas_centavos)} />
        <Linha rotulo="Prêmios da fidelidade" ajuda="Custo médio de um dindin" valor={menos(c.premios_centavos)} />
        <Linha forte rotulo="Lucro da loja" valor={reais(c.lucro_centavos)} />
        <Linha forte rotulo="Quanto você ganhou" ajuda="Lucro da loja + sua mão de obra" valor={reais(c.ganho_dona_centavos)} />
      </dl>
      {(semCusto || avisos.gas_luz_estimado_centavos > 0 || avisos.vendas_estimadas > 0) && (
        <ul className="space-y-2 rounded-card border-2 border-dourado bg-creme-claro p-3 text-sm text-vinho-escuro" aria-label="Confira estes pontos">
          {semCusto && (
            <li>
              <strong>Lucro maior que o real:</strong> falta o custo de {semCusto}.{' '}
              <Link to="/sabores" className="font-bold underline">Preencher</Link>
            </li>
          )}
          {avisos.gas_luz_estimado_centavos > 0 && (
            <li>
              <strong>Nenhuma conta de gás, luz ou água lançada.</strong> Pelas receitas, seria perto de {reais(avisos.gas_luz_estimado_centavos)}.{' '}
              <Link to="/financeiro" className="font-bold underline">Lançar</Link>
            </li>
          )}
          {avisos.vendas_estimadas > 0 && (
            <li>
              {avisos.vendas_estimadas === 1 ? '1 venda usa' : `${avisos.vendas_estimadas} vendas usam`} as taxas e receitas de hoje, porque o
              sistema não tinha guardado as do dia.
            </li>
          )}
        </ul>
      )}
    </div>
  );
};

export default ContaDoLucro;
