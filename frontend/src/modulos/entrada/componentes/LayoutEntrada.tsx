import { useEffect, type ReactNode } from 'react';
import { Cake } from 'lucide-react';
import { TEXTOS } from '../textos';

interface LayoutEntradaProps {
  titulo: string;
  subtitulo?: string;
  children: ReactNode;
  rodape?: ReactNode;
}

// Cartão centralizado das telas de entrada. Usa só tokens do tema, então claro e
// escuro funcionam sem código extra. Largura do cartão acompanha a tela (360 px
// de largura útil com margem de 16 px dos dois lados).
export default function LayoutEntrada({ titulo, subtitulo, children, rodape }: LayoutEntradaProps) {
  useEffect(() => {
    document.title = `${titulo} · ${TEXTOS.marca}`;
  }, [titulo]);

  return (
    <main className="min-h-screen bg-background text-text-main flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-md min-w-0">
        <div className="flex flex-col items-center text-center mb-6">
          <span className="flex size-14 items-center justify-center rounded-card bg-primary text-primary-contrast shadow-md">
            <Cake aria-hidden="true" size={28} />
          </span>
          <p className="mt-3 text-2xl font-black tracking-tight text-primary">{TEXTOS.marca}</p>
          <p className="text-sm text-text-muted">{TEXTOS.tagline}</p>
        </div>

        <section className="bg-surface border border-border-subtle rounded-card p-6 sm:p-8 shadow-lg">
          <h1 className="text-2xl font-black tracking-tight">{titulo}</h1>
          {subtitulo && <p className="mt-1 text-sm text-text-muted">{subtitulo}</p>}
          <div className="mt-6">{children}</div>
        </section>

        {rodape && <div className="mt-6 space-y-2 text-center text-sm text-text-muted">{rodape}</div>}
      </div>
    </main>
  );
}
