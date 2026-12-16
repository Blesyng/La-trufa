import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { mensagemDeErro } from './erro';
import * as api from './api';
import { EVENTO_DADOS_ALTERADOS, TrufinhaContext, type ValorTrufinha } from './contexto';

const CHAVE_CONVERSA = 'trufinha:conversa';
const TEXTO_NAO_LIGADA = 'A Trufinha ainda não foi ligada: falta configurar a chave da IA no servidor.';

const lerConversaSalva = (): number | null => {
  try {
    const n = Number(window.sessionStorage.getItem(CHAVE_CONVERSA));
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
};
const salvarConversa = (id: number | null) => {
  try {
    if (id) window.sessionStorage.setItem(CHAVE_CONVERSA, String(id));
    else window.sessionStorage.removeItem(CHAVE_CONVERSA);
  } catch {
    // sessionStorage indisponível: a conversa só não sobrevive ao recarregar.
  }
};

const statusHttp = (e: unknown): number | undefined => (e as { response?: { status?: number } } | null)?.response?.status;

/** Estado da Trufinha acima das rotas: a conversa continua ao navegar entre telas. */
export const ProvedorTrufinha: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pathname } = useLocation();
  const [aberto, setAberto] = useState(false);
  const [status, setStatus] = useState<api.StatusTrufinha | null>(null);
  const [bloqueioServidor, setBloqueioServidor] = useState<string | null>(null);
  const [conversaId, setConversaId] = useState<number | null>(lerConversaSalva);
  const [mensagens, setMensagens] = useState<api.Mensagem[]>([]);
  const [acoes, setAcoes] = useState<Record<number, api.Acao>>({});
  const [pensando, setPensando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [errosAcao, setErrosAcao] = useState<Record<number, string>>({});
  const [ocupadas, setOcupadas] = useState<Record<number, boolean>>({});
  const [forcaveis, setForcaveis] = useState<Record<number, boolean>>({});
  const carregou = useRef(false);
  const conversaRef = useRef(conversaId);
  const telaRef = useRef(pathname);
  useEffect(() => {
    conversaRef.current = conversaId;
    telaRef.current = pathname;
  });

  const mesclarAcoes = useCallback((lista: api.Acao[]) => {
    if (lista.length === 0) return;
    setAcoes((atual) => {
      const novo = { ...atual };
      for (const a of lista) novo[a.id] = a;
      return novo;
    });
  }, []);

  const adotarConversa = useCallback((id: number) => {
    conversaRef.current = id;
    setConversaId(id);
    salvarConversa(id);
  }, []);

  const tratarFalha = useCallback((e: unknown, padrao: string) => {
    const texto = mensagemDeErro(e, padrao);
    if (statusHttp(e) === 503) setBloqueioServidor(texto);
    setErro(texto);
  }, []);

  // Primeira abertura: confere o status e recupera a conversa guardada na sessão.
  const abrir = useCallback(() => {
    setAberto(true);
    if (carregou.current) return;
    carregou.current = true;
    api.buscarStatus().then(setStatus).catch((e) => {
      if (statusHttp(e) === 503) setBloqueioServidor(mensagemDeErro(e, TEXTO_NAO_LIGADA));
    });
    const salva = lerConversaSalva();
    if (salva) {
      api
        .buscarConversa(salva)
        .then((c) => {
          setMensagens(c.mensagens);
          mesclarAcoes(c.acoes);
        })
        .catch(() => {
          conversaRef.current = null;
          setConversaId(null);
          salvarConversa(null);
        });
    }
  }, [mesclarAcoes]);

  const fechar = useCallback(() => setAberto(false), []);

  const receber = useCallback(
    (r: api.RespostaMensagem) => {
      adotarConversa(r.conversa_id);
      mesclarAcoes(r.acoes);
      setMensagens((atual) => {
        const ids = new Set(atual.map((m) => m.id));
        return [...atual, ...r.mensagens.filter((m) => !ids.has(m.id))];
      });
    },
    [adotarConversa, mesclarAcoes],
  );

  const enviarTexto = useCallback(
    async (texto: string) => {
      const limpo = texto.trim();
      if (!limpo) return true;
      setErro(null);
      setPensando(true);
      const provisoria: api.Mensagem = { id: -Date.now(), papel: 'usuario', texto: limpo, criada_em: new Date().toISOString(), acao_ids: [] };
      setMensagens((m) => [...m, provisoria]);
      try {
        const r = await api.enviarMensagem({ ...(conversaRef.current ? { conversa_id: conversaRef.current } : {}), texto: limpo, tela: telaRef.current });
        setMensagens((m) => m.filter((x) => x.id !== provisoria.id));
        receber(r);
        return true;
      } catch (e) {
        setMensagens((m) => m.filter((x) => x.id !== provisoria.id));
        tratarFalha(e, 'Não consegui responder agora. Tente de novo.');
        return false;
      } finally {
        setPensando(false);
      }
    },
    [receber, tratarFalha],
  );

  const enviarAudio = useCallback(
    async (audio: Blob, mimeType: string) => {
      setErro(null);
      setPensando(true);
      try {
        const r = await api.enviarMensagemAudio(audio, mimeType, conversaRef.current ?? undefined, telaRef.current);
        receber(r);
        return null;
      } catch (e) {
        tratarFalha(e, 'Não consegui entender o áudio. Tente de novo ou escreva.');
        const t = (e as { response?: { data?: { transcricao?: unknown } } } | null)?.response?.data?.transcricao;
        return typeof t === 'string' ? t : null;
      } finally {
        setPensando(false);
      }
    },
    [receber, tratarFalha],
  );

  const novaConversa = useCallback(() => {
    conversaRef.current = null;
    setConversaId(null);
    salvarConversa(null);
    setMensagens([]);
    setErro(null);
  }, []);

  const abrirConversa = useCallback(
    async (id: number) => {
      setErro(null);
      try {
        const c = await api.buscarConversa(id);
        adotarConversa(c.id);
        setMensagens(c.mensagens);
        mesclarAcoes(c.acoes);
      } catch (e) {
        tratarFalha(e, 'Não consegui abrir essa conversa.');
      }
    },
    [adotarConversa, mesclarAcoes, tratarFalha],
  );

  const avisarAlteracao = (modulos: string[]) =>
    window.dispatchEvent(new CustomEvent(EVENTO_DADOS_ALTERADOS, { detail: { modulos } }));

  const rodarAcao = useCallback(
    async (id: number, chamar: () => Promise<{ acao: api.Acao; mensagem?: api.Mensagem | null; pode_forcar?: boolean }>, muda: boolean) => {
      setOcupadas((o) => ({ ...o, [id]: true }));
      setErrosAcao((e) => {
        const n = { ...e };
        delete n[id];
        return n;
      });
      try {
        const r = await chamar();
        mesclarAcoes([r.acao]);
        setForcaveis((f) => ({ ...f, [id]: r.pode_forcar === true }));
        const msg = r.mensagem;
        if (msg) setMensagens((atual) => (atual.some((m) => m.id === msg.id) ? atual : [...atual, msg]));
        if (muda) avisarAlteracao(r.acao.modulos_afetados ?? []);
      } catch (e) {
        const texto = mensagemDeErro(e, 'Não consegui concluir. Tente de novo.');
        setErrosAcao((x) => ({ ...x, [id]: texto }));
        const codigo = (e as { response?: { data?: { codigo?: unknown } } } | null)?.response?.data?.codigo;
        if (codigo === 'mudou_depois') setForcaveis((f) => ({ ...f, [id]: true }));
      } finally {
        setOcupadas((o) => ({ ...o, [id]: false }));
      }
    },
    [mesclarAcoes],
  );

  const confirmar = useCallback((id: number) => rodarAcao(id, () => api.confirmarAcao(id), true), [rodarAcao]);
  const desfazer = useCallback((id: number, opcoes?: api.OpcoesDesfazer) => rodarAcao(id, () => api.desfazerAcao(id, opcoes), true), [rodarAcao]);
  const recusar = useCallback((id: number) => rodarAcao(id, () => api.recusarAcao(id), false), [rodarAcao]);

  const bloqueio = bloqueioServidor ?? (status && !status.configurado ? TEXTO_NAO_LIGADA : null);

  const valor: ValorTrufinha = useMemo(
    () => ({
      aberto, abrir, fechar, status, bloqueio, conversaId, mensagens, acoes, pensando, erro,
      enviarTexto, enviarAudio, novaConversa, abrirConversa, confirmar, recusar, desfazer,
      registrarAcao: (a) => mesclarAcoes([a]), errosAcao, ocupadas, forcaveis,
    }),
    [aberto, abrir, fechar, status, bloqueio, conversaId, mensagens, acoes, pensando, erro, enviarTexto, enviarAudio, novaConversa, abrirConversa, confirmar, recusar, desfazer, mesclarAcoes, errosAcao, ocupadas, forcaveis],
  );

  return <TrufinhaContext.Provider value={valor}>{children}</TrufinhaContext.Provider>;
};
