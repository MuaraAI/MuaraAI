# Contributing ke MuaraAI

Terima kasih sudah mau membantu. Dokumen ini menjelaskan cara menyiapkan environment, aturan kode, dan hal yang harus dicek sebelum membuka pull request.

Sebelum mulai, baca:

- [README.md](README.md) — produk, alur komunitas, dan cara menjalankan lokal.
- [DESIGN.md](DESIGN.md) — token warna, tipografi, dan aturan visual.
- [docs/architecture.md](docs/architecture.md) — struktur aplikasi dan batas modul.
- [docs/runbook.md](docs/runbook.md) — operasi cron, Discord, dan insiden.
- [docs/schema.md](docs/schema.md) — referensi tabel dan model akses database.

## 1. Prasyarat

- Node.js 22 LTS dan npm.
- Akun GitHub (untuk OAuth lokal).
- Project Supabase untuk development. Jangan memakai project produksi.
- Git.

## 2. Setup lokal

```bash
git clone https://github.com/MuaraAI/MuaraAI.git
cd MuaraAI
npm ci
cp .env.example .env.local
npm run dev
```

Isi `.env.local` minimal:

| Variabel | Wajib | Catatan |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | ya | URL project Supabase development |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ya | Anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | ya untuk admin/cron | Hanya server, jangan pernah `NEXT_PUBLIC_` |
| `GITHUB_ORG_TOKEN` | untuk cron/undangan | Token org dengan akses baca PR |
| `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID` | untuk role sync | Bot butuh *Manage Roles* |
| `CRON_SECRET` | untuk cron | Nilai acak panjang |
| `RESEND_API_KEY`, `MAINTAINER_EMAIL` | opsional | Email notifikasi |
| `MUARA_DEV_MOCK` | opsional | `1` + folder `dev-mock/` untuk login dummy |

Daftarkan Redirect URL `http://localhost:3000/api/auth/callback` di Supabase (Authentication → URL Configuration).

Untuk login dummy tanpa Supabase, set `MUARA_DEV_MOCK=1` dan sediakan `dev-mock/index.cjs` (folder `dev-mock/` gitignored). Modul itu harus mengekspor `createMockClient`; lihat `src/lib/dev-mock.ts` untuk kontraknya. Mode ini hanya aktif saat `next dev`.

## 3. Perintah yang harus lulus

```bash
npm test
npm run typecheck
npm run build
```

- `npm test` menjalankan Vitest (unit dan render).
- `npm run typecheck` menjalankan `tsc --noEmit`.
- `npm run build` memastikan App Router, server actions, dan route API bisa dibangun.

CI di `.github/workflows/ci.yml` menjalankan install, typecheck, test, dan build pada setiap pull request. Jalankan ketiganya secara lokal sebelum push agar review tidak menunggu putaran CI.

## 4. Branch, commit, dan pull request

- Branch dari `main`: `feat/<ringkas>`, `fix/<ringkas>`, `chore/<ringkas>`, `docs/<ringkas>`.
- Commit mengikuti Conventional Commits: `feat(showcase): ...`, `fix(auth): ...`, `docs(readme): ...`.
- Satu PR satu tujuan. Hindari mencampur refactor besar dengan perubahan perilaku.
- Deskripsi PR berisi: **apa** yang berubah, **kenapa**, **cara menguji**, dan screenshot untuk perubahan UI.
- Jangan commit `.env`, `dev-mock/`, `.next/`, atau file planning internal (`docs/prd/`, `docs/superpowers/` sudah di-gitignore).

## 5. Aturan kode

### Umum

- TypeScript strict. Jangan menambah `any` baru; pakai tipe dari `src/types` atau tipe lokal yang sempit.
- Ikuti pola yang sudah ada di sekitar file. Jangan memperkenalkan library baru tanpa alasan kuat.
- Komentar menjelaskan **kenapa**, bukan mengulang **apa** yang sudah terbaca dari kode.

### Akses data dan keamanan

- **Jangan membaca kolom privat dengan client user.** Kolom seperti `email`, `phone_wa`, `join_reason`, `bio`, `discord_id`, `rejection_reason`, dan kolom lifecycle hanya dibaca lewat service role setelah otorisasi (`createPrivilegedClient` di `src/lib/supabase/admin.ts`).
- Setiap server action yang menulis data istimewa wajib memanggil `assertMaintainer()` atau `isMaintainer()` lebih dulu.
- Jangan mengembalikan pesan error provider mentah ke client atau notifikasi. Pesan bisa memuat data baris.
- Jangan menaruh secret di kode, test, README, atau argumen tool. Semua lewat environment variable server.
- Input pengguna yang masuk ke HTML atau notifikasi harus di-escape (`escapeHtml` di `src/lib/notify.ts`).

### Contribution engine

`src/lib/contributions` sengaja tidak mengimpor Next.js atau Supabase. Pertahankan sifat itu:

- Logika aturan, bulan WIB, tier, dan keputusan warn/kick tetap murni dan bisa dites tanpa database.
- Efek samping (Supabase, GitHub, email) masuk lewat `EngineDeps` di `src/lib/contributions/engine.ts`.
- Jangan menambah panggilan jaringan langsung di dalam aturan.

### UI

- Gunakan token warna di `tailwind.config.ts` dan komponen `src/components/ui`. Jangan menambah hex baru jika token sudah ada.
- Ikon memakai SVG inline (`src/components/ui/icon.tsx`), bukan font ikon.
- Pertahankan `prefers-reduced-motion` dan label aksesibilitas yang sudah ada.

## 6. Perubahan database

Folder `supabase/migrations` adalah sumber riwayat skema, tetapi **belum ada baseline schema** di repo (FR-02). Artinya, database baru belum bisa dibangun hanya dari migrasi. Jika perubahanmu menyentuh database:

1. Buat migrasi baru dengan timestamp `YYYYMMDD_ringkas.sql`. Jangan mengubah migrasi yang sudah pernah diterapkan.
2. Tulis migrasi secara aditif dan idempotent (`IF NOT EXISTS`, `DROP ... IF EXISTS`).
3. Sertakan `BEGIN; ... COMMIT;` untuk perubahan yang saling bergantung.
4. Periksa grant, RLS policy, dan trigger. Kolom privat tidak boleh di-grant ke `anon`/`authenticated`.
5. Tulis catatan rollback di komentar atau deskripsi PR. Migrasi yang menghapus kolom hanya boleh setelah kode yang membacanya sudah tidak dipakai.
6. Urutkan deploy: migrasi aditif dulu, lalu kode. Untuk penghapusan: kode dulu, lalu migrasi.

Uji RLS di Postgres nyata bila memungkinkan. Test yang hanya membaca teks SQL tidak membuktikan policy bekerja.

## 7. Dokumentasi

Ubah dokumentasi di PR yang sama bila perubahanmu mengubah perilaku, env, route, atau operasi:

- `README.md` — perilaku produk, env, route, cara verifikasi.
- `DESIGN.md` — token dan aturan visual.
- `docs/architecture.md` — struktur dan alur.
- `docs/runbook.md` — langkah operasi dan insiden.
- `docs/schema.md` — tabel, kolom, grant, dan trigger.

Gunakan bahasa Indonesia untuk dokumen produk. Istilah teknis, nama variabel, dan nama file tetap dalam bahasa Inggris.

## 8. Review checklist

Sebelum meminta review, pastikan:

- [ ] `npm test`, `npm run typecheck`, dan `npm run build` lulus.
- [ ] Tidak ada `any` baru dan tidak ada secret di diff.
- [ ] Perubahan database punya migrasi aditif + catatan rollback.
- [ ] Kolom privat tetap tidak di-grant.
- [ ] Test menguji perilaku, bukan sekadar mencocokkan teks sumber.
- [ ] Dokumentasi dan `.env.example` ikut diperbarui.
- [ ] Perubahan UI dicek di ukuran mobile dan desktop.

## 9. Melaporkan masalah keamanan

Jangan membuka issue atau PR publik untuk kerentanan. Gunakan **GitHub Private Vulnerability Reporting** di repo terkait (tab Security → Report a vulnerability). Sertakan langkah reproduksi, dampak, dan saran perbaikan.

Untuk bug biasa, buka issue dengan langkah reproduksi dan versi commit.
