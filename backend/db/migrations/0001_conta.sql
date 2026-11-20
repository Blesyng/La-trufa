-- Migração 0001: conta (organizações, usuários, administração da plataforma,
-- revogação de sessão, logs e consentimento).
-- Sem seed: nenhum dado inicial e nenhuma senha padrão.
-- Superadmin fica em platform_admins, nunca em users.

CREATE TABLE organizations (
  id bigserial PRIMARY KEY,
  nome text NOT NULL,
  slug text NOT NULL UNIQUE,
  ativa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  email text NOT NULL,
  senha_hash text NOT NULL,
  nome text NOT NULL,
  papel text NOT NULL CHECK (papel IN ('owner', 'manager', 'staff')),
  email_confirmado_em timestamptz,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- E-mail único sem diferenciar maiúsculas e minúsculas (também serve de índice de busca por e-mail).
CREATE UNIQUE INDEX users_email_lower_uq ON users (lower(email));
CREATE INDEX users_organization_id_idx ON users (organization_id);

-- Administradores da plataforma: tabela separada de users, de propósito.
CREATE TABLE platform_admins (
  id bigserial PRIMARY KEY,
  email text NOT NULL,
  senha_hash text NOT NULL,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX platform_admins_email_lower_uq ON platform_admins (lower(email));

-- Tokens revogados (logout, troca de senha). Registros podem ser apagados após expira_em.
CREATE TABLE token_blacklist (
  id bigserial PRIMARY KEY,
  jti text NOT NULL UNIQUE,
  expira_em timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX token_blacklist_expira_em_idx ON token_blacklist (expira_em);

-- Ações de auditoria. organization_id é NULL em ações da plataforma.
CREATE TABLE activity_logs (
  id bigserial PRIMARY KEY,
  organization_id bigint REFERENCES organizations(id),
  user_id bigint REFERENCES users(id),
  acao text NOT NULL,
  detalhes jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX activity_logs_organization_id_idx ON activity_logs (organization_id);
CREATE INDEX activity_logs_user_id_idx ON activity_logs (user_id);

-- Registro de acesso (Marco Civil). Retenção de 6 meses: a limpeza usa o índice por criado_em.
CREATE TABLE access_logs (
  id bigserial PRIMARY KEY,
  user_id bigint REFERENCES users(id),
  ip text,
  user_agent text,
  rota text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX access_logs_criado_em_idx ON access_logs (criado_em);
CREATE INDEX access_logs_user_id_idx ON access_logs (user_id);

-- Consentimento: somente inserção. UPDATE e DELETE são bloqueados por trigger.
CREATE TABLE user_consents (
  id bigserial PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id),
  documento text NOT NULL,
  versao text NOT NULL,
  ip text,
  aceito_em timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX user_consents_user_id_idx ON user_consents (user_id);

CREATE FUNCTION bloqueia_alteracao_consentimento() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'user_consents é append-only: UPDATE e DELETE não são permitidos';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER user_consents_append_only
  BEFORE UPDATE OR DELETE ON user_consents
  FOR EACH ROW EXECUTE FUNCTION bloqueia_alteracao_consentimento();

-- Versões dos textos legais (termos, privacidade). Texto vigente = maior vigente_desde <= agora.
CREATE TABLE legal_documents (
  id bigserial PRIMARY KEY,
  tipo text NOT NULL,
  versao text NOT NULL,
  conteudo text NOT NULL,
  vigente_desde timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT legal_documents_tipo_versao_uq UNIQUE (tipo, versao)
);
