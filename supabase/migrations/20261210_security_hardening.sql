-- Security hardening (audit 6 Dec 2026).
--
-- 1) members.github_username was writable by its owner at any time, including after approval.
--    That value drives contribution counting (commit search by author) and the GitHub org team
--    sync, so a member could inflate their own tier or have someone else invited to org teams.
--    Non-maintainer writes are now normalized and pinned: once set, the column cannot be changed
--    from a client. A maintainer can still correct it.
--
-- 2) request_membership_exit was SECURITY DEFINER with search_path = public, ai, ubsi_api.
--    Every relation it touches is schema-qualified, so the extra schemas only widen the search
--    path of a definer function. Narrow it.
--
-- Additive and safe to apply before the matching code: the app always writes the value it reads
-- back from the OAuth identity, which is already lowercase.
BEGIN;

CREATE OR REPLACE FUNCTION public.pin_member_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Service role / SQL (auth.uid() IS NULL) and maintainers keep full control.
  IF auth.uid() IS NULL OR public.is_maintainer() THEN
    RETURN NEW;
  END IF;

  NEW.github_username := NULLIF(lower(btrim(COALESCE(NEW.github_username, ''))), '');

  IF TG_OP = 'UPDATE' AND NULLIF(btrim(COALESCE(OLD.github_username, '')), '') IS NOT NULL THEN
    NEW.github_username := OLD.github_username;
    NEW.github_url := OLD.github_url;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.pin_member_identity() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_pin_member_identity ON public.members;
CREATE TRIGGER trg_pin_member_identity
  BEFORE INSERT OR UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.pin_member_identity();

ALTER FUNCTION public.request_membership_exit(text) SET search_path = public, pg_temp;

COMMIT;
