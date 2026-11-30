# Diagnóstico de Branches e Estratégia de Consolidação — `Blesyng/La-trufa`

> **Data:** 30/11/2026 | **Branch de consolidação:** `integration/v1.1-consolidacao` (baseada em `feat/dindim-sorvetes-base`)

## 1. Inventário de Branches Remotas

| Branch | Commit HEAD | Papel / Conteúdo | Histórico compatível com `feat/dindim-sorvetes-base`? | Recomendação |
| :--- | :--- | :--- | :--- | :--- |
| `feat/dindim-sorvetes-base` | `6cd3a00` | Base modular nova (`ladoces-saas`: Express 5 + PostgreSQL 15 + React 19 + Vite + Tailwind v4, 12 migrações, motor em centavos, plano dindim/sorvetes/fidelidade). | Sim (é a base) | **Manter** como base da nova arquitetura e alvo do PR de consolidação. |
| `v1.1` | `1aacbb8` | Sistema legado em produção na TV box (`la-trufa`: Express 5 + HTML único `la-doces-app.html` + `telegram-agent.js` + `backup_db.sh`). | **Não** (*unrelated histories*) | **Manter** congelada até concluir o resgate de dados da TV box e validar a troca. |
| `main` | `7fb104b` | Linha principal antiga do legado `la-trufa`. | **Não** (*unrelated histories*) | **Manter** até a migração final; depois promover a nova arquitetura. |
| `first` | `ea9e937` | MVP inicial (PR #1 fechado/histórico, HTML client-side). | **Não** | **Arquivar / remover** apenas após validar a consolidação. |
| `dependabot/npm_and_yarn/*` (5 branches) | `b355ba3`, `4336e83`, `b20bab7`, `0636cf8`, `7f2c8fa` | PRs #2..#9 de atualização de dependências do legado (`body-parser`, `qs`, `tar`, `brace-expansion`). | **Não** (apontam para árvore legada) | **Fechar/remover** quando o legado for aposentado; não aplicar na árvore nova. |

## 2. Por que o PR aponta para `feat/dindim-sorvetes-base` e não para `v1.1`
- `v1.1` e `feat/dindim-sorvetes-base` possuem **históricos Git completamente independentes** (*unrelated histories*): `v1.1` é um monólito HTML único na raiz, enquanto `feat/dindim-sorvetes-base` é o monorepo `backend/` + `frontend/` com 12 migrações SQL.
- Abrir PR contra `v1.1` causaria conflito total em 100% dos arquivos e quebraria a instância legada que ainda roda na TV box.
- Portanto, o PR de `integration/v1.1-consolidacao` é direcionado a `feat/dindim-sorvetes-base` para revisão segura sem risco à operação atual.
