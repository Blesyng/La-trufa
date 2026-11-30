import { useState, type ReactNode } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { CampoPilula } from '../../../componentes/marca';

interface CampoSenhaProps {
  id: string;
  rotulo: string;
  value: string;
  onChange: (valor: string) => void;
  autoComplete: 'current-password' | 'new-password';
  erro?: string;
  ajuda?: ReactNode;
}

// Senha com botão de mostrar/ocultar dentro da pílula. O botão tem 44 px de alvo de toque e
// texto acessível. O valor só fica no estado do formulário (nunca em storage).
export default function CampoSenha({ id, rotulo, value, onChange, autoComplete, erro, ajuda }: CampoSenhaProps) {
  const [visivel, setVisivel] = useState(false);

  return (
    <CampoPilula
      id={id}
      rotulo={rotulo}
      placeholder={rotulo}
      icone={<Lock size={20} />}
      type={visivel ? 'text' : 'password'}
      value={value}
      onChange={(evento) => onChange(evento.target.value)}
      autoComplete={autoComplete}
      autoCapitalize="none"
      spellCheck={false}
      erro={erro}
      ajuda={ajuda}
      direita={
        <button
          type="button"
          onClick={() => setVisivel((atual) => !atual)}
          aria-label={visivel ? 'Ocultar senha' : 'Mostrar senha'}
          aria-controls={id}
          className="-mr-2 flex min-h-11 min-w-11 items-center justify-center rounded-pilula text-titulo"
        >
          {visivel ? <EyeOff aria-hidden="true" size={20} /> : <Eye aria-hidden="true" size={20} />}
        </button>
      }
    />
  );
}
