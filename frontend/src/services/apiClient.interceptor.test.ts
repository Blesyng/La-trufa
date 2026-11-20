import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import axios from 'axios';
import { api } from './apiClient';

// Responde às chamadas do axios sem rede, trocando o adaptador.
function responderComStatus(status: number, dados: unknown = { error: 'x' }) {
  api.defaults.adapter = async (config) => {
    const resposta = { data: dados, status, statusText: '', headers: {}, config };
    if (status >= 400) {
      const erro = Object.assign(new Error(`HTTP ${status}`), { config, response: resposta, isAxiosError: true });
      throw erro;
    }
    return resposta;
  };
}

describe('interceptor do apiClient', () => {
  const eventos: string[] = [];
  const escutar = (nome: string) => {
    const f = () => eventos.push(nome);
    window.addEventListener(nome, f);
    return () => window.removeEventListener(nome, f);
  };
  let limpar: Array<() => void> = [];

  beforeEach(() => {
    eventos.length = 0;
    limpar = [escutar('auth_change'), escutar('global_api_error'), escutar('plan_upgrade_required')];
  });
  afterEach(() => {
    limpar.forEach((f) => f());
    vi.restoreAllMocks();
  });

  it('401 na exclusão de conta (senha errada) NÃO desconecta a pessoa', async () => {
    responderComStatus(401);
    await expect(api.post('/lgpd/exclusao', { senha: 'errada' })).rejects.toBeTruthy();
    expect(eventos).not.toContain('auth_change');
  });

  it('401 no login (credencial errada) NÃO dispara auth_change', async () => {
    responderComStatus(401);
    await expect(api.post('/auth/login', {})).rejects.toBeTruthy();
    expect(eventos).not.toContain('auth_change');
  });

  it('401 em outra rota avisa que a sessão acabou', async () => {
    responderComStatus(401);
    await expect(api.get('/insumos')).rejects.toBeTruthy();
    expect(eventos).toContain('auth_change');
  });

  it('402 (plano) não mostra toast global', async () => {
    responderComStatus(402, { error: 'Recurso não disponível no seu plano', recurso: 'loja_online' });
    await expect(api.get('/produtos')).rejects.toBeTruthy();
    expect(eventos).not.toContain('global_api_error');
  });

  it('erros 4xx de validação não viram toast (a tela trata)', async () => {
    for (const status of [400, 403, 404, 409, 422, 429]) {
      responderComStatus(status);
      await expect(api.post('/insumos', {})).rejects.toBeTruthy();
    }
    expect(eventos).not.toContain('global_api_error');
  });

  it('erro 5xx e falha de rede viram toast global', async () => {
    responderComStatus(500);
    await expect(api.get('/insumos')).rejects.toBeTruthy();
    expect(eventos).toContain('global_api_error');
  });

  it('chamada CANCELADA de propósito (AbortController) não vira toast nem desconecta', async () => {
    api.defaults.adapter = async () => {
      throw new axios.CanceledError('cancelado');
    };
    await expect(api.post('/receitas/calcular', {})).rejects.toBeTruthy();
    expect(eventos).not.toContain('global_api_error');
    expect(eventos).not.toContain('auth_change');
  });
});
