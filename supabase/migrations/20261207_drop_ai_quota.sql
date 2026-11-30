-- The AI quota helpers belonged to an unused AI gateway; nothing in this app calls them.
DROP FUNCTION IF EXISTS public.ai_stats();
DROP FUNCTION IF EXISTS public.consume_quota(text, timestamp with time zone, timestamp with time zone);
DROP FUNCTION IF EXISTS public.quota_status();
DROP SCHEMA IF EXISTS ai CASCADE;
