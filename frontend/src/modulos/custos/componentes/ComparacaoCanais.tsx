import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { CartaoMarca, TituloMarca } from '../../../componentes/marca';
import type { CanalFicha, FichaProduto } from '../api';
import { percentual, reais } from '../moeda';
import { CampoDinheiro } from './Campos';

// Comparação WhatsApp x 99Food: preço sugerido, preço praticado (editável), lucro por unidade e
// margem em cada canal. Aviso vermelho quando o lucro na 99 é zero ou negativo, ou a margem < 10%.
// Os números vêm do servidor (motor de canais): a tela só mostra.

interface Props {
  ficha: FichaProduto | null;
  precoWhatsapp: number;
  preco99: number;
  igual99: boolean;
  podeEscrever: boolean;
  onPrecoWhatsapp: (centavos: number) => void;
  onPreco99: (centavos: number) => void;
  onIgual99: (igual: boolean) => void;
}

function Resultado({ canal }: { canal: CanalFicha | null }) {
  if (!canal) return <p className="text-sm text-text-muted">Escolha a receita para ver o lucro.</p>;
  const ruim = canal.aviso !== null;
  return (
    <dl className="grid grid-cols-2 gap-2">
      <div className="rounded-card bg-creme-claro px-3 py-2 text-vinho-escuro">
        <dt className="text-xs font-bold">Lucro por unidade</dt>
        <dd className={`font-marca text-2xl ${canal.lucro_centavos <= 0 ? 'text-danger' : ''}`}>{reais(canal.lucro_centavos)}</dd>
      </div>
      <div className="rounded-card bg-creme-claro px-3 py-2 text-vinho-escuro">
        <dt className="text-xs font-bold">Margem</dt>
        <dd className={`font-marca text-2xl ${ruim ? 'text-danger' : ''}`}>{percentual(canal.margem_percentual)}</dd>
      </div>
    </dl>
  );
}

function Sugerido({ canal, onUsar, podeEscrever }: { canal: CanalFicha | null; onUsar: (c: number) => void; podeEscrever: boolean }) {
  if (!canal) return null;
  return (
    <p className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-main">
      <span>
        Preço sugerido: <strong className="text-titulo">{reais(canal.preco_sugerido_centavos)}</strong>
      </span>
      {podeEscrever && canal.preco_centavos !== canal.preco_sugerido_centavos && (
        <button
          type="button"
          onClick={() => onUsar(canal.preco_sugerido_centavos)}
          className="min-h-12 rounded-pilula border-2 border-dourado bg-surface px-4 text-sm font-extrabold text-titulo"
        >
          Usar o sugerido
        </button>
      )}
    </p>
  );
}

const ComparacaoCanais: React.FC<Props> = ({
  ficha,
  precoWhatsapp,
  preco99,
  igual99,
  podeEscrever,
  onPrecoWhatsapp,
  onPreco99,
  onIgual99,
}) => {
  const whats = ficha?.canais?.whatsapp ?? null;
  const food = ficha?.canais?.food99 ?? null;
  const diferenca = whats && food ? food.lucro_centavos - whats.lucro_centavos : null;

  let aviso: string | null = null;
  if (food?.aviso === 'prejuizo') {
    aviso = `Na 99 você perde ${reais(Math.abs(food.lucro_centavos))} em cada unidade vendida.`;
    if (food.lucro_centavos === 0) aviso = 'Na 99 você não ganha nada em cada unidade vendida.';
  } else if (food?.aviso === 'margem_baixa') {
    aviso = `Na 99 sobra só ${reais(food.lucro_centavos)} por unidade (${percentual(food.margem_percentual)}). Abaixo de 10% não compensa.`;
  }

  return (
    <section aria-labelledby="ficha-canais" className="space-y-4">
      <TituloMarca como="h2" tamanho="md" id="ficha-canais">Quanto cobrar e quanto sobra</TituloMarca>

      {ficha?.erro_canais && (
        <p role="alert" className="rounded-card border-2 border-danger bg-surface p-3 text-sm font-bold text-text-main">{ficha.erro_canais}</p>
      )}
      {ficha && !ficha.config_configurada && (
        <p role="status" className="rounded-card border-2 border-dourado bg-creme-claro p-3 text-sm font-bold text-vinho-escuro">
          Preencha <Link to="/custos" className="underline">Custos e taxas</Link> para o preço considerar sua hora, a entrega e as taxas da 99.
        </p>
      )}

      <CartaoMarca aria-labelledby="canal-whats" className="space-y-3">
        <h3 id="canal-whats" className="text-base font-extrabold text-titulo">WhatsApp (entrega própria)</h3>
        <Sugerido canal={whats} onUsar={onPrecoWhatsapp} podeEscrever={podeEscrever} />
        <CampoDinheiro
          id="preco-whatsapp"
          rotulo="Seu preço no WhatsApp"
          centavos={precoWhatsapp}
          onChange={onPrecoWhatsapp}
          disabled={!podeEscrever}
        />
        <Resultado canal={whats} />
      </CartaoMarca>

      <CartaoMarca aria-labelledby="canal-99" className={`space-y-3 border-2 ${food?.aviso ? 'border-danger' : 'border-dourado'}`}>
        <h3 id="canal-99" className="text-base font-extrabold text-titulo">99Food</h3>
        <Sugerido canal={food} onUsar={onPreco99} podeEscrever={podeEscrever} />
        <p className="text-xs text-text-muted">
          O sugerido é o preço que dá o mesmo lucro por unidade do seu preço no WhatsApp, depois da comissão e das taxas da 99.
        </p>
        <label className="flex min-h-12 items-center gap-3 text-sm font-bold text-text-main">
          <input
            type="checkbox"
            checked={igual99}
            disabled={!podeEscrever}
            onChange={(e) => onIgual99(e.target.checked)}
            className="h-5 w-5 accent-vinho"
          />
          Cobrar o mesmo preço do WhatsApp na 99
        </label>
        {!igual99 && (
          <CampoDinheiro
            id="preco-99"
            rotulo="Seu preço na 99"
            centavos={preco99}
            onChange={onPreco99}
            disabled={!podeEscrever}
          />
        )}
        <Resultado canal={food} />
        {aviso && (
          <p role="alert" className="flex items-start gap-2 rounded-card bg-danger p-3 text-sm font-extrabold text-danger-contrast">
            <AlertTriangle size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>⚠️ {aviso}</span>
          </p>
        )}
      </CartaoMarca>

      {diferenca !== null && (
        <p className="rounded-card bg-vinho p-4 text-center text-sm font-bold text-white">
          {diferenca === 0
            ? 'Você ganha o mesmo por unidade nos dois canais.'
            : diferenca > 0
              ? `Na 99 você ganha ${reais(diferenca)} a mais por unidade que no WhatsApp.`
              : `Na 99 você ganha ${reais(Math.abs(diferenca))} a menos por unidade que no WhatsApp.`}
        </p>
      )}
    </section>
  );
};

export default ComparacaoCanais;
