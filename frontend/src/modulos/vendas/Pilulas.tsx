import React from 'react';

interface PilulasProps<T extends string> {
  rotulo: string;
  opcoes: { valor: T; rotulo: string }[];
  valor: T;
  onChange: (valor: T) => void;
}

/** Seletor em pílulas (uma escolha só): canal, forma de pagamento, sinal. Toque mínimo de 48 px. */
function Pilulas<T extends string>({ rotulo, opcoes, valor, onChange }: PilulasProps<T>): React.ReactElement {
  return (
    <div role="radiogroup" aria-label={rotulo} className="flex gap-2">
      {opcoes.map((opcao) => {
        const ativa = opcao.valor === valor;
        return (
          <button
            key={opcao.valor}
            type="button"
            role="radio"
            aria-checked={ativa}
            onClick={() => onChange(opcao.valor)}
            className={`min-h-12 flex-1 rounded-pilula border-2 px-2 text-sm leading-tight font-bold transition ${
              ativa ? 'border-vinho bg-vinho text-white shadow-marca' : 'border-coral-claro bg-surface text-titulo'
            }`}
          >
            {opcao.rotulo}
          </button>
        );
      })}
    </div>
  );
}

export default Pilulas;
