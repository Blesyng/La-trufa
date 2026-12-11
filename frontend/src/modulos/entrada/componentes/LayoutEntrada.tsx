import { useEffect, type ReactNode } from 'react';
import { BrilhoDourado, CaldaChocolate, Coracao, IntroLogo, LogoMarca, OndaRodape, TituloMarca } from '../../../componentes/marca';
import { TEXTOS } from '../textos';

interface LayoutEntradaProps {
  titulo: string;
  subtitulo?: string;
  children: ReactNode;
  rodape?: ReactNode;
  /** Mostra o coração vazado ao lado do título (padrão: sim). */
  coracao?: boolean;
}

// Tela de entrada no estilo do cartão fidelidade (mockup 03): calda de chocolate no topo,
// logo centralizada, título em Pacifico e o formulário direto sobre o fundo creme.
// Só tokens do tema, então claro e escuro funcionam sem código extra.
export default function LayoutEntrada({ titulo, subtitulo, children, rodape, coracao = true }: LayoutEntradaProps) {
  useEffect(() => {
    document.title = `${titulo} · ${TEXTOS.marca}`;
  }, [titulo]);

  return (
    <main className="relative min-h-screen overflow-hidden bg-background text-text-main">
      <CaldaChocolate altura={72} className="absolute inset-x-0 top-0" />
      <div className="relative mx-auto flex w-full max-w-md min-w-0 flex-col items-center px-6 pt-14 pb-24">
        <IntroLogo />
        <LogoMarca variante="auto" largura={168} alvoIntro />

        <div className="mt-2 flex items-center justify-center gap-2 text-center">
          <BrilhoDourado className="shrink-0" tamanho={30} />
          <TituloMarca tamanho="lg" centralizado>
            {titulo}
            {coracao && <Coracao tamanho={22} className="ml-1.5 align-baseline text-titulo" />}
          </TituloMarca>
        </div>
        {subtitulo && <p className="mt-2 text-center text-sm text-text-muted">{subtitulo}</p>}

        <div className="mt-6 w-full">{children}</div>

        {rodape && <div className="mt-6 space-y-1 text-center text-sm text-text-muted">{rodape}</div>}
      </div>
      <OndaRodape className="absolute inset-x-0 bottom-0" />
    </main>
  );
}
