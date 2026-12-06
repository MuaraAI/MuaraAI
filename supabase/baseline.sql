-- Baseline schema for MuaraAI.
--
-- WHY THIS FILE EXISTS
-- The 23 files in supabase/migrations start on 2026-10-17 with ALTER TABLE statements. There was no
-- CREATE TABLE members, no is_maintainer(), and no baseline policy anywhere in the repo, so a fresh
-- database could not be built from source control (audit finding P0-2).
--
-- HOW IT WAS PRODUCED
-- Reconstructed read-only from: the column list granted in 20261126_members_privacy.sql, the columns
-- the migrations add/drop/protect, src/types/database.ts, and the queries in src/lib. It is NOT a
-- production dump. Before this is treated as truth, diff it against the live project:
--   supabase db dump --schema public --schema-only > /tmp/live.sql
-- and reconcile every table, policy, grant and function.
--
-- ORDER
-- baseline.sql -> every file in supabase/migrations (chronological) -> seed.sql.
-- The migrations stay untouched: this file represents the state on 2026-10-16 and the migration files
-- stay as history, exactly like a real project.

BEGIN;

-- ---------------------------------------------------------------------------
-- Roles and auth helpers (Supabase provides these; recreated for local runs).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'CREATE ROLE anon NOLOGIN NOINHERIT';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'CREATE ROLE authenticated NOLOGIN NOINHERIT';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS';
  END IF;
END;
$$;

CREATE SCHEMA IF NOT EXISTS auth;

CREATE OR REPLACE FUNCTION auth.claims()
RETURNS jsonb
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb,
    '{}'::jsonb
  );
$$;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(auth.claims() ->> 'sub', '')::uuid;
$$;

CREATE OR REPLACE FUNCTION auth.role()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(auth.claims() ->> 'role', '');
$$;

GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.claims(), auth.uid(), auth.role() TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- members: the single wide profile table.
-- ---------------------------------------------------------------------------
CREATE TABLE public.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text,
  full_name text NOT NULL,
  avatar_url text,
  phone_wa text,
  campus text NOT NULL DEFAULT 'UBSI',
  nim text UNIQUE,
  prodi text,
  kelas text,
  semester integer,
  angkatan integer,
  generation text,
  city text,
  toolchain_narrative text,
  bio text,
  hierarchy text NOT NULL DEFAULT 'member'
    CHECK (hierarchy IN ('maintainer', 'head', 'lead', 'member')),
  sub_hierarchy text,
  role_title text,
  roles text[] NOT NULL DEFAULT '{}',
  titles text[] NOT NULL DEFAULT '{}',
  -- No CHECK here on purpose: 20261202 adds members_division_check (builder/creative/cybersecurity)
  -- for the first time. A pre-existing check would both collide with that name and reject
  -- cybersecurity rows.
  division text NOT NULL DEFAULT 'builder',
  track text,
  github_username text,
  github_url text,
  website_url text,
  instagram_url text,
  threads_url text,
  x_url text,
  linkedin_url text,
  portfolio_url text,
  registration_status text NOT NULL DEFAULT 'pending'
    CHECK (registration_status IN ('pending', 'approved', 'rejected')),
  is_active boolean NOT NULL DEFAULT true,
  reviewed_by uuid REFERENCES public.members(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  total_commits integer NOT NULL DEFAULT 0,
  dues_valid_until timestamptz,
  node_type text NOT NULL DEFAULT 'online_national',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;

-- Everyone could read every row, including email/phone/nim (fixed by 20261126_members_privacy.sql).
CREATE POLICY "Public profiles are viewable by everyone"
  ON public.members
  FOR SELECT
  USING (true);

CREATE POLICY "Users can insert their own profile"
  ON public.members
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update their own profile"
  ON public.members
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Table-level grants, which is why 20261126 can REVOKE SELECT and re-grant an allow-list of columns.
GRANT SELECT ON public.members TO anon, authenticated;
GRANT INSERT, UPDATE ON public.members TO authenticated;

-- Used by every policy/trigger. SECURITY DEFINER so the lookup itself is never filtered by RLS.
CREATE OR REPLACE FUNCTION public.is_maintainer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.members
    WHERE id = auth.uid()
      AND hierarchy = 'maintainer'
      AND registration_status = 'approved'
  );
$$;

REVOKE ALL ON FUNCTION public.is_maintainer() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_maintainer() TO anon, authenticated, service_role;

-- The privileged-column guard. 20261123 rebuilds this function (to drop dues_valid_until) but does not
-- create the trigger, so the trigger has to exist from the baseline.
CREATE OR REPLACE FUNCTION public.protect_member_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (OLD.hierarchy IS DISTINCT FROM NEW.hierarchy OR
      OLD.roles IS DISTINCT FROM NEW.roles OR
      OLD.registration_status IS DISTINCT FROM NEW.registration_status OR
      OLD.is_active IS DISTINCT FROM NEW.is_active OR
      OLD.dues_valid_until IS DISTINCT FROM NEW.dues_valid_until) THEN
    IF NOT public.is_maintainer() THEN
      RAISE EXCEPTION 'Forbidden: Only maintainers can update privileged member fields';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_protect_member_privileged_columns
  BEFORE UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.protect_member_privileged_columns();

-- ---------------------------------------------------------------------------
-- community_settings: key/value JSONB configuration.
-- ---------------------------------------------------------------------------
CREATE TABLE public.community_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  description text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.community_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Settings are readable by everyone"
  ON public.community_settings
  FOR SELECT
  USING (true);

CREATE POLICY "Maintainers manage settings"
  ON public.community_settings
  FOR ALL
  TO authenticated
  USING (public.is_maintainer())
  WITH CHECK (public.is_maintainer());

GRANT SELECT ON public.community_settings TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.community_settings TO authenticated;

-- ---------------------------------------------------------------------------
-- Content tables that predate the migrations and are not touched by them.
-- ---------------------------------------------------------------------------
CREATE TABLE public.learning_materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  cover_url text,
  resource_url text NOT NULL,
  division text NOT NULL,
  created_by uuid REFERENCES public.members(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.achievements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  issuer text NOT NULL DEFAULT '',
  issue_date date,
  image_url text NOT NULL DEFAULT '',
  credential_url text,
  recipient_names text[] NOT NULL DEFAULT '{}',
  recipient_ids uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.learning_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.achievements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Materials are public" ON public.learning_materials FOR SELECT USING (true);
CREATE POLICY "Achievements are public" ON public.achievements FOR SELECT USING (true);

GRANT SELECT ON public.learning_materials, public.achievements TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Legacy objects that the 2026-11 migrations remove. They must exist first,
-- because 20261018 and 20261123/20261124 reference them.
-- ---------------------------------------------------------------------------
CREATE TABLE public.treasury_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_ref text,
  amount integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.inbox_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text,
  email text,
  message text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.sent_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  to_email text,
  subject text,
  body text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE SCHEMA IF NOT EXISTS ai;
CREATE TABLE ai.api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE SCHEMA IF NOT EXISTS ubsi_api;
CREATE TABLE ubsi_api.api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
