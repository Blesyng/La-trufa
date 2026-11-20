import React from 'react';
import { mascararPreco, normalizarDigitosPreco } from '../../../utils/entradaNumerica';

// Campos do formulário de receita. Todo campo tem rótulo visível associado (label/htmlFor),
// ajuda ligada por aria-describedby e erro em texto junto do campo (role="alert").

export const CLASSE_CAMPO =
  'w-full min-h-11 px-4 rounded-button border border-border-subtle bg-background text-text-main disabled:opacity-70';
export const CLASSE_ROTULO = 'block text-sm font-bold text-text-main';
export const CLASSE_AJUDA = 'text-xs text-text-muted';
export const CLASSE_ERRO = 'text-sm font-bold text-danger';

interface PropsCampo {
  id: string;
  rotulo: string;
  valor: string;
  onChange: (valor: string) => void;
  erro?: string;
  ajuda?: string;
  inputMode?: 'text' | 'numeric' | 'decimal';
  desabilitado?: boolean;
}

/** Texto digitado, sem máscara. Usado para nome, horas, minutos e percentuais. */
export const CampoTexto: React.FC<PropsCampo> = ({
  id,
  rotulo,
  valor,
  onChange,
  erro,
  ajuda,
  inputMode = 'text',
  desabilitado = false,
}) => {
  const idAjuda = `${id}-ajuda`;
  const idErro = `${id}-erro`;
  const descricao = [ajuda ? idAjuda : null, erro ? idErro : null].filter(Boolean).join(' ');
  return (
    <div className="space-y-1 min-w-0">
      <label htmlFor={id} className={CLASSE_ROTULO}>{rotulo}</label>
      <input
        id={id}
        type="text"
        inputMode={inputMode}
        autoComplete="off"
        value={valor}
        disabled={desabilitado}
        onChange={(evento) => onChange(evento.target.value)}
        aria-invalid={erro ? true : undefined}
        aria-describedby={descricao || undefined}
        className={CLASSE_CAMPO}
      />
      {ajuda && <p id={idAjuda} className={CLASSE_AJUDA}>{ajuda}</p>}
      {erro && <p id={idErro} role="alert" className={CLASSE_ERRO}>{erro}</p>}
    </div>
  );
};

/** Valor em reais digitado como máscara de centavos: '1250' vira 'R$ 12,50' no campo, sem o 'R$'. */
export const CampoReais: React.FC<Omit<PropsCampo, 'valor' | 'onChange'> & {
  digitos: string;
  onDigitos: (digitos: string) => void;
}> = ({ digitos, onDigitos, ...resto }) => (
  <CampoTexto
    {...resto}
    inputMode="decimal"
    valor={mascararPreco(digitos)}
    onChange={(texto) => onDigitos(normalizarDigitosPreco(texto))}
  />
);

interface PropsSelect {
  id: string;
  rotulo: string;
  valor: string;
  onChange: (valor: string) => void;
  opcoes: { valor: string; rotulo: string; desabilitada?: boolean }[];
  erro?: string;
  ajuda?: string;
  desabilitado?: boolean;
}

export const CampoSelect: React.FC<PropsSelect> = ({ id, rotulo, valor, onChange, opcoes, erro, ajuda, desabilitado = false }) => {
  const idAjuda = `${id}-ajuda`;
  const idErro = `${id}-erro`;
  const descricao = [ajuda ? idAjuda : null, erro ? idErro : null].filter(Boolean).join(' ');
  return (
    <div className="space-y-1 min-w-0">
      <label htmlFor={id} className={CLASSE_ROTULO}>{rotulo}</label>
      <select
        id={id}
        value={valor}
        disabled={desabilitado}
        onChange={(evento) => onChange(evento.target.value)}
        aria-invalid={erro ? true : undefined}
        aria-describedby={descricao || undefined}
        className={CLASSE_CAMPO}
      >
        {opcoes.map((opcao) => (
          <option key={opcao.valor} value={opcao.valor} disabled={opcao.desabilitada}>
            {opcao.rotulo}
          </option>
        ))}
      </select>
      {ajuda && <p id={idAjuda} className={CLASSE_AJUDA}>{ajuda}</p>}
      {erro && <p id={idErro} role="alert" className={CLASSE_ERRO}>{erro}</p>}
    </div>
  );
};
