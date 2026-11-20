import { useState, type ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import CampoTexto from './CampoTexto';

interface CampoSenhaProps {
  id: string;
  rotulo: string;
  value: string;
  onChange: (valor: string) => void;
  autoComplete: 'current-password' | 'new-password';
  erro?: string;
  ajuda?: ReactNode;
}

// Senha com botão de mostrar/ocultar. O botão tem 44 px de alvo de toque e texto
// visível. O valor só fica no estado do formulário (nunca em storage).
export default function CampoSenha({ id, rotulo, value, onChange, autoComplete, erro, ajuda }: CampoSenhaProps) {
  const [visivel, setVisivel] = useState(false);

  return (
    <div className="relative">
      <CampoTexto
        id={id}
        rotulo={rotulo}
        type={visivel ? 'text' : 'password'}
        value={value}
        onChange={(evento) => onChange(evento.target.value)}
        autoComplete={autoComplete}
        autoCapitalize="none"
        spellCheck={false}
        erro={erro}
        ajuda={ajuda}
        className="pr-28"
      />
      <button
        type="button"
        onClick={() => setVisivel((atual) => !atual)}
        aria-label={visivel ? 'Ocultar senha' : 'Mostrar senha'}
        aria-controls={id}
        className="absolute right-1 top-[1.75rem] flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-button px-3 text-sm font-bold text-primary"
      >
        {visivel ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
        <span aria-hidden="true">{visivel ? 'Ocultar' : 'Mostrar'}</span>
      </button>
    </div>
  );
}
