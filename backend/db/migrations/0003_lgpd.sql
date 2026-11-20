-- Migração 0003: LGPD (pedidos do titular e anonimização de conta).
-- Sem seed: nenhum dado inicial. Aceites continuam em user_consents (0001, append-only).
-- A anonimização mantém a linha de users (id) para preservar pedidos, financeiro e logs
-- sem dado pessoal; por isso não há exclusão física de usuário.

-- Momento em que os dados pessoais do usuário foram anonimizados (NULL = conta não anonimizada).
ALTER TABLE users ADD COLUMN anonimizado_em timestamptz;

CREATE INDEX users_anonimizado_em_idx ON users (anonimizado_em) WHERE anonimizado_em IS NOT NULL;

-- Pedidos do titular (acesso, correção, exclusão, portabilidade). Guardados mesmo após a anonimização.
CREATE TABLE data_subject_requests (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  user_id bigint NOT NULL REFERENCES users(id),
  tipo text NOT NULL CHECK (tipo IN ('acesso', 'correcao', 'exclusao', 'portabilidade')),
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'atendido')),
  created_at timestamptz NOT NULL DEFAULT now(),
  atendido_em timestamptz,
  CONSTRAINT data_subject_requests_atendido_ck CHECK ((status = 'atendido') = (atendido_em IS NOT NULL))
);

CREATE INDEX data_subject_requests_organization_id_idx ON data_subject_requests (organization_id);
CREATE INDEX data_subject_requests_user_id_idx ON data_subject_requests (user_id);
