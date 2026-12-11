-- Sign-in (FR-01, D-066): a user is a GitHub identity, and a session is a hashed cookie token.
alter table users add column github_id bigint unique;

-- Sessions belong to no org and are read before an org is known, so the app role cannot reach them
-- at all: sign-in and session lookup run on the owner connection, like the migrations.
create table sessions (
  token_hash bytea primary key,
  user_id uuid not null references users(id),
  created_at timestamptz not null,
  expires_at timestamptz not null
);
alter table sessions enable row level security;
alter table sessions force row level security;
revoke all on sessions from beacon_app;
