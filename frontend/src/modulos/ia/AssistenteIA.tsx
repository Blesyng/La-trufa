import { useEffect, useId, useState } from 'react';
import { ChevronDown, ChevronUp, Mic, Sparkles, Square } from 'lucide-react';
import { BotaoPilula } from '../../componentes/marca';
import { mensagemDeErro } from '../../utils/apiError';
import {
  preencherComIA,
  preencherPorAudio,
  statusIADaSessao,
  type MapaSugestoesIA,
  type RespostaPreenchimentoIA,
  type TipoPreenchimentoIA,
} from './api';
import { gravacaoSuportada, LIMITE_GRAVACAO_S, useGravadorVoz } from './useGravadorVoz';
import { ResumoSugestao } from './ResumoSugestao';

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
  encomenda: {
    titulo: 'Descreva a encomenda',
    placeholder: 'Ex.: Maria, 11 98888-7777, quer 10 dindins de Ninho e 5 de Morango pra sexta às 15h, entrega na Rua das Flores 12',
    dica: 'Cliente, sabores, data, hora e entrega. Você confere tudo antes de preencher.',
  },
};

const tempo = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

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

  const [voz, setVoz] = useState(false);
  const [pendente, setPendente] = useState<RespostaPreenchimentoIA<T> | null>(null);

  useEffect(() => {
    let vivo = true;
    void statusIADaSessao().then((st) => {
      if (vivo) setVoz(st?.voz === true);
    });
    return () => {
      vivo = false;
    };
  }, []);

  const info = EXEMPLOS[tipo];

  const receber = (resposta: RespostaPreenchimentoIA<T>) => {
    setUltimoRetorno({ modo: resposta.modo, aviso: resposta.aviso });
    setPendente(resposta);
  };

  const enviarAudio = async (audio: Blob, mimeType: string) => {
    setErro(null);
    setPendente(null);
    setCarregando(true);
    try {
      receber(await preencherPorAudio(tipo, audio, mimeType));
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não consegui entender o áudio agora. Tente de novo ou escreva.'));
    } finally {
      setCarregando(false);
    }
  };

  const gravador = useGravadorVoz(
    (audio, mime) => void enviarAudio(audio, mime),
    (mensagem) => setErro(mensagem),
  );
  const gravando = gravador.estado === 'gravando';
  const mostrarFalar = voz && gravacaoSuportada();

  const aplicar = () => {
    if (!pendente) return;
    aoAplicar(pendente.sugestao, { modo: pendente.modo, aviso: pendente.aviso });
    setPendente(null);
    setUltimoRetorno(null);
    setTexto('');
  };
  const descartar = () => {
    setPendente(null);
    setUltimoRetorno(null);
  };

  const preencher = async () => {
    const limpo = texto.trim();
    if (limpo.length < 2) {
      setErro('Escreva uma frase curta com os dados que você quer preencher.');
      return;
    }
    setErro(null);
    setPendente(null);
    setCarregando(true);
    try {
      receber(await preencherComIA(tipo, limpo));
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
            <div className="flex items-start gap-2">
            <textarea
              id={idCampo}
              rows={3}
              maxLength={1000}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder={info.placeholder}
              className="w-full rounded-card border-2 border-coral-claro bg-background px-3 py-2 text-sm text-text-main placeholder:text-text-muted focus:border-vinho focus:outline-none"
            />
            {mostrarFalar && !gravando && (
              <button
                type="button"
                onClick={() => void gravador.iniciar()}
                disabled={carregando}
                aria-label="Falar"
                className="flex min-h-12 min-w-12 shrink-0 flex-col items-center justify-center rounded-pilula border-2 border-vinho bg-surface px-2 text-xs font-extrabold text-titulo disabled:opacity-50"
              >
                <Mic size={20} aria-hidden="true" />
                Falar
              </button>
            )}
            </div>
            <p className="text-xs text-text-muted">{info.dica}</p>
          </div>

          {gravando && (
            <div role="status" className="flex items-center justify-between gap-2 rounded-card border-2 border-vinho bg-creme px-3 py-2 text-sm font-bold text-titulo">
              <span>{`Gravando… ${tempo(gravador.segundos)} / ${tempo(LIMITE_GRAVACAO_S)}`}</span>
              <button
                type="button"
                onClick={gravador.parar}
                className="inline-flex min-h-12 items-center gap-2 rounded-pilula bg-vinho px-4 text-sm font-extrabold text-creme"
              >
                <Square size={16} aria-hidden="true" />
                Parar
              </button>
            </div>
          )}

          {erro && (
            <p role="alert" className="rounded-card border border-danger bg-background px-3 py-2 text-xs font-bold text-danger">
              {erro}
            </p>
          )}

          {pendente && (
            <div role="status" className="space-y-3 rounded-card border-2 border-dourado bg-creme px-3 py-3 text-sm text-text-main">
              <p className="font-extrabold text-titulo">Entendi assim:</p>
              {pendente.transcricao && <p className="italic">{`“${pendente.transcricao}”`}</p>}
              <ResumoSugestao tipo={tipo} sugestao={pendente.sugestao} />
              {ultimoRetorno?.aviso && <p className="text-xs text-text-muted">{ultimoRetorno.aviso}</p>}
              <p className="text-xs font-extrabold text-titulo">Sugestão automática: confira antes de salvar.</p>
              <div className="flex flex-col gap-2">
                <BotaoPilula type="button" variante="dourada" seta={false} onClick={aplicar}>
                  Preencher o formulário
                </BotaoPilula>
                <BotaoPilula type="button" variante="secundaria" seta={false} onClick={descartar}>
                  Descartar
                </BotaoPilula>
              </div>
            </div>
          )}

          <BotaoPilula
            type="button"
            variante="dourada"
            seta={false}
            icone={<Sparkles size={18} aria-hidden="true" />}
            carregando={carregando}
            disabled={gravando}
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
