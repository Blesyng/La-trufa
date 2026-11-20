import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../services/apiClient';
import { instalarGanchoPlano, recursoDoErroDePlano } from './gatilhoPlano';
import { instalarApi, prepararAmbiente } from './auxiliaresTeste';

describe('gancho de plano (402 e evento de upgrade)', () => {
  beforeEach(() => prepararAmbiente());

  it('recursoDoErroDePlano lê o recurso do corpo de um 402 e ignora o resto', () => {
    const erro402 = { response: { status: 402, data: { error: 'x', recurso: 'pdv' } } };
    expect(recursoDoErroDePlano(erro402)).toBe('pdv');
    expect(recursoDoErroDePlano({ response: { data: { error: 'sem recurso' } } })).toBeNull();
    expect(recursoDoErroDePlano(null)).toBeNull();
  });

  it('um 402 de qualquer chamada chama o callback com o recurso', async () => {
    instalarApi({ 'GET /x': { status: 402, corpo: { error: 'Recurso indisponível', recurso: 'delivery_hub' } } });
    const aoExigir = vi.fn();
    const desfazer = instalarGanchoPlano(aoExigir);
    await api.get('/x').catch(() => undefined);
    expect(aoExigir).toHaveBeenCalledWith('delivery_hub');
    desfazer();
  });

  it('erro que não é 402 não abre o modal', async () => {
    instalarApi({ 'GET /y': { status: 500, corpo: {} } });
    const aoExigir = vi.fn();
    const desfazer = instalarGanchoPlano(aoExigir);
    await api.get('/y').catch(() => undefined);
    expect(aoExigir).not.toHaveBeenCalled();
    desfazer();
  });

  it('o evento plan_upgrade_required (403 com upgrade_required) também abre o modal', () => {
    const aoExigir = vi.fn();
    const desfazer = instalarGanchoPlano(aoExigir);
    window.dispatchEvent(new CustomEvent('plan_upgrade_required', { detail: { recurso: 'loja_online' } }));
    expect(aoExigir).toHaveBeenCalledWith('loja_online');
    desfazer();
  });

  it('depois de desfeito, nem 402 nem evento chamam o callback', async () => {
    instalarApi({ 'GET /z': { status: 402, corpo: { recurso: 'pdv' } } });
    const aoExigir = vi.fn();
    const desfazer = instalarGanchoPlano(aoExigir);
    desfazer();
    await api.get('/z').catch(() => undefined);
    window.dispatchEvent(new CustomEvent('plan_upgrade_required', { detail: {} }));
    expect(aoExigir).not.toHaveBeenCalled();
  });
});
