import React, { useMemo, useRef, useState } from 'react';
import { CampoPilula } from '../../../componentes/marca';
import { filtrarSugestoesSabor } from '../sugestoesSabor';

interface PropsCampoSaborAutocomplete {
  id: string;
  rotulo: string;
  placeholder?: string;
  valor: string;
  onChange: (novoValor: string) => void;
  onSelecionarSugestao?: (sabor: string) => void;
  sugestoesExtras?: readonly string[];
  disabled?: boolean;
  erro?: string;
  ajuda?: React.ReactNode;
  rotuloChips?: string;
}

const EXTRAS_VAZIO: readonly string[] = [];

/** Campo de nome com autocomplete filtrável enquanto digita e chips rápidos amigáveis ao toque. */
const CampoSaborAutocomplete: React.FC<PropsCampoSaborAutocomplete> = ({
  id,
  rotulo,
  placeholder,
  valor,
  onChange,
  onSelecionarSugestao,
  sugestoesExtras = EXTRAS_VAZIO,
  disabled = false,
  erro,
  ajuda,
  rotuloChips = 'Sugestões rápidas:',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [aberto, setAberto] = useState(false);
  const [focado, setFocado] = useState(false);

  const valorLimpo = valor.trim();

  const sugestoesFiltradas = useMemo(() => {
    if (disabled || valorLimpo === '') return [];
    return filtrarSugestoesSabor(valor, sugestoesExtras, 6).filter((item) => item.trim() !== valorLimpo);
  }, [disabled, valor, valorLimpo, sugestoesExtras]);

  const chipsRapidos = useMemo(() => {
    if (disabled) return [];
    return filtrarSugestoesSabor('', sugestoesExtras, 6).filter((item) => item.trim() !== valorLimpo);
  }, [disabled, sugestoesExtras, valorLimpo]);

  const mostrarListaFiltrada = !disabled && aberto && valorLimpo !== '' && sugestoesFiltradas.length > 0;
  const mostrarChips = !disabled && !mostrarListaFiltrada && (valorLimpo === '' || focado) && chipsRapidos.length > 0;

  const selecionar = (sabor: string) => {
    onChange(sabor);
    onSelecionarSugestao?.(sabor);
    setAberto(false);
    setFocado(false);
  };

  const aoPerderFoco = (evento: React.FocusEvent<HTMLDivElement>) => {
    const proximo = evento.relatedTarget as Node | null;
    if (proximo && containerRef.current?.contains(proximo)) return;
    setAberto(false);
    setFocado(false);
  };

  return (
    <div ref={containerRef} onBlur={aoPerderFoco} className="space-y-2">
      <CampoPilula
        id={id}
        rotulo={rotulo}
        rotuloVisivel
        placeholder={placeholder}
        autoComplete="off"
        value={valor}
        disabled={disabled}
        erro={erro}
        ajuda={ajuda}
        aria-autocomplete="list"
        aria-expanded={mostrarListaFiltrada}
        onFocus={() => {
          setFocado(true);
          setAberto(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setAberto(false);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setAberto(true);
        }}
      />

      {mostrarListaFiltrada && (
        <div
          role="listbox"
          aria-label="Sugestões de sabor"
          className="overflow-hidden rounded-card border-2 border-coral-claro bg-surface shadow-marca"
        >
          {sugestoesFiltradas.map((sabor) => (
            <button
              key={sabor}
              type="button"
              role="option"
              aria-selected={false}
              onClick={() => selecionar(sabor)}
              className="flex min-h-11 w-full items-center justify-between border-b border-border-subtle px-4 py-2 text-left text-sm font-bold text-text-main last:border-b-0 hover:bg-background"
            >
              <span>{sabor}</span>
              <span className="text-xs font-semibold text-text-muted">Usar</span>
            </button>
          ))}
        </div>
      )}

      {mostrarChips && (
        <div className="space-y-1.5 px-1" role="region" aria-label="Sugestões rápidas de sabor">
          <p className="px-3 text-xs font-bold text-text-muted">{rotuloChips}</p>
          <div className="flex flex-wrap gap-2">
            {chipsRapidos.map((sabor) => (
              <button
                key={sabor}
                type="button"
                onClick={() => selecionar(sabor)}
                className="min-h-11 rounded-pilula border border-coral-claro bg-background px-3.5 py-2 text-xs font-extrabold text-titulo hover:border-vinho"
              >
                {sabor}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default CampoSaborAutocomplete;
