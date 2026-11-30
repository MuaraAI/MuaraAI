-- Discord account link for role sync.
-- discord_id is written only by the server (service role): a member must never be able to claim someone else's Discord
-- account, because the role sync adds and removes roles for whichever account a row points at. The members table has
-- table-level INSERT/UPDATE for authenticated, so the guard lives in the existing privilege triggers.
BEGIN;

ALTER TABLE public.members ADD COLUMN IF NOT EXISTS discord_id text;
ALTER TABLE public.members DROP CONSTRAINT IF EXISTS members_discord_id_key;
ALTER TABLE public.members ADD CONSTRAINT members_discord_id_key UNIQUE (discord_id);
ALTER TABLE public.members DROP CONSTRAINT IF EXISTS members_discord_id_format;
ALTER TABLE public.members ADD CONSTRAINT members_discord_id_format CHECK (discord_id IS NULL OR discord_id ~ '^[0-9]{15,25}$');
REVOKE SELECT (discord_id) ON public.members FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.harden_member_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR public.is_maintainer() THEN
    RETURN NEW;
  END IF;

  NEW.hierarchy := 'member';
  NEW.roles := '{}';
  NEW.titles := '{}';
  NEW.role_title := 'Member';
  NEW.registration_status := 'pending';
  NEW.reviewed_by := NULL;
  NEW.reviewed_at := NULL;
  NEW.rejection_reason := NULL;
  NEW.membership_status := 'active';
  NEW.membership_started_at := NULL;
  NEW.exited_at := NULL;
  NEW.exit_reason := NULL;
  NEW.reapply_blocked := false;
  NEW.total_commits := 0;
  NEW.tier := 0;
  NEW.streak := 0;
  NEW.discord_id := NULL;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.protect_member_privileged_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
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

-- Role name -> Discord role id, read by the portal's role sync (ids are not secret).
INSERT INTO public.community_settings (key, value) VALUES (
  'discord_roles',
  '{"Founder":"1576962031729254410","Co-Founder":"1576962035894456404","Maintainer":"1576962027484618783","Head of Builder":"1576962040868638853","Head of Creative":"1576962045461536929","Head of Cybersecurity":"1576962050083651595","Builder":"1576959616821104690","Creative":"1576959621124595873","Cybersecurity":"1576959625444589651","Member":"1576959630058455050"}'::jsonb
) ON CONFLICT (key) DO NOTHING;

COMMIT;
