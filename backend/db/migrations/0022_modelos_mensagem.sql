-- Migração 0022: modelos de mensagem de WhatsApp da loja (título para escolher, texto para enviar).
-- Sem BEGIN/COMMIT: a transação é do runner (db/migrate.js).
CREATE TABLE modelos_mensagem (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  titulo text NOT NULL CHECK (char_length(btrim(titulo)) BETWEEN 1 AND 60),
  texto text NOT NULL CHECK (char_length(btrim(texto)) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX modelos_mensagem_org_idx ON modelos_mensagem (organization_id, id);
