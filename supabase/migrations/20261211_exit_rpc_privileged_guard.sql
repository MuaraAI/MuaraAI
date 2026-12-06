-- Fix: self-service membership exit was impossible for every non-maintainer.
--
-- Found by executing the migration chain (supabase/tests/run.mjs), not by reading SQL text:
-- request_membership_exit() sets members.is_active = false. That UPDATE fires
-- trg_protect_member_privileged_columns, which only exempts maintainers. Inside a SECURITY DEFINER
-- function auth.role() still returns 'authenticated' (it reads request.jwt.claims, not the database
-- role), so every call raised:
--   Forbidden: Only maintainers can update privileged member fields
-- while trg_protect_member_lifecycle_columns was already exempted through the same transaction marker.
--
-- Reuse that marker. It is set with set_config(..., true) inside the RPC only, and PostgREST cannot
-- call set_config (pg_catalog is not an exposed schema), so a client cannot set it.
--
-- Additive and safe before deploy: the function is only relaxed for the trusted RPC path.
BEGIN;

CREATE OR REPLACE FUNCTION public.protect_member_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- Trusted server-side lifecycle RPCs (e.g. request_membership_exit) mark their own transaction.
  IF coalesce(current_setting('app.membership_lifecycle_rpc', true), '') = 'on' THEN
    RETURN NEW;
  END IF;

  IF COALESCE(auth.role(), '') IN ('anon', 'authenticated') AND NOT public.is_maintainer() THEN
    IF (OLD.hierarchy IS DISTINCT FROM NEW.hierarchy OR
        OLD.roles IS DISTINCT FROM NEW.roles OR
        OLD.registration_status IS DISTINCT FROM NEW.registration_status OR
        OLD.is_active IS DISTINCT FROM NEW.is_active OR
        OLD.titles IS DISTINCT FROM NEW.titles OR
        OLD.role_title IS DISTINCT FROM NEW.role_title OR
        OLD.total_commits IS DISTINCT FROM NEW.total_commits OR
        OLD.contribution_standing IS DISTINCT FROM NEW.contribution_standing OR
        OLD.tier IS DISTINCT FROM NEW.tier OR
        OLD.streak IS DISTINCT FROM NEW.streak OR
        OLD.discord_id IS DISTINCT FROM NEW.discord_id) THEN
      RAISE EXCEPTION 'Forbidden: Only maintainers can update privileged member fields';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

COMMIT;
