import { forcaSenha } from '../validacao';

// Barras de força da senha. A força vai em TEXTO (não só nas cores das barras),
// e o texto é lido por leitor de tela quando muda.
export default function IndicadorForca({ senha }: { senha: string }) {
  const { nivel, rotulo } = forcaSenha(senha);
  if (nivel === 0) return null;

  return (
    <div className="space-y-1.5" aria-live="polite">
      <div className="flex gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((posicao) => (
          <span
            key={posicao}
            className={`h-1.5 flex-1 rounded-full ${posicao <= nivel ? 'bg-primary' : 'bg-border-subtle'}`}
          />
        ))}
      </div>
      <p className="text-xs font-semibold text-text-main">Força da senha: {rotulo}</p>
    </div>
  );
}
