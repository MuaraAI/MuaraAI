# Referensi Skema Database

Dokumen ini adalah referensi logis tabel, kolom penting, dan model akses. **Bukan DDL yang bisa dijalankan.**

> **Status penting:** baseline skema sekarang ada di `supabase/baseline.sql` (direkonstruksi dari migrasi, tipe, dan query — **bukan dump produksi**), seed dev di `supabase/seed.sql`, dan uji RLS/trigger yang benar-benar dieksekusi di `supabase/tests/run.mjs` (`npm run test:db`, Postgres 17 via PGlite, tanpa Docker). Rantai lengkap `baseline.sql -> migrations/*.sql -> seed.sql` sudah diterapkan dan lulus 26 asersi lokal. Sumber kebenaran skema tetap database produksi sampai baseline direkonsiliasi dengan dump live; lihat header `baseline.sql` untuk prosedurnya.

## 1. Relasi utama

```mermaid
erDiagram
  members ||--o{ monthly_contributions : "punya"
  members ||--o{ contribution_evaluations : "dievaluasi"
  members ||--o{ session_attendance : "hadir"
  discord_sessions ||--o{ session_attendance : "mencatat"
  members {
    uuid id PK
    text full_name
    text registration_status
    text membership_status
    text hierarchy
    text division
    text[] divisions
    text[] head_of
    text github_username
    text discord_id
    smallint tier
    integer streak
  }
  monthly_contributions {
    uuid member_id FK
    date month
    integer merged_prs
    integer commits
    integer new_works
    integer reports
  }
  contribution_evaluations {
    uuid member_id FK
    date month
    boolean met
    text action
    boolean enforced
  }
  discord_sessions {
    uuid id PK
    timestamptz starts_at
    timestamptz ends_at
    text checkin_code
  }
  session_attendance {
    uuid session_id FK
    uuid member_id FK
    timestamptz checked_in_at
  }
  showcase_items {
    uuid id PK
    text kind
    text source
    text status
    text repo_name
    text title
  }
```

## 2. Tabel

### `members`

Satu baris per akun. `id` sama dengan `auth.users.id`.

| Kelompok | Kolom | Catatan |
| --- | --- | --- |
| Identitas | `id`, `full_name`, `avatar_url` | Publik |
| Kontak privat | `email`, `phone_wa`, `join_reason`, `bio`, `discord_id`, `telegram_username` | Tidak di-grant ke `anon`/`authenticated` |
| Asal | `campus`, `affiliation` | `affiliation`: mahasiswa, pelajar, umum, lainnya |
| Pendaftaran | `registration_status`, `rejection_reason`, `reviewed_by`, `reviewed_at` | `registration_status`: pending, approved, rejected; `rejection_reason` dan `reviewed_by` hanya dibaca server |
| Lifecycle | `membership_status`, `membership_started_at`, `exited_at`, `exit_reason`, `reapply_blocked`, `intake_policy_version`, `is_active` | `membership_status`: active, exited, banned; `exit_reason` hanya dibaca server |
| Struktur | `hierarchy`, `sub_hierarchy`, `roles`, `titles`, `role_title`, `division`, `track`, `secondary_division`, `secondary_track`, `divisions`, `head_of`, `tracks` | `hierarchy`: maintainer, head, lead, member; divisi: builder, creative, cybersecurity |
| GitHub/sosial | `github_username`, `github_url`, `website_url`, `instagram_url`, `threads_url`, `x_url`, `linkedin_url`, `portfolio_url` | Publik |
| Kontribusi | `contribution_standing`, `tier`, `streak`, `total_commits` | `tier` dan `streak` publik (`0`–`4`, `>= 0`); `total_commits` publik; `contribution_standing` hanya dibaca server |
| Metadata | `created_at`, `updated_at` | |

Batasan penting:

- `tier` 0–4, `streak >= 0`.
- `join_reason` minimal 50 karakter setelah trim (jika diisi).
- `secondary_division` tidak boleh sama dengan `division`.
- `divisions` dan `head_of` hanya boleh berisi divisi yang dikenal.
- `discord_id` unik dan berformat 15–25 digit.

### `monthly_contributions`

Angka kontribusi per anggota per bulan. Primary key `(member_id, month)`; `month` selalu tanggal 1.

| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `member_id` | uuid | FK ke `members`, cascade |
| `month` | date | Awal bulan WIB |
| `merged_prs` | integer | PR publik org yang di-merge |
| `external_prs` | integer | PR di luar org (bila dihitung aturan) |
| `commits` | integer | Commit di dalam PR |
| `new_repos` | integer | Repo baru di org |
| `new_works` | integer | Karya berlabel `karya-baru` |
| `reports` | integer | Laporan keamanan diterima |
| `secondary` | jsonb | Progres tugas divisi tambahan |
| `synced_at` | timestamptz | Waktu sinkron |

### `contribution_evaluations`

Hasil evaluasi bulanan. Primary key `(member_id, month)`.

| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `member_id`, `month` | uuid, date | Kunci |
| `met` | boolean | Target terpenuhi |
| `action` | text | `none`, `warn`, `kick`, `recover` |
| `enforced` | boolean | Apakah aksi benar-benar dijalankan |
| `evaluated_at` | timestamptz | |

Baris evaluasi ditulis sebelum aksi untuk mencegah eskalasi saat retry.

### `org_repos`

Cache repo org yang dibuat dalam bulan evaluasi. Primary key `name`.

`name`, `creator_login`, `repo_created_at`, `checked_at`.

### `discord_sessions`

| Kolom | Catatan |
| --- | --- |
| `id` | uuid |
| `title` | |
| `type` | diskusi, sharing, modul, aturan_github, random, lainnya |
| `materi` | |
| `starts_at`, `ends_at` | `ends_at > starts_at` |
| `discord_url` | |
| `checkin_code` | Unik; **tidak di-grant** ke anggota |
| `created_at` | |

### `session_attendance`

Primary key `(session_id, member_id)`; `checked_in_at`. Kehadiran dibaca pemilik dan maintainer.

### `showcase_items`

Kurasi project dan karya.

| Kolom | Catatan |
| --- | --- |
| `id`, `kind`, `source`, `status` | `kind`: project, karya; `source`: github_repo, manual; `status`: pending, published, hidden |
| `repo_name`, `repo_url` | Untuk source GitHub |
| `gh_description`, `gh_topics`, `gh_homepage`, `gh_language`, `gh_stars`, `gh_pushed_at`, `gh_missing`, `gh_synced_at` | Metadata GitHub |
| `title`, `description`, `link_url`, `image_url`, `creator_name` | Override manual |
| `featured`, `sort_order`, `created_at`, `updated_at` | |

Batasan: `github_repo` harus `kind='project'` dan punya `repo_name`; `manual` harus `kind='karya'` dan punya `title` + `link_url`; semua URL harus `https://`.

### Tabel baseline (tidak dibuat di migrasi)

Tabel berikut dipakai kode tetapi DDL-nya tidak ada di repo. Verifikasi ke database produksi sebelum mengandalkan detailnya.

| Tabel | Dipakai untuk |
| --- | --- |
| `community_settings` | `key`, `value` (jsonb), `description`, `updated_at` |
| `learning_materials` | Materi Muara Learn |
| `achievements` | Prestasi komunitas |
| `members` (tabel dasar) | Dibuat sebelum migrasi pertama |

### Objek yang sudah dihapus

- `security_reports` (diganti GitHub Private Vulnerability Reporting)
- `treasury_transactions`, `members.dues_valid_until`, `members.node_type`
- `inbox_messages`, `sent_emails`
- Schema/fungsi AI quota (`ai.*`, `ai_stats`, `consume_quota`, `quota_status`)
- Kolom era kampus: `nim`, `prodi`, `kelas`, `semester`, `angkatan`, `generation`, `city`, `toolchain_narrative`

## 3. Model akses

### Prinsip

1. `anon` dan `authenticated` hanya mendapat grant kolom yang memang publik.
2. Data privat dibaca server dengan service role setelah otorisasi.
3. RLS menentukan baris; grant menentukan kolom. Keduanya harus benar.
4. Trigger melindungi kolom istimewa dari UPDATE/INSERT langsung.

### `members`

- Policy SELECT: baris yang `registration_status='approved'` **dan** `membership_status='active'` **dan** `is_active`, atau baris milik sendiri, atau maintainer.
- Grant SELECT ke `anon`, `authenticated`: allow-list kolom publik (identitas, struktur, sosial, tier/streak, sebagian lifecycle).
- **Catatan:** `membership_started_at`, `exited_at`, `reapply_blocked`, dan `intake_policy_version` saat ini masih termasuk grant tersebut. Ini diketahui dan direncanakan dicabut (FR-17).
- Tidak di-grant: `email`, `phone_wa`, `telegram_username`, `join_reason`, `bio`, `discord_id`, `rejection_reason`, `reviewed_by`, `exit_reason`, `contribution_standing`. Kolom-kolom ini hanya dibaca server dengan service role.
- Tabel memiliki INSERT/UPDATE untuk `authenticated` (baseline), sehingga trigger `harden_member_insert` dan `protect_member_privileged_columns` menjadi pengaman utama.

### Tabel lain

| Tabel | Grant baca | Policy |
| --- | --- | --- |
| `monthly_contributions` | `authenticated` (SELECT) | Baris sendiri atau maintainer |
| `contribution_evaluations` | `authenticated` (SELECT) | Baris sendiri atau maintainer |
| `org_repos` | `authenticated` (SELECT) | Maintainer saja |
| `discord_sessions` | `authenticated` (SELECT kolom tanpa `checkin_code`) | Semua pengguna login |
| `session_attendance` | `authenticated` (SELECT) | Baris sendiri atau maintainer |
| `showcase_items` | tidak ada | Hanya service role |
| `community_settings` | baseline | Verifikasi ke produksi |
| `learning_materials` | baseline | Verifikasi ke produksi |
| `achievements` | baseline | Verifikasi ke produksi |

Semua tabel di atas mengaktifkan RLS. Penulisan dilakukan service role atau Server Action setelah otorisasi.

## 4. Fungsi dan trigger

| Objek | Jenis | Fungsi |
| --- | --- | --- |
| `is_maintainer()` | fungsi (baseline) | Cek peran pemanggil |
| `protect_member_privileged_columns()` | trigger UPDATE | Tolak perubahan kolom istimewa oleh non-maintainer |
| `harden_member_insert()` | trigger INSERT | Paksa nilai aman untuk pendaftar baru |
| `protect_member_lifecycle_columns()` | trigger UPDATE | Kunci kolom lifecycle; hanya RPC yang boleh |
| `stamp_member_intake_policy()` | trigger INSERT | Isi `intake_policy_version` dari policy aktif |
| `sync_member_divisions()` | trigger INSERT/UPDATE | Turunkan `divisions`/`tracks`/`head_of` |
| `request_membership_exit(text)` | RPC `SECURITY DEFINER` | Keluar sukarela dengan masa aktif minimum |

`request_membership_exit` memakai `set_config('app.membership_lifecycle_rpc','on',true)` agar trigger lifecycle mengizinkan update dalam transaksi itu. RPC gagal jika `membership_started_at` kosong.

## 5. Pengaturan (`community_settings`)

| Key | Isi |
| --- | --- |
| `contribution_rules` | Mode enforcement (`dry_run`/`warn_only`/`full`), org, label karya, target per divisi, pengali tier |
| `membership_intake` | Versi policy, masa aktif minimum sebelum exit, blokir reapply, cakupan intake |
| `positions` | Daftar posisi resmi per divisi |
| `discord_roles` | Peta nama role → ID role Discord |

Nilai ini dibaca server. Jangan mengekspos seluruh `value` ke client.

## 6. Riwayat migrasi

| Migrasi | Isi |
| --- | --- |
| `20261017_membership_lifecycle` | Kolom lifecycle, trigger proteksi, stamp policy |
| `20261017_membership_exit_rpc` | RPC keluar sukarela |
| `20261018_database_cleanup` | Idempotensi pembayaran lama, RPC exit versi bersih |
| `20261018_national_intake_scope` | Intake nasional |
| `20261018_rejection_reason_cooldown` | Kolom `rejection_reason` |
| `20261018_treasury_payment_ref_unique` | Unique index pembayaran |
| `20261123_remove_dues_treasury` | Hapus iuran/treasury |
| `20261124_remove_mail_center` | Hapus inbox/broadcast |
| `20261125_open_intake_positions` | Affiliation, posisi, divisi kedua, kontak |
| `20261126_members_privacy` | Grant kolom publik + policy baca |
| `20261127_members_write_hardening` | Trigger insert/update |
| `20261128_contribution_engine` | Tabel kontribusi/evaluasi/repo, standing |
| `20261129_member_tiers` | `tier`, `streak`, grant publik |
| `20261130_discord_sessions` | Sesi dan kehadiran |
| `20261201_bio_private` | Cabut grant `bio` |
| `20261202_divisions_and_heads` | `divisions`, `head_of`, `tracks`, trigger |
| `20261203_drop_campus_era_columns` | Hapus kolom era kampus |
| `20261204_contribution_divisions` | Target tiga divisi, `reports`, `secondary` |
| `20261205_security_reports` | Tabel laporan keamanan (kemudian dihapus) |
| `20261206_drop_security_reports` | Hapus tabel laporan |
| `20261207_drop_ai_quota` | Hapus schema AI quota |
| `20261208_member_discord_id` | `discord_id` + peta role |
| `20261209_showcase_items` | Tabel showcase |

## 7. Cara memverifikasi skema

Sampai baseline tersedia:

1. Minta akses baca (schema-only dump) ke database produksi.
2. Bandingkan dengan dokumen ini dan `src/types/database.ts`.
3. Periksa grant dan policy dengan query katalog (`information_schema.role_table_grants`, `pg_policies`).
4. Jangan menjalankan `supabase db reset` pada project baru dan menganggapnya berhasil.

Setelah baseline ada, dokumen ini harus diperbarui agar menyebut file baseline sebagai sumber utama.
