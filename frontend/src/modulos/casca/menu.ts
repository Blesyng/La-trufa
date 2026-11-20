import type { LucideIcon } from 'lucide-react';
import type { GrupoMenu, PapelUsuario, RotaModulo } from '../tipos';

export const ORDEM_GRUPOS: readonly GrupoMenu[] = ['principal', 'producao', 'vendas', 'conta'];

export const ROTULO_GRUPO: Record<GrupoMenu, string> = {
  principal: 'Principal',
  producao: 'Produção',
  vendas: 'Vendas',
  conta: 'Conta',
};

export interface ItemNavegacao {
  caminho: string;
  rotulo: string;
  icone: LucideIcon;
  grupo: GrupoMenu;
  ordem: number;
  /** Recurso do plano que a rota exige (o item aparece, com marca de plano). */
  recurso?: string;
}

/**
 * Itens do menu que o papel pode ver, ordenados por grupo e depois por `ordem`.
 * Rota com `papeis` que não inclui o papel NÃO entra (não aparece no menu).
 */
export function itensDeMenu(rotas: RotaModulo[], papel: PapelUsuario | null): ItemNavegacao[] {
  const itens: ItemNavegacao[] = [];
  for (const rota of rotas) {
    if (!rota.menu) continue;
    if (rota.papeis && (!papel || !rota.papeis.includes(papel))) continue;
    itens.push({
      caminho: rota.caminho,
      rotulo: rota.menu.rotulo,
      icone: rota.menu.icone,
      grupo: rota.menu.grupo,
      ordem: rota.menu.ordem,
      ...(rota.recurso ? { recurso: rota.recurso } : {}),
    });
  }
  return itens.sort((a, b) => {
    const diferencaGrupo = ORDEM_GRUPOS.indexOf(a.grupo) - ORDEM_GRUPOS.indexOf(b.grupo);
    if (diferencaGrupo !== 0) return diferencaGrupo;
    if (a.ordem !== b.ordem) return a.ordem - b.ordem;
    return a.caminho.localeCompare(b.caminho);
  });
}

/** Agrupa itens já ordenados, mantendo a ordem dos grupos e sem grupos vazios. */
export function agruparPorGrupo(itens: ItemNavegacao[]): { grupo: GrupoMenu; rotulo: string; itens: ItemNavegacao[] }[] {
  return ORDEM_GRUPOS.map((grupo) => ({
    grupo,
    rotulo: ROTULO_GRUPO[grupo],
    itens: itens.filter((item) => item.grupo === grupo),
  })).filter((bloco) => bloco.itens.length > 0);
}
