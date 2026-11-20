import { listarConsentimentos, obterDocumentoVigente, registrarConsentimento } from './servicos';

// R-050: o aceite de Termos e Privacidade do cadastro é só uma caixa na tela; o registro
// em user_consents exige sessão. Por isso ele é gravado no primeiro acesso logado.
// Tipos reais do backend: 'termos_uso' e 'politica_privacidade' (a spec citava /termos
// e /privacidade, que não existem no backend).
export const DOCUMENTOS_LEGAIS = ['termos_uso', 'politica_privacidade'] as const;

// Cada usuário é tratado uma vez por carregamento do app (StrictMode roda efeitos duas
// vezes; sem isso o aceite sairia duplicado).
const usuariosTratados = new Set<string>();

/**
 * Registra o aceite dos documentos vigentes que ainda não constam para o usuário.
 * NUNCA lança erro para a tela: qualquer falha (rede, 404 de documento, 401) é ignorada,
 * porque o aceite não pode bloquear o uso do sistema.
 */
export async function registrarAceitesPendentes(chaveUsuario: string): Promise<void> {
  if (usuariosTratados.has(chaveUsuario)) return;
  usuariosTratados.add(chaveUsuario);

  let jaAceitos: { documento: string; versao: string }[];
  try {
    jaAceitos = await listarConsentimentos();
  } catch {
    return;
  }

  for (const tipo of DOCUMENTOS_LEGAIS) {
    try {
      const documento = await obterDocumentoVigente(tipo);
      if (!documento.versao) continue;
      const aceito = jaAceitos.some((c) => c.documento === documento.tipo && c.versao === documento.versao);
      if (!aceito) await registrarConsentimento(documento.tipo, documento.versao);
    } catch {
      // Documento ainda não publicado (404) ou falha pontual: ignora e segue.
    }
  }
}

/** Só para testes: esquece quais usuários já foram tratados nesta carga da página. */
export function esquecerUsuariosTratados(): void {
  usuariosTratados.clear();
}
