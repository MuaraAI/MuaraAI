-- Curated showcase: repos for the Project page (Builder) and works for the Karya page (Creative).
-- Nothing shows on the public site until a maintainer publishes it. GitHub metadata (gh_*) is refreshed by the sync;
-- admin overrides (title, description, link_url, ...) and status are never touched by it.
-- All access goes through the server (service role), so anon and authenticated get nothing.
BEGIN;

CREATE TABLE IF NOT EXISTS public.showcase_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('project', 'karya')),
  source text NOT NULL CHECK (source IN ('github_repo', 'manual')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'hidden')),
  repo_name text,
  repo_url text,
  gh_description text,
  gh_topics text[] NOT NULL DEFAULT '{}',
  gh_homepage text,
  gh_language text,
  gh_stars integer NOT NULL DEFAULT 0 CHECK (gh_stars >= 0),
  gh_pushed_at timestamptz,
  gh_missing boolean NOT NULL DEFAULT false,
  gh_synced_at timestamptz,
  title text,
  description text,
  link_url text,
  image_url text,
  creator_name text,
  featured boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT showcase_repo_is_project CHECK (source <> 'github_repo' OR (kind = 'project' AND repo_name IS NOT NULL)),
  CONSTRAINT showcase_manual_is_karya CHECK (source <> 'manual' OR kind = 'karya'),
  CONSTRAINT showcase_karya_needs_title_and_link CHECK (kind <> 'karya' OR (title IS NOT NULL AND link_url IS NOT NULL)),
  CONSTRAINT showcase_https_urls CHECK (
    (repo_url IS NULL OR repo_url ~ '^https://') AND (link_url IS NULL OR link_url ~ '^https://') AND
    (image_url IS NULL OR image_url ~ '^https://') AND (gh_homepage IS NULL OR gh_homepage ~ '^https://')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS showcase_items_repo_name_key ON public.showcase_items (repo_name) WHERE source = 'github_repo';
CREATE INDEX IF NOT EXISTS showcase_items_public_idx ON public.showcase_items (kind, status, sort_order);

ALTER TABLE public.showcase_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.showcase_items FROM anon, authenticated;

COMMIT;
