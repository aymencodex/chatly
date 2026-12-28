CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS verification_codes (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL);
ALTER TABLE users ADD COLUMN IF NOT EXISTS username text UNIQUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name text;
CREATE TABLE IF NOT EXISTS reset_codes (LIKE verification_codes INCLUDING ALL);
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone text UNIQUE;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS device text NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE IF NOT EXISTS phone_codes (LIKE verification_codes INCLUDING ALL);
ALTER TABLE phone_codes ADD COLUMN IF NOT EXISTS phone text;
CREATE TABLE IF NOT EXISTS conversations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pair text NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (conversation_id, user_id));
CREATE TABLE IF NOT EXISTS messages (
  seq bigserial PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id uuid NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sender_id, client_id));
CREATE INDEX IF NOT EXISTS messages_conv ON messages(conversation_id, seq);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS read_at timestamptz;
CREATE TABLE IF NOT EXISTS friendships (a uuid REFERENCES users(id) ON DELETE CASCADE, b uuid REFERENCES users(id) ON DELETE CASCADE, accepted boolean NOT NULL DEFAULT false, PRIMARY KEY (a, b));
CREATE TABLE IF NOT EXISTS blocks (a uuid REFERENCES users(id) ON DELETE CASCADE, b uuid REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (a, b));
ALTER TABLE friendships ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar text;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS media text;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS opened_at timestamptz;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE conversation_members ADD COLUMN IF NOT EXISTS admin boolean NOT NULL DEFAULT false;
ALTER TABLE conversation_members ADD COLUMN IF NOT EXISTS read_seq bigint NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_search boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS notifications (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public_keys (user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, key text NOT NULL);
-- Chatly 1.6.x: صندوق مفاتيح مشفر بكلمة المرور (لا يستطيع الخادم فتحه) + مسح المحادثة لكل مستخدم
CREATE TABLE IF NOT EXISTS key_boxes (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  blob text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS files (id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, data bytea NOT NULL);

-- Chatly 1.5: multi-device E2E, messaging, management, calls, push
CREATE TABLE IF NOT EXISTS device_keys (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id text NOT NULL,
  key text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, device_id));
ALTER TABLE messages ADD COLUMN IF NOT EXISTS reply_to bigint;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS edited_at timestamptz;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned_at timestamptz;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned_by uuid;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS invite_token text UNIQUE;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS avatar text;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ttl_seconds int NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS reactions (
  message_seq bigint NOT NULL REFERENCES messages(seq) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_seq, user_id, emoji));
CREATE TABLE IF NOT EXISTS chat_prefs (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conv text NOT NULL,
  muted boolean NOT NULL DEFAULT false,
  pinned boolean NOT NULL DEFAULT false,
  archived boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, conv));
CREATE TABLE IF NOT EXISTS calls (
  id bigserial PRIMARY KEY,
  caller uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  callee uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'ringing',
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  ended_at timestamptz,
  duration int NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS kv (k text PRIMARY KEY, v text NOT NULL);

-- Chatly 1.6: statuses, saved messages, drafts, themes, polls/events/lists, link guard, reminders, scheduled/silent messages
ALTER TABLE users ADD COLUMN IF NOT EXISTS birthday date;
ALTER TABLE chat_prefs ADD COLUMN IF NOT EXISTS theme text NOT NULL DEFAULT '';
ALTER TABLE chat_prefs ADD COLUMN IF NOT EXISTS cleared_at timestamptz;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS silent boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS statuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text text NOT NULL DEFAULT '',
  bg text NOT NULL DEFAULT 'a',
  media text,
  audience text NOT NULL DEFAULT 'friends',
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours');
CREATE INDEX IF NOT EXISTS statuses_user ON statuses(user_id, created_at);
CREATE TABLE IF NOT EXISTS status_views (
  status_id uuid NOT NULL REFERENCES statuses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (status_id, user_id));
CREATE TABLE IF NOT EXISTS close_friends (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, friend_id));
CREATE TABLE IF NOT EXISTS drafts (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conv text NOT NULL,
  body text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, conv));
CREATE TABLE IF NOT EXISTS feature_votes (
  message_seq bigint NOT NULL REFERENCES messages(seq) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  choice int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_seq, user_id));
CREATE TABLE IF NOT EXISTS feature_items (
  message_seq bigint NOT NULL REFERENCES messages(seq) ON DELETE CASCADE,
  id text NOT NULL,
  cipher text NOT NULL,
  added_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  done boolean NOT NULL DEFAULT false,
  done_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_seq, id));
CREATE TABLE IF NOT EXISTS link_reports (
  id bigserial PRIMARY KEY,
  url text NOT NULL,
  reporter uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (url, reporter));
CREATE TABLE IF NOT EXISTS scheduled_messages (
  id bigserial PRIMARY KEY,
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  client_id uuid NOT NULL,
  body text NOT NULL,
  kind text,
  silent boolean NOT NULL DEFAULT false,
  send_at timestamptz NOT NULL,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sender_id, client_id));
CREATE INDEX IF NOT EXISTS scheduled_due ON scheduled_messages(send_at);
