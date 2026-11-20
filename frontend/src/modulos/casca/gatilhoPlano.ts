import { api } from '../../services/apiClient';
import { statusHttp } from './servicos';

// Gancho do plano, instalado pela casca SEM alterar o apiClient. O apiClient trata 402
// como erro comum (toast). Este interceptor, registrado depois dele, vê o mesmo erro
// e abre o modal de planos. O evento 'plan_upgrade_required' (403 com upgrade_required,
// já disparado pelo apiClient) também abre o modal.

function recursoDoCorpo(corpo: unknown): string | null {
  if (typeof corpo !== 'object' || corpo === null) return null;
  const recurso = (corpo as { recurso?: unknown }).recurso;
  return typeof recurso === 'string' && recurso !== '' ? recurso : null;
}

/** Recurso exigido por uma resposta 402 (ou null). */
export function recursoDoErroDePlano(erro: unknown): string | null {
  if (typeof erro !== 'object' || erro === null) return null;
  const resposta = (erro as { response?: unknown }).response;
  if (typeof resposta !== 'object' || resposta === null) return null;
  return recursoDoCorpo((resposta as { data?: unknown }).data);
}

/**
 * Instala o gancho. Devolve a função que desfaz tudo (usada no cleanup do efeito).
 * `aoExigirPlano` recebe o recurso pedido (ou null quando a API não informou).
 */
export function instalarGanchoPlano(aoExigirPlano: (recurso: string | null) => void): () => void {
  const idInterceptor = api.interceptors.response.use(undefined, (erro: unknown) => {
    if (statusHttp(erro) === 402) aoExigirPlano(recursoDoErroDePlano(erro));
    return Promise.reject(erro);
  });

  const aoEvento = (evento: Event) => {
    const detalhe = evento instanceof CustomEvent ? recursoDoCorpo(evento.detail) : null;
    aoExigirPlano(detalhe);
  };
  window.addEventListener('plan_upgrade_required', aoEvento);

  return () => {
    api.interceptors.response.eject(idInterceptor);
    window.removeEventListener('plan_upgrade_required', aoEvento);
  };
}
