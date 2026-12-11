interface CodigoGrandeProps {
  codigo: string;
  rotulo?: string;
}

/** Código em caixas grandes legíveis (monoespaçada), para mostrar ao balcão: serve para qualquer tamanho de código. */
export default function CodigoGrande({ codigo, rotulo = 'Código' }: CodigoGrandeProps) {
  return (
    <div role="img" aria-label={`${rotulo}: ${codigo.split('').join(' ')}`} className="flex justify-center gap-1.5">
      {codigo.split('').map((c, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="flex h-16 w-11 items-center justify-center rounded-xl border-2 border-dourado bg-creme-claro font-codigo font-extrabold tracking-widest tabular-nums text-3xl leading-none text-vinho shadow-marca"
        >
          {c}
        </span>
      ))}
    </div>
  );
}
