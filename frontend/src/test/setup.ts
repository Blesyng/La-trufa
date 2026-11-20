import { configure } from '@testing-library/react';

// findBy*/waitFor esperam até 1 s por padrão. Com a CPU ocupada (CI compartilhado) as telas
// carregadas com lazy() passam disso e o teste falha de forma intermitente. 5 s dão folga sem
// atrasar teste que passa rápido (a espera termina assim que o elemento aparece).
configure({ asyncUtilTimeout: 5000 });

import '@testing-library/jest-dom';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// Estado global de teste: lista de observers criados pelo mock abaixo.
type GlobalDeTeste = typeof globalThis & { __ioInstances?: MockIntersectionObserver[] };
const globalDeTeste = globalThis as GlobalDeTeste;

afterEach(() => {
  cleanup();
  globalDeTeste.__ioInstances = [];
});

// jsdom não implementa IntersectionObserver. Mock controlável: guarda as
// instâncias em __ioInstances e expõe trigger() para simular a visibilidade
// do sentinela nos testes de rolagem infinita.
class MockIntersectionObserver {
  cb: IntersectionObserverCallback;
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  takeRecords = vi.fn(() => []);
  root: Element | null = null;
  rootMargin = '';
  thresholds: number[] = [];

  constructor(cb: IntersectionObserverCallback) {
    this.cb = cb;
    globalDeTeste.__ioInstances = globalDeTeste.__ioInstances || [];
    globalDeTeste.__ioInstances.push(this);
  }

  trigger(isIntersecting: boolean) {
    this.cb(
      [{ isIntersecting } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver
    );
  }
}

globalDeTeste.IntersectionObserver = MockIntersectionObserver as unknown as typeof IntersectionObserver;
