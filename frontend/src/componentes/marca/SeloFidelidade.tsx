import { Check } from 'lucide-react';

interface SeloFidelidadeProps {
  /** cheio = compra validada (✓ dourado); vazio = ainda falta; numero = o selo final com o número do prêmio. */
  estado: 'cheio' | 'vazio' | 'numero';
  /** Usado quando estado = 'numero'. */
  numero?: number;
  /** Diâmetro em px (padrão 44). */
  tamanho?: number;
  className?: string;
}

/** Selo do cartão fidelidade: círculo vinho com aro e ✓ dourados, ou vazio com contorno dourado. */
export default function SeloFidelidade({ estado, numero, tamanho = 44, className = '' }: SeloFidelidadeProps) {
  const base = 'inline-flex shrink-0 items-center justify-center rounded-full border-[3px] border-dourado font-bold';
  const rotulo = estado === 'cheio' ? 'Compra validada' : estado === 'numero' ? `Selo ${numero ?? ''}`.trim() : 'Compra pendente';
  return (
    <span
      role="img"
      aria-label={rotulo}
      style={{ width: tamanho, height: tamanho }}
      className={`${base} ${estado === 'cheio' ? 'bg-vinho text-dourado shadow-marca' : 'bg-creme-claro text-vinho'} ${className}`}
    >
      {estado === 'cheio' && <Check aria-hidden="true" size={tamanho * 0.5} strokeWidth={4} />}
      {estado === 'numero' && <span aria-hidden="true" style={{ fontSize: tamanho * 0.4 }}>{numero}</span>}
    </span>
  );
}
