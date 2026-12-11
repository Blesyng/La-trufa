import { useRef } from 'react';

interface CaixasCodigoProps {
  /** Valor atual (em maiúsculas; letras e números). */
  valor: string;
  /** Quantidade de caixas (padrão 4). */
  tamanho?: number;
  /** leitura = código grande e legível, só para mostrar; entrada = caixas digitáveis. */
  modo?: 'leitura' | 'entrada';
  /** Só no modo entrada: recebe o valor já limpo (A–Z, 0–9). */
  onChange?: (valor: string) => void;
  /** Só no modo entrada: chamado quando todas as caixas ficam preenchidas. */
  onCompleto?: (valor: string) => void;
  /** Modo entrada: foca a 1ª caixa ao montar (padrão: sim). */
  focoAutomatico?: boolean;
  /** Texto para leitor de tela. */
  rotulo?: string;
  desabilitado?: boolean;
  className?: string;
}

const limpar = (texto: string) => texto.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Caixas do código de compra (4 caracteres): grande e bonito para ler/anotar, ou digitável com foco automático. */
export default function CaixasCodigo({
  valor, tamanho = 4, modo = 'leitura', onChange, onCompleto, focoAutomatico = true, rotulo = 'Código da compra', desabilitado = false, className = '',
}: CaixasCodigoProps) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const caracteres = Array.from({ length: tamanho }, (_, i) => valor[i] ?? '');

  if (modo === 'leitura') {
    return (
      <div role="img" aria-label={`${rotulo}: ${valor.split('').join(' ')}`} className={`flex justify-center gap-2 ${className}`}>
        {caracteres.map((c, i) => (
          <span
            key={i}
            aria-hidden="true"
            className="flex h-20 w-16 items-center justify-center rounded-2xl border-2 border-dourado bg-creme-claro font-codigo text-4xl font-extrabold leading-none tracking-widest tabular-nums text-vinho shadow-marca"
          >
            {c}
          </span>
        ))}
      </div>
    );
  }

  const aplicar = (novo: string) => {
    const limpo = novo.slice(0, tamanho);
    onChange?.(limpo);
    if (limpo.length === tamanho) onCompleto?.(limpo);
  };

  const aoDigitar = (indice: number, texto: string) => {
    const novos = limpar(texto);
    const lista = caracteres.slice();
    if (novos === '') {
      lista[indice] = '';
      aplicar(lista.join('').replace(/\s/g, ''));
      return;
    }
    // Cola ou digita: espalha a partir da caixa atual.
    novos.split('').forEach((c, k) => {
      if (indice + k < tamanho) lista[indice + k] = c;
    });
    aplicar(lista.join(''));
    refs.current[Math.min(indice + novos.length, tamanho - 1)]?.focus();
  };

  const aoTeclar = (indice: number, tecla: string) => {
    if (tecla === 'Backspace' && !caracteres[indice] && indice > 0) refs.current[indice - 1]?.focus();
    if (tecla === 'ArrowLeft' && indice > 0) refs.current[indice - 1]?.focus();
    if (tecla === 'ArrowRight' && indice < tamanho - 1) refs.current[indice + 1]?.focus();
  };

  return (
    <div role="group" aria-label={rotulo} className={`flex justify-center gap-2 ${className}`}>
      {caracteres.map((c, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={c}
          onChange={(e) => aoDigitar(i, e.target.value)}
          onKeyDown={(e) => aoTeclar(i, e.key)}
          onFocus={(e) => e.currentTarget.select()}
          autoFocus={focoAutomatico && i === 0}
          disabled={desabilitado}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={tamanho}
          aria-label={`${rotulo}, caractere ${i + 1} de ${tamanho}`}
          className="h-16 w-14 rounded-2xl border-2 border-coral-claro bg-surface text-center font-codigo text-3xl font-extrabold uppercase tracking-widest tabular-nums text-titulo shadow-marca focus:border-vinho"
        />
      ))}
    </div>
  );
}
