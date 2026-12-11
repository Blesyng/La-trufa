interface CodigoGrandeProps {
  codigo: string;
  rotulo?: string;
}

/** Código em caixas grandes legíveis (Montserrat extra-bold), para mostrar ao balcão: serve para qualquer tamanho de código. */
export default function CodigoGrande({ codigo, rotulo = 'Código' }: CodigoGrandeProps) {
  return (
    <div role="img" aria-label={`${rotulo}: ${codigo.split('').join(' ')}`} className="flex justify-center gap-1.5">
      {codigo.split('').map((c, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="flex h-[4.5rem] w-12 items-center justify-center rounded-xl border-2 border-dourado bg-creme-claro font-codigo font-extrabold tracking-wider text-4xl leading-none text-vinho shadow-marca"
        >
          {c}
        </span>
      ))}
    </div>
  );
}
