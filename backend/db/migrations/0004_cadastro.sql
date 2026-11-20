-- Migração 0004: cadastro com confirmação de e-mail, recuperação de senha e log de e-mails (A8).
-- Sem BEGIN/COMMIT: a transação é do runner (db/migrate.js).

-- Revogação de sessões: access e refresh com iat anterior a este instante são recusados
-- (ver middlewares/auth.js). Contas que já existiam recebem o instante da aplicação desta migração.
ALTER TABLE users ADD COLUMN sessoes_validas_desde timestamptz NOT NULL DEFAULT now();

-- Contas criadas antes do A8 não passam pela confirmação: ficam confirmadas na data de criação.
-- Sem isto, o deploy trancaria para fora os lojistas que já usam o sistema.
UPDATE users SET email_confirmado_em = created_at WHERE email_confirmado_em IS NULL;

-- Token de confirmação: guardado só como hash sha256. Uso único (usado_em) e validade de 24 h.
CREATE TABLE email_verification_tokens (
  id bigserial PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id),
  token_hash text NOT NULL UNIQUE,
  expira_em timestamptz NOT NULL,
  usado_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX email_verification_tokens_user_id_idx ON email_verification_tokens (user_id);
CREATE INDEX email_verification_tokens_expira_em_idx ON email_verification_tokens (expira_em);

-- Código de redefinição: guardado como HMAC-SHA256 (nunca em claro). 15 min, 5 tentativas, uso único.
CREATE TABLE password_reset_codes (
  id bigserial PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id),
  codigo_hash text NOT NULL,
  expira_em timestamptz NOT NULL,
  tentativas integer NOT NULL DEFAULT 0 CHECK (tentativas >= 0),
  usado_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX password_reset_codes_user_id_idx ON password_reset_codes (user_id);
CREATE INDEX password_reset_codes_expira_em_idx ON password_reset_codes (expira_em);

-- Registro de envios de e-mail. Nunca guarda o endereço em claro: só o sha256 do e-mail normalizado.
-- erro_resumo é um código curto (sem dado pessoal).
CREATE TABLE email_log (
  id bigserial PRIMARY KEY,
  organization_id bigint REFERENCES organizations(id),
  para_hash text NOT NULL,
  template text NOT NULL,
  status text NOT NULL CHECK (status IN ('enviado', 'falhou', 'descartado')),
  erro_resumo text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX email_log_organization_id_idx ON email_log (organization_id);
CREATE INDEX email_log_created_at_idx ON email_log (created_at);
