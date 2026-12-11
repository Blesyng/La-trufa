import { beforeEach, describe, expect, it } from 'vitest';
import {
  CHAVE_OPCOES_ETIQUETA, OPCOES_PADRAO, larguraPontosPapel, lerOpcoesEtiqueta, medidasEtiqueta, normalizarOpcoes, salvarOpcoesEtiqueta,
} from './opcoesEtiqueta';

describe('opções da etiqueta térmica', () => {
  beforeEach(() => localStorage.clear());

  it('padrão é papel de 50 mm', () => {
    expect(lerOpcoesEtiqueta()).toEqual(OPCOES_PADRAO);
    expect(OPCOES_PADRAO.papelMm).toBe(50);
  });

  it('lembra a escolha no aparelho', () => {
    salvarOpcoesEtiqueta({ papelMm: 80, logo: 'G', fonte: 'P', qr: 'G' });
    expect(lerOpcoesEtiqueta()).toEqual({ papelMm: 80, logo: 'G', fonte: 'P', qr: 'G' });
  });

  it('ignora valor inválido ou JSON quebrado', () => {
    expect(normalizarOpcoes({ papelMm: 70, logo: 'X', fonte: 3, qr: 'G' })).toEqual({ ...OPCOES_PADRAO, qr: 'G' });
    localStorage.setItem(CHAVE_OPCOES_ETIQUETA, '{quebrado');
    expect(lerOpcoesEtiqueta()).toEqual(OPCOES_PADRAO);
  });

  it('largura da cabeça: 384 pontos em 50 e 58 mm, 576 em 80 mm', () => {
    expect(larguraPontosPapel(50)).toBe(384);
    expect(larguraPontosPapel(58)).toBe(384);
    expect(larguraPontosPapel(80)).toBe(576);
  });

  it('QR, logo e fonte crescem de P para G e cabem no papel', () => {
    for (const papelMm of [50, 58, 80] as const) {
      const p = medidasEtiqueta({ papelMm, logo: 'P', fonte: 'P', qr: 'P' });
      const g = medidasEtiqueta({ papelMm, logo: 'G', fonte: 'G', qr: 'G' });
      expect(g.qrMm).toBeGreaterThan(p.qrMm);
      expect(g.logoMm).toBeGreaterThan(p.logoMm);
      expect(g.fonteCodigoMm).toBeGreaterThanOrEqual(p.fonteCodigoMm);
      expect(g.qrMm).toBeLessThanOrEqual(g.utilMm);
      expect(g.logoMm).toBeLessThanOrEqual(g.utilMm);
    }
  });

  it('a fonte do código encolhe para um código de 6 caracteres caber na largura útil', () => {
    const quatro = medidasEtiqueta({ ...OPCOES_PADRAO, fonte: 'G' }, 4);
    const seis = medidasEtiqueta({ ...OPCOES_PADRAO, fonte: 'G' }, 6);
    expect(seis.fonteCodigoMm).toBeLessThan(quatro.fonteCodigoMm);
    expect(seis.fonteCodigoMm * 6 * 0.9).toBeLessThanOrEqual(seis.utilMm + 0.1);
  });
});
