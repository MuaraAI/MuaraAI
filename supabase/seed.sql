-- Development seed for MuaraAI: deterministic rows used by supabase/tests/run.mjs and `npm run dev`
-- with MUARA_DEV_MOCK=1. Never run against production.
--
-- It runs AFTER every migration, as the owner (service role / superuser), so triggers that only guard
-- end users (harden_member_insert, sync_member_divisions, ...) let these rows through unchanged.

BEGIN;

INSERT INTO public.members (
  id, email, full_name, avatar_url, campus, hierarchy, role_title, roles, titles,
  division, divisions, head_of, track, tracks, github_username, github_url,
  registration_status, membership_status, membership_started_at, is_active,
  affiliation, join_reason, total_commits, contribution_standing, tier, streak, discord_id
) VALUES
  (
    '00000000-0000-4000-8000-000000000001', 'maintainer@example.com', 'Maya Maintainer',
    'https://avatars.githubusercontent.com/u/1', 'Universitas Contoh', 'maintainer', 'Maintainer',
    ARRAY['maintainer', 'head-builder'], ARRAY['Founder'],
    'builder', ARRAY['builder', 'creative'], ARRAY['builder'], 'App', ARRAY['App'],
    'maya-maintainer', 'https://github.com/maya-maintainer',
    'approved', 'active', now() - interval '365 days', true,
    'umum', 'Membangun komunitas AI Indonesia yang terbuka dan bisa diverifikasi.', 120, 'good', 4, 6,
    '1576962031729254410'
  ),
  (
    '00000000-0000-4000-8000-000000000002', 'builder@example.com', 'Budi Builder',
    'https://avatars.githubusercontent.com/u/2', 'Universitas Contoh', 'member', 'Builder',
    ARRAY['builder'], ARRAY[]::text[],
    'builder', ARRAY['builder'], ARRAY[]::text[], 'Web', ARRAY['Web'],
    'budi-builder', 'https://github.com/budi-builder',
    'approved', 'active', now() - interval '60 days', true,
    'mahasiswa', 'Ingin belajar membangun produk web dengan AI bersama komunitas.', 42, 'good', 2, 2, NULL
  ),
  (
    '00000000-0000-4000-8000-000000000003', 'creative@example.com', 'Citra Creative',
    'https://avatars.githubusercontent.com/u/3', 'Universitas Contoh', 'member', 'Creative',
    ARRAY['creative'], ARRAY[]::text[],
    'creative', ARRAY['creative'], ARRAY[]::text[], 'Video', ARRAY['Video'],
    'citra-creative', 'https://github.com/citra-creative',
    'approved', 'active', now() - interval '60 days', true,
    'pelajar', 'Ingin membuat karya visual dan video yang menjelaskan AI dengan baik.', 10, 'good', 1, 1, NULL
  ),
  (
    '00000000-0000-4000-8000-000000000004', 'cyber@example.com', 'Dedi Cyber',
    'https://avatars.githubusercontent.com/u/4', 'Universitas Contoh', 'member', 'Cybersecurity',
    ARRAY['cybersecurity'], ARRAY[]::text[],
    'cybersecurity', ARRAY['cybersecurity'], ARRAY[]::text[], 'Automation', ARRAY['Automation'],
    'dedi-cyber', 'https://github.com/dedi-cyber',
    'approved', 'active', now() - interval '60 days', true,
    'umum', 'Ingin melakukan riset keamanan yang bertanggung jawab pada proyek komunitas.', 15, 'good', 1, 1, NULL
  ),
  (
    '00000000-0000-4000-8000-000000000005', 'applicant@example.com', 'Ani Applicant',
    'https://avatars.githubusercontent.com/u/5', 'Universitas Contoh', 'member', 'Member',
    ARRAY[]::text[], ARRAY[]::text[],
    'builder', ARRAY['builder'], ARRAY[]::text[], 'Frontend', ARRAY['Frontend'],
    'ani-applicant', 'https://github.com/ani-applicant',
    'pending', 'active', NULL, true,
    'mahasiswa', 'Ingin bergabung untuk belajar membangun antarmuka yang aksesibel dan cepat.', 0, 'good', 0, 0, NULL
  ),
  (
    '00000000-0000-4000-8000-000000000006', 'exitee@example.com', 'Eko Exitee',
    'https://avatars.githubusercontent.com/u/6', 'Universitas Contoh', 'member', 'Builder',
    ARRAY['builder'], ARRAY[]::text[],
    'builder', ARRAY['builder'], ARRAY[]::text[], 'Backend', ARRAY['Backend'],
    'eko-exitee', 'https://github.com/eko-exitee',
    'approved', 'active', now() - interval '60 days', true,
    'mahasiswa', 'Ingin mencoba dulu sebelum memutuskan untuk berkomitmen jangka panjang.', 3, 'good', 0, 0, NULL
  ),
  (
    '00000000-0000-4000-8000-000000000007', 'young@example.com', 'Yudi Young',
    'https://avatars.githubusercontent.com/u/7', 'Universitas Contoh', 'member', 'Builder',
    ARRAY['builder'], ARRAY[]::text[],
    'builder', ARRAY['builder'], ARRAY[]::text[], 'Game', ARRAY['Game'],
    'yudi-young', 'https://github.com/yudi-young',
    'approved', 'active', now() - interval '5 days', true,
    'mahasiswa', 'Ingin membangun game kecil sebagai portofolio pertama saya di komunitas.', 0, 'good', 0, 0, NULL
  )
ON CONFLICT (id) DO NOTHING;

-- Sessions + attendance (check-in code is only readable by the service role).
INSERT INTO public.discord_sessions (
  id, title, type, materi, starts_at, ends_at, discord_url, checkin_code
) VALUES (
  '00000000-0000-4000-8000-000000000101', 'Diskusi Mingguan: Evaluasi Kontribusi',
  'diskusi', 'Membahas aturan kontribusi dan tier.',
  now() + interval '1 day', now() + interval '1 day 2 hours',
  'https://discord.gg/muaraai', 'SEED01'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.session_attendance (session_id, member_id, checked_in_at) VALUES (
  '00000000-0000-4000-8000-000000000101',
  '00000000-0000-4000-8000-000000000002',
  now() - interval '1 hour'
)
ON CONFLICT DO NOTHING;

-- One monthly row per member, so the "read only your own row" policy can be tested.
INSERT INTO public.monthly_contributions (member_id, month, merged_prs, commits, new_repos, new_works)
VALUES
  ('00000000-0000-4000-8000-000000000002', date_trunc('month', now())::date, 4, 21, 0, 0),
  ('00000000-0000-4000-8000-000000000003', date_trunc('month', now())::date, 0, 0, 0, 2)
ON CONFLICT (member_id, month) DO NOTHING;

-- Curated showcase: nothing is published by default.
INSERT INTO public.showcase_items (id, kind, source, status, repo_name, repo_url, gh_description)
VALUES (
  '00000000-0000-4000-8000-000000000201', 'project', 'github_repo', 'pending',
  'demo-project', 'https://github.com/MuaraAI/demo-project', 'Repo contoh untuk pengujian lokal.'
)
ON CONFLICT (id) DO NOTHING;

COMMIT;
