import React from 'react';
import { Minus, Plus, Snowflake } from 'lucide-react';
import {
  ajustarQuantidade,
  formatarReais,
  precoNoCanal,
  type Canal,
  type ProdutoVenda,
  type Quantidades,
} from './dominio';

interface GradeSaboresProps {
  produtos: ProdutoVenda[];
  quantidades: Quantidades;
  canal: Canal;
  onChange: (quantidades: Quantidades) => void;
}

/** Grade de sabores: um cartão por produto, com − / + grandes para usar com uma mão. */
const GradeSabores: React.FC<GradeSaboresProps> = ({ produtos, quantidades, canal, onChange }) => {
  const mudar = (produto: ProdutoVenda, delta: number) => {
    const nova = ajustarQuantidade(quantidades[produto.id] ?? 0, delta);
    onChange({ ...quantidades, [produto.id]: nova });
  };

  return (
    <ul className="grid grid-cols-2 gap-3" aria-label="Sabores">
      {produtos.map((produto) => {
        const qtd = quantidades[produto.id] ?? 0;
        return (
          <li
            key={produto.id}
            className={`flex flex-col gap-2 rounded-card border-2 bg-surface p-3 shadow-marca ${
              qtd > 0 ? 'border-vinho' : 'border-coral-claro'
            }`}
          >
            <div className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vinho font-marca text-lg text-dourado"
              >
                {produto.nome.trim().charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold leading-tight text-text-main">{produto.nome}</p>
                <p className="text-sm font-semibold text-titulo">{formatarReais(precoNoCanal(produto, canal))}</p>
                {typeof produto.saldo_unidades === 'number' && produto.saldo_unidades > 0 && (
                  <span
                    className="mt-1 inline-flex items-center rounded-pilula border border-border-subtle bg-background px-2 py-0.5 text-[11px] font-bold text-text-main"
                    aria-label={`${produto.saldo_unidades} unidades no freezer`}
                  >
                    <Snowflake size={11} aria-hidden="true" className="mr-1" />
                    {produto.saldo_unidades} un
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center justify-between rounded-pilula bg-creme-claro px-1">
              <button
                type="button"
                onClick={() => mudar(produto, -1)}
                disabled={qtd === 0}
                aria-label={`Tirar um ${produto.nome}`}
                className="flex h-12 w-12 items-center justify-center rounded-full text-titulo disabled:opacity-30"
              >
                <Minus aria-hidden="true" size={22} strokeWidth={3} />
              </button>
              <span aria-label={`Quantidade de ${produto.nome}`} className="min-w-8 text-center text-xl font-extrabold text-titulo">
                {qtd}
              </span>
              <button
                type="button"
                onClick={() => mudar(produto, 1)}
                aria-label={`Colocar um ${produto.nome}`}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-vinho text-white"
              >
                <Plus aria-hidden="true" size={22} strokeWidth={3} />
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
};

export default GradeSabores;
