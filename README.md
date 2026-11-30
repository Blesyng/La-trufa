# La Truffa Doces — Sistema de Gestão, Dindim, Sorvetes & Fidelidade (V1.1 Consolidada)

Sistema consolidado de gestão de custo, precificação, produção em lote (freezer), pedidos delivery, **Cartão Fidelidade Digital (QR Code fixo + código de 4 dígitos)** e **Loja Pública**, construído sobre a arquitetura modular do `ladoces-saas` (Express 5 + PostgreSQL 15 + React 19 + TypeScript + Vite + Tailwind v4).

---

## 1. Requisitos
- **Docker** + **Docker Compose** (v2+) — forma recomendada.
- Para rodar fora do Docker: **Node.js 20+**, **npm** e **PostgreSQL 15+**.

## 2. Instalação
```bash
git clone git@github.com:Blesyng/La-trufa.git
cd La-trufa
git checkout integration/v1.1-consolidacao
```

## 3. Configuração do ambiente
- Copie o arquivo de exemplo de variáveis de ambiente:
```bash
cp .env.example .env
```

## 4. Configuração do `.env`
Edite o `.env` na raiz com suas credenciais locais (nunca commite o `.env` no Git):
- `DB_USER`, `DB_PASSWORD`, `DB_NAME`: usuário, senha e nome do banco PostgreSQL.
- `TOKEN_SECRET` e `REFRESH_SECRET`: chaves aleatórias longas para JWT.
- `COOKIE_SECURE=false` **apenas** se acessar em `http://localhost` sem HTTPS. Em produção com HTTPS, mantenha `true`.

## 5. Inicialização do banco
Com Docker Compose, o PostgreSQL sobe automaticamente com healthcheck:
```bash
docker compose up -d db
```

## 6. Execução das migrations
As migrations (`backend/db/migrations/0001_*.sql` até `0013_fidelidade.sql`) **rodam automaticamente no boot do backend** (`AUTO_MIGRATE` ativo por padrão).  
Para rodar manualmente:
```bash
docker compose exec backend node db/migrate.js
```

## 7. Inicialização do sistema
Suba toda a stack (PostgreSQL + Backend + Frontend Nginx):
```bash
docker compose up -d --build
```

## 8. Acesso ao frontend
- Painel principal: `http://localhost:5180`
- Cartão Fidelidade (QR Code público): `http://localhost:5180/fidelidade`
- Loja Pública (catálogo): `http://localhost:5180/loja`
- Painel Fidelidade & Impressão de Etiquetas A4: `http://localhost:5180/fidelidade-painel`

## 9. Acesso ao backend
- API REST: `http://localhost:3100/api`
- Healthcheck real (testa PostgreSQL): `http://localhost:3100/api/health`

## 10. Comandos de teste
```bash
# Testes automatizados do backend (sobe Postgres descartável via Docker)
npm --prefix backend test

# Testes unitários do frontend
npm --prefix frontend run test:run
```

## 11. Comandos de build
```bash
# Validação TypeScript + build de produção do frontend
npm --prefix frontend run build
```

## 12. Como parar os serviços
```bash
docker compose down
```

## 13. Como reiniciar
```bash
docker compose restart
```

## 14. Como realizar backup
Use o script seguro que valida o dump (> 0 bytes) antes de rotacionar backups antigos:
```bash
./scripts/backup-db.sh ./backups-db
```

## 15. Como restaurar backup
```bash
gunzip -c ./backups-db/backup_ladoces_YYYYMMDDTHHMMSSZ.sql.gz | docker compose exec -T db psql -U "$DB_USER" -d "$DB_NAME"
```

## 16. Solução dos problemas mais comuns
- **Login não persiste em `http://localhost` ou IP local:** defina `COOKIE_SECURE=false` no `.env` e reinicie o `backend`.
- **Erro `relation "..." does not exist`:** verifique se o container `db` está `healthy` e reinicie o `backend` (`docker compose restart backend`) para rodar `migrar()`.
- **Rate limit bloqueando todos os usuários atrás de proxy/nginx:** confirme `TRUST_PROXY=1` no `docker-compose.yml`.

---

## Documentação Adicional
- Índice completo: [docs/INDEX.md](./docs/INDEX.md)
- Plano Dindim, Sorvetes & Fidelidade: [docs/projeto-dindim-fidelidade.md](./docs/projeto-dindim-fidelidade.md)
- Diagnóstico de branches: [docs/diagnostico-branches-v1.1.md](./docs/diagnostico-branches-v1.1.md)
- Identidade visual: [docs/identidade-visual/README.md](./docs/identidade-visual/README.md)
