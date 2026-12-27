-- Askwarrant schema. Idempotent: safe to run on every boot.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS orgs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  email         text NOT NULL UNIQUE,
  name          text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- SSO-only users have no password. Guarded so boots don't take a table lock once it's done.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'users' AND column_name = 'password_hash' AND is_nullable = 'NO') THEN
    ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
  END IF;
END $$;
-- false when the email came from a provider that doesn't vouch for it; such users are never
-- matched by email, so they can't be taken over by, or squat on, someone else's address.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT true;

-- Google / Microsoft accounts linked to a user. Microsoft subjects are "tid:oid".
CREATE TABLE IF NOT EXISTS user_identities (
  provider   text NOT NULL CHECK (provider IN ('google','microsoft')),
  subject    text NOT NULL,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS user_identities_user_idx ON user_identities(user_id);

-- Which org a company's accounts join: Google Workspace domain (hd) or Microsoft tenant id (tid).
-- The provider proves the tenant, so new sign-ins from it join this org automatically.
CREATE TABLE IF NOT EXISTS org_sso (
  provider   text NOT NULL CHECK (provider IN ('google','microsoft')),
  tenant     text NOT NULL,
  org_id     uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, tenant)
);

-- Deactivated users can't sign in; their documents and history stay.
ALTER TABLE users ADD COLUMN IF NOT EXISTS deactivated_at timestamptz;

-- Admin invitations. Accepted by signing in with Google/Microsoft as that (verified) email,
-- or by opening the invite link and setting a password.
CREATE TABLE IF NOT EXISTS invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  email       text NOT NULL,
  role        text NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
  group_ids   uuid[] NOT NULL DEFAULT '{}',
  token       text NOT NULL UNIQUE,
  invited_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS invites_pending_email_idx ON invites (org_id, lower(email)) WHERE accepted_at IS NULL;

CREATE TABLE IF NOT EXISTS groups (
  id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  name   text NOT NULL,
  UNIQUE (org_id, name)
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id  uuid NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS documents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES orgs(id)  ON DELETE CASCADE,
  owner_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title        text NOT NULL,
  source_type  text NOT NULL CHECK (source_type IN ('markdown','pdf','text')),
  version      int  NOT NULL DEFAULT 1,
  content_hash text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, title)
);

-- A doc is readable by its owner, and by anyone named in doc_acl (directly or via a group).
CREATE TABLE IF NOT EXISTS doc_acl (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id   uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id  uuid REFERENCES users(id)  ON DELETE CASCADE,
  group_id uuid REFERENCES groups(id) ON DELETE CASCADE,
  CHECK ((user_id IS NOT NULL)::int + (group_id IS NOT NULL)::int = 1)
);
CREATE INDEX IF NOT EXISTS doc_acl_doc_idx   ON doc_acl(doc_id);
CREATE INDEX IF NOT EXISTS doc_acl_user_idx  ON doc_acl(user_id);
CREATE INDEX IF NOT EXISTS doc_acl_group_idx ON doc_acl(group_id);

-- 384 dims: matches the local embedder, and OpenAI text-embedding-3-* via the `dimensions` param.
CREATE TABLE IF NOT EXISTS chunks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  doc_id      uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  doc_version int  NOT NULL,
  ord         int  NOT NULL,
  heading     text,
  content     text NOT NULL,
  embedding   vector(384) NOT NULL,
  tsv         tsvector GENERATED ALWAYS AS (
                to_tsvector('english', coalesce(heading,'') || ' ' || content)
              ) STORED
);
CREATE INDEX IF NOT EXISTS chunks_doc_idx ON chunks(doc_id);
CREATE INDEX IF NOT EXISTS chunks_tsv_idx ON chunks USING gin(tsv);
-- NOTE: no ANN (HNSW/IVF) index on purpose. Retrieval always filters by ACL *first* and
-- scans only readable chunks exactly, so a permission filter can never starve top-k.
-- See README "What failed" before adding one.

CREATE TABLE IF NOT EXISTS messages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES orgs(id)  ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question      text NOT NULL,
  answer        text NOT NULL,
  citations     jsonb NOT NULL DEFAULT '[]',
  refused       boolean NOT NULL DEFAULT false,
  verification  jsonb,
  trace_id      text NOT NULL,
  model         text,
  latency_ms    int,
  retrieval_ms  int,
  tokens_in     int NOT NULL DEFAULT 0,
  tokens_out    int NOT NULL DEFAULT 0,
  cost_usd      double precision NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_org_created_idx ON messages(org_id, created_at DESC);

CREATE TABLE IF NOT EXISTS feedback (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
  value      smallint NOT NULL CHECK (value IN (-1, 1)),
  comment    text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id)
);

-- ── Privacy ──
-- ai_policy: which AI services may see this workspace's text (see src/lib/ai-policy.ts).
-- history_days: delete questions and answers after this many days; null keeps them.
-- question_review_since: admins can read questions asked from this moment on; null = they can't.
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS ai_policy text NOT NULL DEFAULT 'any' CHECK (ai_policy IN ('any','no_training','local'));
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS history_days int CHECK (history_days IN (30, 90));
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS question_review_since timestamptz;
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS admins_require_sso boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS messages_user_created_idx ON messages(user_id, created_at DESC);

-- Who has seen a document's text, for its owner. 'answer' = an answer cited it; 'opened' = they
-- opened a cited passage. Never records the question.
CREATE TABLE IF NOT EXISTS doc_access (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_id     uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  how        text NOT NULL CHECK (how IN ('answer','opened')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS doc_access_doc_idx ON doc_access(doc_id, created_at DESC);
CREATE INDEX IF NOT EXISTS doc_access_user_idx ON doc_access(user_id);

-- ── Email links ──
-- One-time links sent by email: 'signup' creates an account, 'reset' sets a new password. 'note' is
-- an email with no link in it, kept only to count how many emails an address was sent.
-- The link's token is stored hashed, so reading this table doesn't let anyone use a link.
CREATE TABLE IF NOT EXISTS email_links (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       text NOT NULL CHECK (kind IN ('signup','reset','note')),
  email      text NOT NULL,
  token_hash text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);
CREATE INDEX IF NOT EXISTS email_links_email_idx ON email_links(email, created_at DESC);

-- Sessions begun before this moment are signed out. Set when a password is reset.
ALTER TABLE users ADD COLUMN IF NOT EXISTS sessions_valid_from timestamptz;

-- ── Public demo ──
-- Questions asked on /try each day (a count only), so visitors can't use up the AI quota.
CREATE TABLE IF NOT EXISTS demo_usage (
  day date PRIMARY KEY,
  n   int NOT NULL
);

-- ── Conversations ──
-- Everything from here on must stay additive: preview deployments can share the live database, so the
-- previous release has to keep working against it.
CREATE TABLE IF NOT EXISTS conversations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES orgs(id)  ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS conversations_user_idx ON conversations(user_id, updated_at DESC);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS conversation_id uuid REFERENCES conversations(id) ON DELETE CASCADE;
-- What was searched for when a follow-up was rewritten to stand alone; null when the question was used as is.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS search_query text;
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages(conversation_id, created_at);

-- ── Search by meaning ──
-- Which embedder made a passage's vector. Vectors from different ones can't be compared, so search only
-- ranks by meaning the passages that match the question's embedder; keywords still find the rest.
ALTER TABLE chunks ADD COLUMN IF NOT EXISTS embed_model text NOT NULL DEFAULT 'local';
CREATE INDEX IF NOT EXISTS chunks_embed_model_idx ON chunks(org_id, embed_model);

-- ── Document versions ──
-- The text of each version, and the file it came from when there was one. Same readers as the document.
CREATE TABLE IF NOT EXISTS doc_versions (
  doc_id      uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version     int  NOT NULL,
  source_type text NOT NULL,
  markdown    text NOT NULL,
  file_name   text,
  mime        text,
  file        bytea,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (doc_id, version)
);
-- Word, web pages and spreadsheets-as-text joined PDF, Markdown and plain text.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'documents_source_type_check2') THEN
    ALTER TABLE documents DROP CONSTRAINT IF EXISTS documents_source_type_check;
    ALTER TABLE documents ADD CONSTRAINT documents_source_type_check2 CHECK (source_type IN ('markdown','pdf','text','docx','html','notion','slack','drive'));
  END IF;
END $$;

-- ── Uploads ──
-- A file sent in parts (hosts cap request size), then read and indexed after the reply. Cleared within a day.
CREATE TABLE IF NOT EXISTS uploads (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES orgs(id)  ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       text NOT NULL,
  mime       text NOT NULL,
  size       int  NOT NULL,
  title      text NOT NULL,
  group_ids  uuid[] NOT NULL DEFAULT '{}',
  status     text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending','queued','working','done','failed')),
  attempts   int  NOT NULL DEFAULT 0,
  started_at timestamptz,
  result     jsonb,
  error      text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS uploads_user_idx ON uploads(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS upload_parts (
  upload_id uuid NOT NULL REFERENCES uploads(id) ON DELETE CASCADE,
  n         int  NOT NULL,
  data      bytea NOT NULL,
  PRIMARY KEY (upload_id, n)
);

-- ── Documents brought in from other apps ── (see connections, below)
ALTER TABLE documents ADD COLUMN IF NOT EXISTS external_id text;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS external_version text;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS external_url text;

-- ── Rate limits ── (keys are hashed; see src/lib/ratelimit.ts)
CREATE TABLE IF NOT EXISTS rate_limits (
  key      text PRIMARY KEY,
  count    int NOT NULL,
  reset_at timestamptz NOT NULL
);

-- When an invite was last emailed; null if it only has a link to copy.
ALTER TABLE invites ADD COLUMN IF NOT EXISTS emailed_at timestamptz;

-- ── Activity log ──
-- What admins changed, for the other admins. Names are kept as they were, so deleting an account
-- doesn't erase what it did. Never holds document text, questions, or a private document's title.
CREATE TABLE IF NOT EXISTS audit_log (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  actor_name text NOT NULL,
  action     text NOT NULL,
  detail     text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_org_idx ON audit_log(org_id, created_at DESC);

-- ── API keys ── (only a hash is stored; a key acts as the person who made it)
CREATE TABLE IF NOT EXISTS api_keys (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         text NOT NULL,
  token_hash   text NOT NULL UNIQUE,
  hint         text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS api_keys_user_idx ON api_keys(user_id);

-- ── Connected apps ──
-- Notion, Slack and Google Drive. secret_enc is encrypted with a key derived from AUTH_SECRET.
CREATE TABLE IF NOT EXISTS connections (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES orgs(id)  ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider      text NOT NULL CHECK (provider IN ('notion','slack','drive')),
  name          text NOT NULL,
  secret_enc    text NOT NULL,
  config        jsonb NOT NULL DEFAULT '{}',
  group_ids     uuid[] NOT NULL DEFAULT '{}',
  syncing_until timestamptz,
  synced_at     timestamptz,
  problem       text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connections_user_idx ON connections(user_id);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS connection_id uuid REFERENCES connections(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS documents_external_idx ON documents(connection_id, external_id) WHERE connection_id IS NOT NULL;

-- ── Billing ── (only used when Stripe is set up; see src/lib/billing.ts)
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'free';
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS stripe_customer text;
ALTER TABLE orgs ADD COLUMN IF NOT EXISTS stripe_subscription text;
