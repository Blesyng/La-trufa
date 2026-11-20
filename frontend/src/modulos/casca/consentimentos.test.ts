import { beforeEach, describe, expect, it } from 'vitest';
import { contarChamadas, instalarApi, prepararAmbiente, ultimoCorpo, type Roteiro } from './auxiliaresTeste';
import { registrarAceitesPendentes } from './consentimentos';

const DOCS_VIGENTES: Roteiro = {
  'GET /lgpd/documentos/termos_uso': { status: 200, corpo: { tipo: 'termos_uso', versao: 'v2', conteudo: 'x' } },
  'GET /lgpd/documentos/politica_privacidade': { status: 200, corpo: { tipo: 'politica_privacidade', versao: 'v1', conteudo: 'y' } },
};

describe('aceite de documentos legais no primeiro acesso (R-050)', () => {
  beforeEach(() => prepararAmbiente());

  it('registra os dois documentos vigentes quando o usuário ainda não aceitou', async () => {
    const registro = instalarApi({
      ...DOCS_VIGENTES,
      'GET /lgpd/consentimentos': { status: 200, corpo: { items: [], total: 0 } },
      'POST /lgpd/consentimentos': { status: 201, corpo: { consentimento: {} } },
    });
    await registrarAceitesPendentes('usuario-1');
    expect(contarChamadas(registro, 'POST', '/lgpd/consentimentos')).toBe(2);
    expect(ultimoCorpo(registro, 'POST', '/lgpd/consentimentos')).toEqual({ documento: 'politica_privacidade', versao: 'v1' });
  });

  it('não repete o aceite de quem já tem a mesma versão', async () => {
    const registro = instalarApi({
      ...DOCS_VIGENTES,
      'GET /lgpd/consentimentos': {
        status: 200,
        corpo: { items: [{ documento: 'termos_uso', versao: 'v2', aceito_em: '2026-01-01' }], total: 1 },
      },
      'POST /lgpd/consentimentos': { status: 201, corpo: {} },
    });
    await registrarAceitesPendentes('usuario-2');
    expect(contarChamadas(registro, 'POST', '/lgpd/consentimentos')).toBe(1);
    expect(ultimoCorpo(registro, 'POST', '/lgpd/consentimentos')).toEqual({ documento: 'politica_privacidade', versao: 'v1' });
  });

  it('aceite de versão antiga não vale: a versão vigente é registrada de novo', async () => {
    const registro = instalarApi({
      ...DOCS_VIGENTES,
      'GET /lgpd/consentimentos': {
        status: 200,
        corpo: { items: [{ documento: 'termos_uso', versao: 'v1' }], total: 1 },
      },
      'POST /lgpd/consentimentos': { status: 201, corpo: {} },
    });
    await registrarAceitesPendentes('usuario-3');
    expect(contarChamadas(registro, 'POST', '/lgpd/consentimentos')).toBe(2);
  });

  it('documento ainda não publicado (404) é ignorado e o outro segue', async () => {
    const registro = instalarApi({
      'GET /lgpd/documentos/termos_uso': { status: 404, corpo: { error: 'Documento não encontrado' } },
      'GET /lgpd/documentos/politica_privacidade': DOCS_VIGENTES['GET /lgpd/documentos/politica_privacidade'],
      'GET /lgpd/consentimentos': { status: 200, corpo: { items: [], total: 0 } },
      'POST /lgpd/consentimentos': { status: 201, corpo: {} },
    });
    await expect(registrarAceitesPendentes('usuario-4')).resolves.toBeUndefined();
    expect(contarChamadas(registro, 'POST', '/lgpd/consentimentos')).toBe(1);
  });

  it('falha de rede ao listar aceites não bloqueia nem lança erro', async () => {
    const registro = instalarApi({
      'GET /lgpd/consentimentos': { status: 500, corpo: {} },
      ...DOCS_VIGENTES,
    });
    await expect(registrarAceitesPendentes('usuario-5')).resolves.toBeUndefined();
    expect(contarChamadas(registro, 'POST', '/lgpd/consentimentos')).toBe(0);
  });

  it('falha ao gravar um aceite não impede o outro de ser gravado', async () => {
    const registro = instalarApi({
      ...DOCS_VIGENTES,
      'GET /lgpd/consentimentos': { status: 200, corpo: { items: [], total: 0 } },
      'POST /lgpd/consentimentos': { status: 500, corpo: {} },
    });
    await expect(registrarAceitesPendentes('usuario-6')).resolves.toBeUndefined();
    expect(contarChamadas(registro, 'POST', '/lgpd/consentimentos')).toBe(2);
  });

  it('cada usuário é tratado uma vez por carregamento (StrictMode não duplica o aceite)', async () => {
    const registro = instalarApi({
      ...DOCS_VIGENTES,
      'GET /lgpd/consentimentos': { status: 200, corpo: { items: [], total: 0 } },
      'POST /lgpd/consentimentos': { status: 201, corpo: {} },
    });
    await registrarAceitesPendentes('usuario-7');
    await registrarAceitesPendentes('usuario-7');
    expect(contarChamadas(registro, 'GET', '/lgpd/consentimentos')).toBe(1);
    expect(contarChamadas(registro, 'POST', '/lgpd/consentimentos')).toBe(2);
  });
});
