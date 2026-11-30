import React from 'react';
import { IceCreamCone } from 'lucide-react';

interface Props {
  foto: string | null;
  nome: string;
  /** Lado em classes de tamanho do Tailwind. */
  tamanho?: string;
}

/** Foto do sabor em círculo com borda dourada; sem foto, um sorvete sobre fundo coral. */
const FotoSabor: React.FC<Props> = ({ foto, nome, tamanho = 'h-16 w-16' }) =>
  foto ? (
    <img src={foto} alt={`Foto de ${nome}`} className={`${tamanho} shrink-0 rounded-full border-2 border-dourado object-cover`} />
  ) : (
    <span
      aria-hidden="true"
      className={`${tamanho} flex shrink-0 items-center justify-center rounded-full border-2 border-dourado bg-coral-claro text-vinho`}
    >
      <IceCreamCone size={28} />
    </span>
  );

export default FotoSabor;
