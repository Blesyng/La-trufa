import { useId, useState } from 'react';
import { ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { BotaoPilula } from '../../componentes/marca';
import { mensagemDeErro } from '../../utils/apiError';
import { preencherComIA, type MapaSugestoesIA, type TipoPreenchimentoIA } from './api';

const EXEMPLOS: Record<TipoPreenchimentoIA, { titulo: string; placeholder: string; dica: string }> = {
  insumo: {
    titulo: 'Descreva o item da despensa',
    placeholder: 'Ex.: Leite condensado Moça 395g paguei R$ 6,90 tenho 5',
    dica: 'Vale ingrediente, embalagem ou utensílio (ex.: "Espátula de silicone 1 un R$ 28,00").',
  },
  receita: {
    titulo: 'Descreva a receita',
    placeholder: 'Ex.: Dindin de Ninho com Nutella rende 15 un, 40 min, 1L leite, 395g leite condensado, 100g leite em pó',
    dica: 'A IA cruza automaticamente com os ingredientes já cadastrados na sua despensa.',
  },
  sabor: {
    titulo: 'Descreva o sabor para venda',
    placeholder: 'Ex.: Dindin Gourmet de Morango com Nutella R$ 8,00 no WhatsApp e R$ 11,00 na 99',
    dica: 'Preencha nome, preços por canal e vínculo com receita em um toque.',
  },
  gasto: {
    titulo: 'Descreva o gasto ou compra',
    placeholder: 'Ex.: Comprei forma de silicone R$ 45,90 hoje',
    dica: 'Detecta descrição, valor, data e categoria (Insumos, Utensílios, Embalagem ou extras).',
  },
};

export interface AssistenteIAProps<T extends TipoPreenchimentoIA> {
  tipo: T;
  aoAplicar: (sugestao: MapaSugestoesIA[T], meta: { modo: 'gemini' | 'local'; aviso: string | null }) => void;
  rotuloBotao?: string;
}

/** Assistente colapsável para preencher formulários por texto livre (nunca salva sozinho). */
export function AssistenteIA<T extends TipoPreenchimentoIA>({
  tipo,
  aoAplicar,
  rotuloBotao = 'Preencher com IA',
}: AssistenteIAProps<T>) {
  const idCampo = useId();
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ultimoRetorno, setUltimoRetorno] = useState<{ modo: 'gemini' | 'local'; aviso: string | null } | null>(null);

  const info = EXEMPLOS[tipo];

  const preencher = async () => {
    const limpo = texto.trim();
    if (limpo.length < 2) {
      setErro('Escreva uma frase curta com os dados que você quer preencher.');
      return;
    }
    setErro(null);
    setCarregando(true);
    try {
      const resposta = await preencherComIA(tipo, limpo);
      setUltimoRetorno({ modo: resposta.modo, aviso: resposta.aviso });
      aoAplicar(resposta.sugestao, { modo: resposta.modo, aviso: resposta.aviso });
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível preencher agora. Tente de novo.'));
    } finally {
      setCarregando(false);
    }
  };

  return (
    <section
      aria-label="Assistente de preenchimento com IA"
      className="rounded-card border-2 border-dourado bg-surface p-3 shadow-marca"
    >
      <button
        type="button"
        aria-expanded={aberto}
        onClick={() => setAberto((v) => !v)}
        className="flex min-h-12 w-full items-center justify-between gap-2 rounded-pilula px-2 text-left text-sm font-extrabold text-titulo"
      >
        <span className="inline-flex items-center gap-2">
          <Sparkles size={18} aria-hidden="true" className="text-dourado" />
          {rotuloBotao}
        </span>
        {aberto ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}
      </button>

      {aberto && (
        <div className="mt-3 space-y-3 border-t border-coral-claro pt-3">
          <div className="space-y-1">
            <label htmlFor={idCampo} className="block text-xs font-extrabold text-text-main">
              {info.titulo}
            </label>
            <textarea
              id={idCampo}
              rows={3}
              maxLength={1000}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder={info.placeholder}
              className="w-full rounded-card border-2 border-coral-claro bg-background px-3 py-2 text-sm text-text-main placeholder:text-text-muted focus:border-vinho focus:outline-none"
            />
            <p className="text-xs text-text-muted">{info.dica}</p>
          </div>

          {erro && (
            <p role="alert" className="rounded-card border border-danger bg-background px-3 py-2 text-xs font-bold text-danger">
              {erro}
            </p>
          )}

          {ultimoRetorno && (
            <div role="status" className="rounded-card border border-coral-claro bg-background px-3 py-2 text-xs text-text-main">
              <span className="font-extrabold text-titulo">
                {ultimoRetorno.modo === 'gemini' ? '✨ Preenchido via IA Gemini.' : '⚡ Preenchido pelo assistente local.'}
              </span>{' '}
              Revise os campos abaixo antes de salvar.
              {ultimoRetorno.aviso && <p className="mt-1 text-text-muted">{ultimoRetorno.aviso}</p>}
            </div>
          )}

          <BotaoPilula
            type="button"
            variante="dourada"
            seta={false}
            icone={<Sparkles size={18} aria-hidden="true" />}
            carregando={carregando}
            textoCarregando="Analisando…"
            onClick={() => void preencher()}
          >
            Preencher campos
          </BotaoPilula>
        </div>
      )}
    </section>
  );
}

export default AssistenteIA;
