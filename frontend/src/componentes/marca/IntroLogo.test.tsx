import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import IntroLogo, { CHAVE_INTRO } from './IntroLogo';

function simularAnimate() {
  const animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: vi.fn() }));
  Object.defineProperty(Element.prototype, 'animate', { configurable: true, writable: true, value: animate });
  return animate;
}

function simularMovimentoReduzido(reduzido: boolean) {
  window.matchMedia = vi.fn().mockImplementation((q: string) => ({
    matches: reduzido && q.includes('reduce'), media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

describe('IntroLogo', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    simularMovimentoReduzido(false);
  });
  afterEach(() => {
    delete (Element.prototype as unknown as { animate?: unknown }).animate;
  });

  it('com movimento reduzido não anima, não renderiza e chama onFim', () => {
    const animate = simularAnimate();
    simularMovimentoReduzido(true);
    const onFim = vi.fn();
    render(<IntroLogo onFim={onFim} />);
    expect(screen.queryByTestId('intro-logo')).toBeNull();
    expect(animate).not.toHaveBeenCalled();
    expect(onFim).toHaveBeenCalledTimes(1);
  });

  it('anima, chama onFim e some ao terminar; grava a sessão', async () => {
    const animate = simularAnimate();
    const onFim = vi.fn();
    render(<IntroLogo onFim={onFim} />);
    expect(animate).toHaveBeenCalled();
    await waitFor(() => expect(onFim).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('intro-logo')).toBeNull();
    expect(window.sessionStorage.getItem(CHAVE_INTRO)).toBe('1');
  });

  it('só roda uma vez por sessão', () => {
    const animate = simularAnimate();
    window.sessionStorage.setItem(CHAVE_INTRO, '1');
    const onFim = vi.fn();
    render(<IntroLogo onFim={onFim} />);
    expect(screen.queryByTestId('intro-logo')).toBeNull();
    expect(animate).not.toHaveBeenCalled();
    expect(onFim).toHaveBeenCalledTimes(1);
  });

  it('esconde a logo de destino durante a animação e a devolve ao fim', async () => {
    simularAnimate();
    render(<img alt="logo" data-logo-alvo="" />);
    const { unmount } = render(<IntroLogo />);
    await waitFor(() => expect(screen.queryByTestId('intro-logo')).toBeNull());
    expect(screen.getByAltText('logo').style.opacity).toBe('');
    unmount();
  });
});
