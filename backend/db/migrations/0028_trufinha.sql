-- Migração 0028: Trufinha, assistente global (conversas, mensagens e ações propostas/executadas).
--
-- Não guarda áudio, só a transcrição. Retenção de 30 dias feita pela aplicação
-- (modulos/trufinha/retencao.js). Escrita do assistente é sempre PROPOSTA até a usuária confirmar.
-- Sem BEGIN/COMMIT: a transação é do runner (db/migrate.js).

CREATE TABLE trufinha_conversas (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  user_id bigint NOT NULL REFERENCES users(id),
  titulo text NOT NULL DEFAULT 'Nova conversa',
  criada_em timestamptz NOT NULL DEFAULT now(),
  atualizada_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX trufinha_conversas_org_criada_idx ON trufinha_conversas (organization_id, criada_em);
CREATE INDEX trufinha_conversas_usuario_idx ON trufinha_conversas (organization_id, user_id, atualizada_em DESC);

CREATE TABLE trufinha_mensagens (
  id bigserial PRIMARY KEY,
  conversa_id bigint NOT NULL REFERENCES trufinha_conversas(id) ON DELETE CASCADE,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  papel text NOT NULL CHECK (papel IN ('usuario', 'assistente')),
  texto text NOT NULL,
  acao_ids integer[] NOT NULL DEFAULT '{}',
  criada_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX trufinha_mensagens_conversa_idx ON trufinha_mensagens (conversa_id, id);
CREATE INDEX trufinha_mensagens_org_criada_idx ON trufinha_mensagens (organization_id, criada_em);

CREATE TABLE trufinha_acoes (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  user_id bigint NOT NULL REFERENCES users(id),
  conversa_id bigint REFERENCES trufinha_conversas(id) ON DELETE SET NULL,
  ferramenta text NOT NULL,
  entrada jsonb NOT NULL DEFAULT '{}'::jsonb,
  resumo text NOT NULL,
  detalhes jsonb NOT NULL DEFAULT '[]'::jsonb,
  antes jsonb,
  efeito jsonb,
  status text NOT NULL DEFAULT 'proposta' CHECK (status IN ('proposta', 'executada', 'recusada', 'desfeita', 'falhou')),
  erro text,
  modulos_afetados text[] NOT NULL DEFAULT '{}',
  criada_em timestamptz NOT NULL DEFAULT now(),
  executada_em timestamptz,
  desfeita_em timestamptz
);

CREATE INDEX trufinha_acoes_org_criada_idx ON trufinha_acoes (organization_id, criada_em DESC);
CREATE INDEX trufinha_acoes_conversa_idx ON trufinha_acoes (conversa_id);
