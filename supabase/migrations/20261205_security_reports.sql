-- Private security reports. Serious findings go here instead of a public pull request.
CREATE TABLE IF NOT EXISTS public.security_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 5 AND 120),
  repo text NOT NULL CHECK (repo ~ '^[A-Za-z0-9._-]{1,100}$'),
  severity text NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
  description text NOT NULL CHECK (char_length(description) BETWEEN 20 AND 5000),
  steps text CHECK (steps IS NULL OR char_length(steps) <= 3000),
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'accepted', 'rejected')),
  reviewed_by uuid REFERENCES public.members(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS security_reports_reporter_created_idx ON public.security_reports (reporter_id, created_at DESC);

ALTER TABLE public.security_reports ENABLE ROW LEVEL SECURITY;

-- Written only by the server (service role, after checking who is calling). Signed-in users can only read.
REVOKE ALL ON public.security_reports FROM anon, authenticated;
GRANT SELECT ON public.security_reports TO authenticated;

DROP POLICY IF EXISTS "Reporter and maintainers read security reports" ON public.security_reports;
CREATE POLICY "Reporter and maintainers read security reports"
  ON public.security_reports
  FOR SELECT
  TO authenticated
  USING (reporter_id = (SELECT auth.uid()) OR (SELECT public.is_maintainer()));
