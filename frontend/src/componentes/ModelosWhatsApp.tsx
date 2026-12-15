import { useEffect, useRef, useState } from 'react';
import { ChevronRight, MessageCircle, Plus, X } from 'lucide-react';
import { api } from '../services/apiClient';
import { mensagemDeErro } from '../utils/apiError';
import { BotaoPilula } from './marca';

interface Modelo {
  id: number;
  titulo: string;
  texto: string;
}

interface Props {
  /** Mensagens prontas montadas com os dados do cliente. */
  sugestoes?: { titulo: string; texto: string }[];
  nome: string;
  telefone: string;
  onFechar: () => void;
}

const CAMPO = 'w-full rounded-card border-2 border-coral-claro bg-surface px-4 py-3 text-base text-text-main outline-none focus:border-vinho';

const comNome = (texto: string, nome: string) => texto.split('{nome}').join(nome.trim().split(/\s+/)[0] ?? '');

/** Link do WhatsApp do cliente, com ou sem texto. */
const link = (telefone: string, texto?: string) =>
  `https://wa.me/${telefone.replace(/\D/g, '')}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;

/** Caixa de modelos: escolher pelo título, ajustar o texto, salvar e enviar. */
export default function ModelosWhatsApp({ nome, telefone, onFechar, sugestoes = [] }: Props) {
  const [modelos, setModelos] = useState<Modelo[] | null>(null);
  // null = lista de títulos; id 0 = modelo novo.
  const [edicao, setEdicao] = useState<Modelo | null>(null);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    caixa.current?.focus();
    let vivo = true;
    api
      .get<{ items: Modelo[] }>('/mensagens')
      .then((r) => vivo && setModelos(r.data.items))
      .catch((e) => vivo && setErro(mensagemDeErro(e, 'Não foi possível carregar os modelos.')));
    return () => {
      vivo = false;
    };
  }, []);

  const abrir = (m: Modelo | null) => {
    setErro('');
    setEdicao(m);
  };

  const executar = async (acao: () => Promise<void>, falha: string) => {
    setErro('');
    setSalvando(true);
    try {
      await acao();
      setEdicao(null);
    } catch (e) {
      setErro(mensagemDeErro(e, falha));
    } finally {
      setSalvando(false);
    }
  };

  const salvar = (m: Modelo) => {
    if (!m.titulo.trim() || !m.texto.trim()) {
      setErro('Informe o título e a mensagem.');
      return;
    }
    const corpo = { titulo: m.titulo.trim(), texto: m.texto.trim() };
    void executar(async () => {
      const { data } = m.id ? await api.patch<Modelo>(`/mensagens/${m.id}`, corpo) : await api.post<Modelo>('/mensagens', corpo);
      setModelos((atual) => (m.id ? (atual ?? []).map((x) => (x.id === data.id ? data : x)) : [...(atual ?? []), data]));
    }, 'Não foi possível salvar o modelo.');
  };

  const excluir = (id: number) =>
    void executar(async () => {
      await api.delete(`/mensagens/${id}`);
      setModelos((atual) => (atual ?? []).filter((x) => x.id !== id));
    }, 'Não foi possível excluir o modelo.');

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" onClick={onFechar}>
      <div
        ref={caixa}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`Mensagem para ${nome}`}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onFechar()}
        className="max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-card bg-surface p-4 outline-none sm:rounded-card"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="font-bold text-titulo">Mensagem para {nome}</p>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-creme-claro text-vinho">
            <X aria-hidden="true" size={20} />
          </button>
        </div>
        {erro && <p role="alert" className="text-sm font-semibold text-danger">{erro}</p>}

        {edicao ? (
          <div className="space-y-3">
            <label className="block space-y-1 text-sm font-bold text-text-main">
              Título
              <input className={CAMPO} maxLength={60} value={edicao.titulo} onChange={(e) => setEdicao({ ...edicao, titulo: e.target.value })} />
            </label>
            <label className="block space-y-1 text-sm font-bold text-text-main">
              Mensagem
              <textarea className={`${CAMPO} min-h-32`} maxLength={1000} value={edicao.texto} onChange={(e) => setEdicao({ ...edicao, texto: e.target.value })} />
            </label>
            <p className="text-xs text-text-muted">Escreva {'{nome}'} onde quiser o nome do cliente.</p>
            {edicao.texto.trim() && (
              <a
                href={link(telefone, comNome(edicao.texto.trim(), nome))}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-12 items-center justify-center gap-2 rounded-pilula bg-vinho px-6 font-bold text-white shadow-marca"
              >
                <MessageCircle aria-hidden="true" size={20} /> Enviar no WhatsApp
              </a>
            )}
            <BotaoPilula variante="secundaria" seta={false} carregando={salvando} textoCarregando="Salvando…" onClick={() => salvar(edicao)}>
              Salvar modelo
            </BotaoPilula>
            <div className="flex justify-between gap-2">
              <button type="button" onClick={() => abrir(null)} className="min-h-12 px-3 text-sm font-bold text-titulo">Voltar</button>
              {edicao.id !== 0 && (
                <button type="button" disabled={salvando} onClick={() => excluir(edicao.id)} className="min-h-12 px-3 text-sm font-bold text-danger">
                  Excluir modelo
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {sugestoes.length > 0 && <p className="text-sm font-bold text-text-main">Sugestões para {nome.trim().split(/\s+/)[0]}</p>}
            {sugestoes.map((m) => (
              <button
                key={m.titulo}
                type="button"
                onClick={() => abrir({ id: 0, ...m })}
                className="flex min-h-12 w-full items-center justify-between gap-2 rounded-pilula bg-coral-claro px-5 text-left font-bold text-vinho-escuro"
              >
                {m.titulo}
                <ChevronRight aria-hidden="true" size={20} />
              </button>
            ))}
            {sugestoes.length > 0 && <p className="pt-2 text-sm font-bold text-text-main">Seus modelos</p>}
            {modelos === null && !erro && <p role="status" className="text-sm text-text-muted">Carregando…</p>}
            {modelos?.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => abrir(m)}
                className="flex min-h-12 w-full items-center justify-between gap-2 rounded-pilula bg-creme-claro px-5 text-left font-bold text-vinho"
              >
                {m.titulo}
                <ChevronRight aria-hidden="true" size={20} />
              </button>
            ))}
            <BotaoPilula variante="secundaria" seta={false} icone={<Plus size={20} />} onClick={() => abrir({ id: 0, titulo: '', texto: '' })}>
              Novo modelo
            </BotaoPilula>
            <a href={link(telefone)} target="_blank" rel="noopener noreferrer" className="flex min-h-12 items-center justify-center text-sm font-bold text-titulo">
              Abrir a conversa sem mensagem
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
