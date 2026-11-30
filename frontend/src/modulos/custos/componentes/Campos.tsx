import React from 'react';
import { CampoPilula } from '../../../componentes/marca';
import { mascararPreco, normalizarDigitosPreco } from '../../../utils/entradaNumerica';

// Campos em pílula para dinheiro (máscara de centavos) e percentual (texto com vírgula).

interface PropsDinheiro {
  id: string;
  rotulo: string;
  centavos: number;
  onChange: (centavos: number) => void;
  ajuda?: React.ReactNode;
  erro?: string;
  disabled?: boolean;
}

/** Dinheiro: o usuário digita só números (1250 vira 12,50). O valor sobe em centavos inteiros. */
export const CampoDinheiro: React.FC<PropsDinheiro> = ({ id, rotulo, centavos, onChange, ajuda, erro, disabled }) => (
  <CampoPilula
    id={id}
    rotulo={rotulo}
    rotuloVisivel
    icone={<span className="text-sm font-extrabold">R$</span>}
    inputMode="numeric"
    autoComplete="off"
    value={mascararPreco(String(centavos))}
    disabled={disabled}
    ajuda={
      <>
        {ajuda && <span className="block">{ajuda}</span>}
        <span className="block">Digite só os números: 1250 vira 12,50.</span>
      </>
    }
    erro={erro}
    onChange={(e) => {
      const digitos = normalizarDigitosPreco(e.target.value);
      onChange(digitos === '' ? 0 : Number(digitos));
    }}
  />
);

interface PropsPercentual {
  id: string;
  rotulo: string;
  texto: string;
  onChange: (texto: string) => void;
  ajuda?: React.ReactNode;
  erro?: string;
  disabled?: boolean;
}

/** Percentual: aceita vírgula ou ponto, até 2 casas. O texto é convertido em pontos-base ao salvar. */
export const CampoPercentual: React.FC<PropsPercentual> = ({ id, rotulo, texto, onChange, ajuda, erro, disabled }) => (
  <CampoPilula
    id={id}
    rotulo={rotulo}
    rotuloVisivel
    icone={<span className="text-sm font-extrabold">%</span>}
    inputMode="decimal"
    autoComplete="off"
    value={texto}
    disabled={disabled}
    ajuda={ajuda}
    erro={erro}
    onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, '').slice(0, 6))}
  />
);
