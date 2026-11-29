-- Three divisions with their own monthly targets, plus tasks in extra divisions.
ALTER TABLE public.monthly_contributions
  ADD COLUMN IF NOT EXISTS reports integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS secondary jsonb NOT NULL DEFAULT '{}'::jsonb;

-- New rule shape: Creative = 2 new works, Cybersecurity = 5 PRs + 1 accepted report,
-- 2 tasks per extra division. Enforcement mode, org, label and tier multipliers are kept as they are.
UPDATE public.community_settings
SET value = (value - 'creative' - 'builder')
  || jsonb_build_object(
    'builder', jsonb_build_object('merged_prs', 10, 'commits', 50, 'new_repos', 1),
    'creative', jsonb_build_object('new_works', 2),
    'cybersecurity', jsonb_build_object('merged_prs', 5, 'reports', 1),
    'secondary_tasks', 2
  ),
  updated_at = now()
WHERE key = 'contribution_rules';
