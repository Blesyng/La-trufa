import React, { useMemo, useState } from 'react';
import { ShoppingBasket } from 'lucide-react';
import { CartaoMarca, TituloMarca } from '../../../componentes/marca';
import type { ReceitaDetalhe } from '../../receitas/api';
import { MULTIPLICADORES, listaDeCompras, rendimentoEscalonado, type DespensaTamanho } from '../calculos';
import { reais } from '../moeda';

// Escalonar produção (×1 ×2 ×3 ×5 ×10, ou outro número) com a lista de compras do lote.

interface Props {
  receita: ReceitaDetalhe;
  despensa: readonly DespensaTamanho[];
}

const Escalonar: React.FC<Props> = ({ receita, despensa }) => {
  const [multiplicador, setMultiplicador] = useState(1);
  const [outro, setOutro] = useState('');

  const linhas = useMemo(() => listaDeCompras(receita, despensa, multiplicador), [receita, despensa, multiplicador]);
  const totalCentavos = linhas.reduce((soma, l) => soma + l.custoCentavos, 0);

  return (
    <CartaoMarca aria-labelledby="ficha-escalonar" className="space-y-4">
      <TituloMarca como="h2" tamanho="md" id="ficha-escalonar">Escalonar a produção</TituloMarca>
      <div role="group" aria-label="Quantas vezes a receita" className="flex flex-wrap gap-2">
        {MULTIPLICADORES.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={multiplicador === m && outro === ''}
            onClick={() => {
              setMultiplicador(m);
              setOutro('');
            }}
            className={`min-h-12 min-w-14 rounded-pilula border-2 px-4 text-sm font-extrabold ${
              multiplicador === m && outro === '' ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-text-main'
            }`}
          >
            ×{m}
          </button>
        ))}
        <input
          type="text"
          inputMode="numeric"
          aria-label="Outro multiplicador"
          placeholder="Outro"
          value={outro}
          onChange={(e) => {
            const digitos = e.target.value.replace(/\D/g, '').slice(0, 3);
            setOutro(digitos);
            const n = Number(digitos);
            if (n >= 1) setMultiplicador(n);
          }}
          className="min-h-12 w-24 rounded-pilula border-2 border-coral-claro bg-surface px-4 text-center text-sm font-bold text-text-main outline-none focus:border-vinho"
        />
      </div>

      <h3 className="flex items-center gap-2 text-base font-extrabold text-text-main">
        <ShoppingBasket size={20} aria-hidden="true" className="text-titulo" />
        Lista de compras para {rendimentoEscalonado(receita, multiplicador)} itens
      </h3>
      {linhas.length === 0 ? (
        <p className="text-sm text-text-muted">A receita ainda não tem ingredientes.</p>
      ) : (
        <ul className="divide-y divide-border-subtle rounded-card bg-creme-claro px-3 text-vinho-escuro">
          {linhas.map((l) => (
            <li key={`${l.tipo}-${l.nome}`} className="flex items-start justify-between gap-3 py-2 text-sm">
              <span className="min-w-0">
                <strong className="break-words">{l.nome}</strong>
                {l.embalagens !== null && l.tamanhoEmbalagem && (
                  <span className="block text-xs">
                    comprar {l.embalagens} {l.embalagens === 1 ? 'embalagem' : 'embalagens'} de {l.tamanhoEmbalagem}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-right font-bold">
                {l.quantidade}
                <span className="block text-xs font-semibold">{reais(l.custoCentavos)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="flex items-center justify-between rounded-pilula bg-vinho px-5 py-3 text-sm font-bold text-white">
        <span>Custo do lote</span>
        <span className="font-marca text-xl">{reais(totalCentavos)}</span>
      </p>
    </CartaoMarca>
  );
};

export default Escalonar;
