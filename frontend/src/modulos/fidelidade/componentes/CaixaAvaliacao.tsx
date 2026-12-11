import { useState } from 'react';
import { Star } from 'lucide-react';
import { CartaoMarca, TituloMarca } from '../../../componentes/marca';

/** Depois de "Agora não", a caixa some por 30 dias. */
const DIAS_SILENCIO_AVALIACAO = 30;
const MS_DIA = 24 * 60 * 60 * 1000;

type Registro = { avaliou: true } | { adiadoEm: number } | null;

function chaveAvaliacao(slug: string): string {
  return `latruffa_avaliacao_${slug}`;
}

function ler(slug: string): Registro {
  try {
    const bruto = localStorage.getItem(chaveAvaliacao(slug));
    if (!bruto) return null;
    const r = JSON.parse(bruto) as { avaliou?: unknown; adiadoEm?: unknown };
    if (r.avaliou === true) return { avaliou: true };
    if (typeof r.adiadoEm === 'number') return { adiadoEm: r.adiadoEm };
  } catch {
    /* armazenamento indisponível ou valor corrompido: trata como "nunca respondeu" */
  }
  return null;
}

function gravar(slug: string, registro: Exclude<Registro, null>) {
  try {
    localStorage.setItem(chaveAvaliacao(slug), JSON.stringify(registro));
  } catch {
    /* sem armazenamento: a caixa some só nesta visita */
  }
}

/** Só o "já avaliou" e os 30 dias do "Agora não" bloqueiam; ignorar não bloqueia. */
function podeConvidarAvaliacao(slug: string, agora = Date.now()): boolean {
  const r = ler(slug);
  if (!r) return true;
  if ('avaliou' in r) return false;
  return agora - r.adiadoEm >= DIAS_SILENCIO_AVALIACAO * MS_DIA;
}

/** Só aceita https (o backend já valida; defesa extra). */
function urlSegura(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

interface Props {
  url: string | null | undefined;
  nomeLoja: string;
  /** Identifica a loja na chave do localStorage. */
  slug: string;
  className?: string;
}

/**
 * Convite discreto para avaliar a loja no Google, mostrado depois que a cliente usa o cartão.
 * Não rouba o foco e não some sozinho: fica até a cliente agir ou sair da tela.
 */
export default function CaixaAvaliacao({ url, nomeLoja, slug, className = '' }: Props) {
  const href = urlSegura(url);
  const [visivel, setVisivel] = useState(() => podeConvidarAvaliacao(slug));
  if (!href || !visivel) return null;

  return (
    <CartaoMarca role="region" aria-label="Avalie a loja no Google" className={`w-full text-center ${className}`}>
      <TituloMarca como="h2" tamanho="sm" centralizado>Gostou dos nossos doces?</TituloMarca>
      <p className="mt-1 text-sm font-semibold leading-snug">Sua avaliação no Google ajuda muito a {nomeLoja}!</p>
      <div aria-hidden="true" className="mt-2 flex justify-center gap-1">
        {[0, 1, 2, 3, 4].map((i) => (
          <Star key={i} size={26} className="fill-dourado text-dourado" />
        ))}
      </div>
      <div className="mt-3 flex flex-col items-center gap-1">
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => {
            gravar(slug, { avaliou: true });
            setVisivel(false);
          }}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pilula bg-vinho px-6 text-base font-bold text-white shadow-marca transition hover:bg-vinho-escuro"
        >
          Avaliar no Google
        </a>
        <button
          type="button"
          onClick={() => {
            gravar(slug, { adiadoEm: Date.now() });
            setVisivel(false);
          }}
          className="min-h-12 rounded-pilula px-5 text-sm font-semibold text-text-muted underline underline-offset-2 transition hover:text-titulo"
        >
          Agora não
        </button>
      </div>
    </CartaoMarca>
  );
}
