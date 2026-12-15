import { useCallback, useEffect, useRef, useState } from 'react';

export const LIMITE_GRAVACAO_S = 60;
const FORMATOS = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];

export const MSG_MICROFONE_NEGADO = 'Libere o microfone para este site nas configurações do Chrome.';

export function gravacaoSuportada(): boolean {
  return typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

function escolherFormato(): string | undefined {
  if (typeof MediaRecorder.isTypeSupported !== 'function') return undefined;
  return FORMATOS.find((f) => MediaRecorder.isTypeSupported(f));
}

export type EstadoGravacao = 'parado' | 'gravando';

/** Grava a voz com MediaRecorder; para sozinho em 60 s e sempre libera o microfone. */
export function useGravadorVoz(aoTerminar: (audio: Blob, mimeType: string) => void, aoFalhar: (mensagem: string) => void) {
  const [estado, setEstado] = useState<EstadoGravacao>('parado');
  const [segundos, setSegundos] = useState(0);
  const gravador = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | null>(null);
  const descartar = useRef(false);
  const callbacks = useRef({ aoTerminar, aoFalhar });
  useEffect(() => {
    callbacks.current = { aoTerminar, aoFalhar };
  });

  const liberar = useCallback(() => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  const parar = useCallback(() => {
    const g = gravador.current;
    if (g && g.state !== 'inactive') g.stop();
    else liberar();
  }, [liberar]);

  /** Para e joga fora a gravação (nada é enviado). */
  const cancelar = useCallback(() => {
    descartar.current = true;
    parar();
  }, [parar]);

  const iniciar = useCallback(async () => {
    try {
      const fluxo = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = fluxo;
      const formato = escolherFormato();
      const g = new MediaRecorder(fluxo, { ...(formato ? { mimeType: formato } : {}), audioBitsPerSecond: 32000 });
      const pedacos: Blob[] = [];
      descartar.current = false;
      g.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) pedacos.push(e.data);
      };
      g.onstop = () => {
        const tipo = g.mimeType || formato || 'audio/webm';
        liberar();
        gravador.current = null;
        setEstado('parado');
        if (descartar.current) return;
        const blob = new Blob(pedacos, { type: tipo });
        if (blob.size === 0) callbacks.current.aoFalhar('Não ouvi nada. Tente gravar de novo.');
        else callbacks.current.aoTerminar(blob, tipo);
      };
      gravador.current = g;
      g.start();
      setSegundos(0);
      setEstado('gravando');
      const inicio = Date.now();
      timer.current = window.setInterval(() => {
        const s = Math.floor((Date.now() - inicio) / 1000);
        setSegundos(Math.min(s, LIMITE_GRAVACAO_S));
        if (s >= LIMITE_GRAVACAO_S) parar();
      }, 250);
    } catch (e) {
      liberar();
      const nome = (e as { name?: string } | null)?.name;
      callbacks.current.aoFalhar(
        nome === 'NotAllowedError' || nome === 'SecurityError' || nome === 'PermissionDeniedError'
          ? MSG_MICROFONE_NEGADO
          : 'Não consegui usar o microfone. Escreva o pedido ou tente de novo.',
      );
    }
  }, [liberar, parar]);

  useEffect(
    () => () => {
      descartar.current = true;
      const g = gravador.current;
      if (g && g.state !== 'inactive') g.stop();
      liberar();
    },
    [liberar],
  );

  return { estado, segundos, iniciar, parar, cancelar };
}
