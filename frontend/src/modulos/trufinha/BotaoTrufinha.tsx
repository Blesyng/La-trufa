import React from 'react';
import { Sparkles } from 'lucide-react';
import { useTrufinha } from './contexto';

/** Botão redondo flutuante. Fica acima da barra inferior no celular. */
export const BotaoTrufinha: React.FC = () => {
  const { aberto, abrir } = useTrufinha();
  if (aberto) return null;
  return (
    <button
      type="button"
      aria-label="Abrir a Trufinha, assistente"
      onClick={abrir}
      className="trufinha-botao fixed right-3 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-40 flex h-14 min-w-14 flex-col items-center justify-center rounded-full border-2 border-dourado bg-vinho px-2 text-creme shadow-marca lg:bottom-6 lg:right-6"
    >
      <Sparkles size={20} aria-hidden="true" className="text-dourado" />
      <span className="font-marca text-[0.7rem] leading-none">Trufinha</span>
    </button>
  );
};
