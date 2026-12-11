import { useEffect } from 'react';

/**
 * O manifesto global (vite-plugin-pwa) tem start_url "/". Para o atalho abrir o cartão
 * da própria loja, o portal troca o <link rel="manifest"> por uma cópia com
 * start_url "/fidelidade?l=<slug>" (blob). O Chrome lê o manifesto na hora de instalar.
 * No iPhone o atalho usa a URL da página aberta, que já traz ?l=.
 */
export function useManifestoDaLoja(slug: string | undefined) {
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!link || typeof URL.createObjectURL !== 'function') return undefined;
    const original = link.href;
    let url: string | null = null;
    let cancelado = false;
    void fetch(original)
      .then((r) => r.json() as Promise<Record<string, unknown>>)
      .then((m) => {
        if (cancelado) return;
        const base = window.location.origin;
        const icones = Array.isArray(m.icons) ? (m.icons as { src?: string }[]).map((i) => ({ ...i, src: new URL(i.src ?? '', base).href })) : m.icons;
        const destino = slug ? `/fidelidade?l=${encodeURIComponent(slug)}` : '/fidelidade';
        const novo = { ...m, id: destino, start_url: `${base}${destino}`, scope: `${base}/`, icons: icones };
        url = URL.createObjectURL(new Blob([JSON.stringify(novo)], { type: 'application/manifest+json' }));
        link.href = url;
      })
      .catch(() => undefined);
    return () => {
      cancelado = true;
      if (url) URL.revokeObjectURL(url);
      link.href = original;
    };
  }, [slug]);
}
