import type { InputHTMLAttributes, ReactNode } from 'react';
import { CampoPilula } from '../../../componentes/marca';

export interface CampoTextoProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id: string;
  rotulo: string;
  erro?: string;
  ajuda?: ReactNode;
  /** Ícone à esquerda da pílula. */
  icone?: ReactNode;
}

// Campo em pílula com ícone (estilo do mockup do cartão fidelidade). O rótulo existe para o
// leitor de tela (htmlFor) e aparece também como texto de apoio (placeholder). O erro aparece em
// texto logo abaixo, com ícone e role="alert": o erro nunca depende só da cor.
export default function CampoTexto({ placeholder, ...resto }: CampoTextoProps) {
  return <CampoPilula placeholder={placeholder ?? resto.rotulo} {...resto} />;
}
