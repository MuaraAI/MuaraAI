# Arsitektur MuaraAI

Dokumen ini menjelaskan struktur aplikasi, batas modul, dan alur utama. Untuk tabel dan aturan akses database, lihat [schema.md](schema.md). Untuk langkah operasi, lihat [runbook.md](runbook.md).

## 1. Ringkasan

MuaraAI adalah portal komunitas, bukan produk AI. Aplikasi ini menangani:

- pendaftaran anggota dan review maintainer;
- direktori anggota publik;
- pelacakan kontribusi GitHub bulanan dan penegakan target;
- tier dan streak;
- sesi Discord mingguan dan check-in;
- showcase project/karya yang dikurasi;
- panel admin untuk anggota, kontribusi, materi, sesi, prestasi, dan pengaturan.

Satu monolith Next.js. Belum ada worker atau queue terpisah; pekerjaan terjadwal berjalan lewat Vercel Cron.

## 2. Stack

| Lapisan | Teknologi | Catatan |
| --- | --- | --- |
| Framework | Next.js 15 App Router | Server Components, Server Actions, Route Handlers |
| UI | React 19, Tailwind CSS 3 | Token warna di `tailwind.config.ts` |
| Bahasa | TypeScript strict | `tsc --noEmit` |
| Database | Supabase PostgreSQL | RLS, trigger, grant per kolom |
| Auth | Supabase Auth + GitHub OAuth | Sesi disimpan di cookie |
| Hosting | Vercel | Cron harian |
| API eksternal | GitHub GraphQL/REST, Discord, Resend | Semua dari server |

## 3. Diagram konteks

```mermaid
flowchart LR
  U[Pengunjung] -->|HTTPS| V[Vercel / Next.js]
  M[Anggota] -->|OAuth GitHub| V
  A[Maintainer] --> V
  V -->|cookie session| S[(Supabase Auth)]
  V -->|service role / user client| D[(Supabase Postgres)]
  V -->|GraphQL + REST| G[GitHub API]
  V -->|Bot API + webhook| X[Discord]
  V -->|email| R[Resend]
  C[Vercel Cron] -->|Bearer CRON_SECRET| V
```

## 4. Peta direktori

```text
src/
  app/
    (public)/        # landing, /en, /projects, /members, /karya, legal, login, onboarding
    (portal)/        # /dashboard, /dashboard/learn, /admin/*
    (english)/en/    # halaman Inggris
    actions/         # Server Actions (membership, admin, sessions, learn, showcase, discord)
    api/
      auth/          # login, callback, logout
      cron/          # contributions
      dev/           # login dummy (development)
      health/        # probe dependency
  components/
    auth/ landing/ members/ portal/ showcase/ karya/ legal/ mascot/ ui/
  lib/
    contributions/   # aturan + engine + adapter GitHub/Supabase (murni di inti)
    sessions/        # validasi dan kode check-in
    supabase/        # client (browser/server) dan admin (service role)
    *.ts             # guards, locale, membership, structure, positions, notify, dll.
  types/             # tipe domain (database.ts)
tests/               # Vitest
supabase/migrations/ # riwayat skema
```

## 5. Siklus request

1. **Middleware** (`src/middleware.ts`) menentukan locale dari path dan cookie, menyetel header `x-locale` yang tepercaya, lalu me-refresh sesi Supabase.
2. **Layout** memilih bahasa dan memeriksa sesi. Layout portal mengarahkan pengguna yang belum login, sudah keluar, atau dibanned.
3. **Server Component** membaca data. Data publik dibaca dengan client user; data privat dibaca dengan service role setelah otorisasi.
4. **Server Action** menangani mutasi. Setiap aksi admin memanggil `assertMaintainer()` lebih dulu.
5. **Route Handler** menangani OAuth, cron, health, dan login dummy.

Tidak ada API publik terpisah untuk aplikasi web; Server Actions dipakai untuk mutasi. Route Handler hanya untuk hal yang butuh HTTP mentah (OAuth callback, cron, health).

## 6. Autentikasi dan otorisasi

Lima lapis, dari luar ke dalam:

| Lapis | Lokasi | Fungsi |
| --- | --- | --- |
| Middleware | `src/middleware.ts` | Refresh sesi, set locale tepercaya |
| Guard aplikasi | `src/lib/guards.ts` | `isMaintainer()`, `assertMaintainer()` |
| Server client | `src/lib/supabase/server.ts` | Client dengan cookie user; kena RLS |
| Service role | `src/lib/supabase/admin.ts` | Hanya setelah otorisasi; melewati RLS |
| Database | RLS + grant + trigger | Pertahanan terakhir |

Aturan penting:

- Jangan pernah memakai service role untuk membaca data sebelum memastikan siapa pemanggilnya.
- Jangan memberi grant kolom privat ke `anon` atau `authenticated`.
- Trigger database mengunci kolom istimewa walaupun seseorang memanggil REST API langsung.

## 7. Modul domain

| Modul | Lokasi | Tanggung jawab |
| --- | --- | --- |
| Membership | `src/lib/membership.ts`, `src/app/actions/membership.ts` | Intake, review, lifecycle, cooldown |
| Structure | `src/lib/structure.ts` | Hierarchy, divisi, role, badge |
| Positions | `src/lib/positions.ts` | Daftar posisi resmi per divisi |
| Contributions | `src/lib/contributions/*` | Aturan bulanan, evaluasi, tier, email |
| Sessions | `src/lib/sessions/*` | Validasi sesi, kode check-in 6 karakter |
| Discord | `src/lib/discord-*.ts` | Link akun, rencana role, apply role |
| GitHub | `src/lib/github-*.ts` | Undangan org, tim, repo, PR |
| Showcase | `src/lib/showcase*.ts` | Kurasi project dan karya |
| Locale | `src/lib/locale*.ts` | Bahasa dari path/cookie |

### Contribution engine

Inti engine tidak mengimpor Next.js atau Supabase. Efek samping masuk lewat `EngineDeps`, sehingga aturan bisa dites tanpa database.

```mermaid
flowchart TD
  C[Cron harian] --> R[Baca contribution_rules]
  R --> L[Pilih anggota yang belum dievaluasi]
  L --> G[Ambil PR/commit/repo/report dari GitHub]
  G -->|data tidak lengkap| D[Defer, tulis alasan]
  G -->|lengkap| E[Hitung target divisi + tier]
  E --> W[Tulis monthly_contributions + evaluation]
  W --> M{Mode}
  M -->|dry_run| N[Catat saja]
  M -->|warn_only| P[Kirim peringatan]
  M -->|full| K[Warn atau kick setelah 2 bulan]
```

Detail perilaku ada di `src/lib/contributions/engine.ts` dan `rules.ts`. Penjelasan produk ada di README.

## 8. Alur pendaftaran

```mermaid
sequenceDiagram
  participant U as Calon anggota
  participant A as Aplikasi
  participant GH as GitHub
  participant DB as Supabase
  U->>A: Login GitHub
  A->>GH: OAuth
  GH-->>A: Profil + email
  A->>DB: Buat sesi (Supabase Auth)
  A-->>U: Dashboard terkunci + form
  U->>A: Kirim form + 3 dokumen legal
  A->>DB: Insert members (pending)
  A-->>U: Menunggu review
  Note over A,DB: Maintainer approve/reject di /admin/review
  A->>GH: Undang ke org (jika approve)
  A->>DB: registration_status=approved
```

## 9. Sesi Discord

- Admin membuat sesi di `/admin/sessions`; kode check-in 6 karakter dibuat server.
- Kode tidak pernah dikirim ke client. Anggota hanya bisa check-in dengan kode yang diumumkan di voice.
- Kehadiran bersifat pribadi dan tidak memengaruhi kontribusi atau tier.
- Role Discord disinkronkan dari data anggota; hanya role yang dikelola yang disentuh.

## 10. Internationalization

- `/en/*` selalu Inggris.
- Portal (`/dashboard`, `/dashboard/learn`, `/membership-exit`) mengikuti cookie `muara-lang`.
- Halaman lain Indonesia.
- Middleware menyetel `x-locale`; Server Component tidak membaca cookie bahasa sendiri.
- Materi belajar dan panel admin tetap Indonesia.

## 11. Background jobs

| Job | Jadwal | Entry point | Batas |
| --- | --- | --- | --- |
| Evaluasi kontribusi | `0 17 * * *` UTC (00:00 WIB) | `GET /api/cron/contributions` | `maxDuration=60`, budget internal 45 detik |

Cron mengautentikasi dengan `Authorization: Bearer $CRON_SECRET` (perbandingan constant-time). Cron tidak membalas data sensitif; hanya ringkasan.

Belum ada alert otomatis ketika run parsial. Lihat [runbook.md](runbook.md) untuk cara memeriksa.

## 12. Deploy dan runtime

- Build: `npm run build`.
- Runtime: Node 22 LTS (`.nvmrc`, `engines.node`).
- Env wajib: lihat `.env.example` dan README.
- Migrasi diterapkan manual ke Supabase, aditif sebelum kode. Belum ada baseline schema di repo; database baru belum bisa dibangun hanya dari migrasi.
- Health probe: `GET /api/health` (200/503, tanpa secret).

## 13. Batasan yang diketahui

- Semua route saat ini dynamic karena pembacaan sesi di layout; caching/ISR belum diterapkan.
- CI (`/.github/workflows/ci.yml`) menjalankan typecheck, test, dan build pada PR. Test RLS yang mengeksekusi SQL nyata belum ada.
- Baseline schema dan seed belum ada; database baru belum bisa dibangun hanya dari migrasi.
- Engine kontribusi masih berjalan dalam satu request cron; belum ada queue.
- Rate limit intake dan CSP belum diterapkan.

Daftar lengkap ada di PRD internal tim. Dokumen ini akan diperbarui saat item tersebut selesai.
