import type { ComponentType, LazyExoticComponent } from 'react';
import type { LucideIcon } from 'lucide-react';

/**
 * Contrato dos módulos do frontend. Cada pasta `src/modulos/<nome>/` expõe um arquivo
 * `rotas.tsx` com `export const rotas: RotaModulo[] = [...]`. A casca do aplicativo
 * (módulo `casca`) descobre todos eles sozinha com `import.meta.glob`, então criar um
 * módulo novo não exige editar nenhum arquivo compartilhado.
 *
 * Use componentes preguiçosos: `const Tela = lazy(() => import('./Tela'))`.
 */
export type PapelUsuario = 'owner' | 'manager' | 'staff';

export type GrupoMenu = 'principal' | 'producao' | 'vendas' | 'conta';

export interface ItemMenu {
  rotulo: string;
  icone: LucideIcon;
  grupo: GrupoMenu;
  /** Menor aparece primeiro dentro do grupo. */
  ordem: number;
}

export interface RotaModulo {
  /** Caminho absoluto, ex.: '/insumos' ou '/insumos/:id'. */
  caminho: string;
  elemento: LazyExoticComponent<ComponentType>;
  /** Sem login (entrada, vitrine pública). Padrão: exige login. */
  publica?: boolean;
  /** Sem menu nem layout do aplicativo (telas de entrada). Padrão: dentro da casca. */
  semCasca?: boolean;
  /** Papéis que acessam. Omitido = todo usuário autenticado. */
  papeis?: PapelUsuario[];
  /** Recurso do plano exigido (ex.: 'loja_online'). Sem ele, mostra a tela de upgrade. */
  recurso?: string;
  /** Título da aba. Se omitido, usa o rótulo do menu. */
  titulo?: string;
  /** Aparece no menu quando definido. Rotas com parâmetro (:id) não devem ter menu. */
  menu?: ItemMenu;
}
