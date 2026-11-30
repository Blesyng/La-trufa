import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle, Info } from 'lucide-react';

export type TipoAviso = 'erro' | 'sucesso' | 'info';

interface AvisoProps {
  tipo: TipoAviso;
  children: ReactNode;
}

// Mensagem do formulário inteira. Erro usa role="alert" (lido na hora) e sucesso ou
// informação usam role="status". Cada tipo tem ícone e texto, não só cor.
export default function Aviso({ tipo, children }: AvisoProps) {
  const estilos: Record<TipoAviso, string> = {
    erro: 'bg-coral text-tinta',
    sucesso: 'bg-vinho text-white',
    info: 'bg-surface text-text-main border-2 border-coral-claro',
  };
  const Icone = tipo === 'erro' ? AlertCircle : tipo === 'sucesso' ? CheckCircle : Info;

  return (
    <div
      role={tipo === 'erro' ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-card p-4 text-sm font-semibold ${estilos[tipo]}`}
    >
      <Icone aria-hidden="true" size={20} className="mt-0.5 shrink-0" />
      <div className="min-w-0 space-y-1">{children}</div>
    </div>
  );
}
