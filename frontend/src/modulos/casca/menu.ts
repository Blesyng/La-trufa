import { ClipboardList, House, ShoppingCart, Wallet, type LucideIcon } from 'lucide-react';
import type { GrupoMenu, PapelUsuario, RotaModulo } from '../tipos';

export const ORDEM_GRUPOS: readonly GrupoMenu[] = ['principal', 'vendas', 'producao', 'conta'];

export const ROTULO_GRUPO: Record<GrupoMenu, string> = {
  principal: 'Principal',
  producao: 'Produção e custos',
  vendas: 'Dia a dia',
  conta: 'Conta',
};

/**
 * Caminhos que continuam existindo como rota, mas NÃO aparecem em nenhum menu (v1.2:
 * "só a Camila", sem equipe e sem loja pública por ora). Para voltar, é só tirar daqui.
 */
export const CAMINHOS_ESCONDIDOS: readonly string[] = ['/equipe', '/loja'];

/**
 * Atalhos fixos da barra inferior do celular, na ordem. Cada slot só aparece se a rota
 * existir e estiver visível no menu: módulos novos (/financeiro, ...) se encaixam sozinhos
 * ao registrar a rota com `menu`. Tudo que não é slot vai para a folha "Mais".
 */
export const SLOTS_BARRA: readonly { caminho: string; rotulo: string; icone: LucideIcon }[] = [
  { caminho: '/', rotulo: 'Início', icone: House },
  { caminho: '/vender', rotulo: 'Vender', icone: ShoppingCart },
  { caminho: '/encomendas', rotulo: 'Encomendas', icone: ClipboardList },
  { caminho: '/financeiro', rotulo: 'Financeiro', icone: Wallet },
];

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
    if (CAMINHOS_ESCONDIDOS.includes(rota.caminho)) continue;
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

/** Separa os itens entre a barra inferior (slots fixos que existem) e a folha "Mais" (o resto). */
export function dividirBarraInferior(itens: ItemNavegacao[]): {
  barra: { caminho: string; rotulo: string; icone: LucideIcon }[];
  mais: ItemNavegacao[];
} {
  const existentes = new Set(itens.map((item) => item.caminho));
  const barra = SLOTS_BARRA.filter((slot) => existentes.has(slot.caminho)).map((slot) => ({ ...slot }));
  const naBarra = new Set(barra.map((slot) => slot.caminho));
  return { barra, mais: itens.filter((item) => !naBarra.has(item.caminho)) };
}
