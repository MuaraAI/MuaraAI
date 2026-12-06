# Runbook Operasi MuaraAI

Panduan untuk maintainer yang menjalankan situs. Fokus pada operasi rutin dan cara menangani kegagalan. Untuk struktur kode, lihat [architecture.md](architecture.md); untuk database, lihat [schema.md](schema.md).

## 1. Environment

| Variabel | Dipakai oleh | Jika hilang |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Semua | Aplikasi gagal start |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Semua | Aplikasi gagal start |
| `SUPABASE_SERVICE_ROLE_KEY` | Admin, cron, aksi server | Fitur admin dan cron gagal |
| `GITHUB_ORG_TOKEN` | Cron kontribusi, undangan org | Kontribusi defer; undangan gagal |
| `CRON_SECRET` | `/api/cron/contributions` | Cron membalas 500 |
| `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID` | Role sync | Sync membalas "belum diatur" |
| `DISCORD_WEBHOOK_URL` | Notifikasi maintainer | Notifikasi tidak terkirim |
| `RESEND_API_KEY`, `MAINTAINER_EMAIL` | Email | Email tidak terkirim |
| `MUARA_DEV_MOCK` | Development saja | Tidak aktif |

Jangan pernah menaruh nilai secret di repo, issue, atau chat. Simpan di Vercel Project Settings → Environment Variables dan di password manager tim.

## 2. Deploy

1. Pastikan CI hijau (install, typecheck, test, build) dan jalankan `npm test`, `npm run typecheck`, `npm run build` secara lokal bila perlu.
2. Terapkan migrasi database yang baru: **aditif dulu**, lalu deploy kode.
3. Untuk migrasi yang menghapus kolom/tabel: deploy kode yang tidak lagi membacanya **dulu**, baru jalankan migrasi.
4. Deploy ke Vercel.
5. Cek `GET /api/health` mengembalikan 200.
6. Cek halaman publik (`/`, `/members`, `/projects`) dan login.
7. Cek log cron pada run berikutnya.

Rollback kode: promote deployment sebelumnya di Vercel. Migrasi aditif tidak perlu dibalik. Migrasi destruktif tidak punya rollback otomatis; pulihkan dari backup.

## 3. Cron kontribusi

- Jadwal: `0 17 * * *` UTC = 00:00 WIB.
- Endpoint: `GET /api/cron/contributions`.
- Auth: `Authorization: Bearer $CRON_SECRET`.
- Batas: `maxDuration=60` detik; engine memberi budget internal 45 detik.

### Menjalankan manual

```bash
curl -i "https://muaraai.com/api/cron/contributions" \
  -H "Authorization: Bearer $CRON_SECRET"
```

Lokal:

```bash
curl -i "http://localhost:3000/api/cron/contributions" \
  -H "Authorization: Bearer $CRON_SECRET"
```

Respons yang mungkin:

| Status | Arti | Tindakan |
| --- | --- | --- |
| 200 `{ok:true,summary}` | Run selesai | Baca `summary`: jumlah dievaluasi, defer, warn, kick |
| 401 | Secret salah/tidak dikirim | Samakan `CRON_SECRET` di Vercel dan pemanggil |
| 405 | Metode bukan GET | Gunakan GET |
| 500 `CRON_SECRET is not configured` | Env kosong | Set env, redeploy |
| 500 `Sync failed` | Error tak terduga | Lihat log Vercel dengan prefix `[cron:contributions]` |

### Jika run parsial atau defer

Engine menunda anggota yang data GitHub-nya tidak lengkap. Saat ini tidak ada alert otomatis; periksa `summary` dan log.

Penyebab umum:

- `GITHUB_ORG_TOKEN` tidak valid atau kedaluwarsa.
- Rate limit GitHub (search API) tercapai.
- PR lebih dari batas pagination (250 PR/bulan) sehingga data dianggap tidak lengkap.
- Repo privat (belum dihitung).

Tindakan: perbaiki token, tunggu rate limit reset, lalu jalankan manual. Jangan mengubah data evaluasi manual kecuali memahami idempotensinya.

## 4. Discord role sync

Prasyarat:

- `DISCORD_BOT_TOKEN` dan `DISCORD_GUILD_ID` diset.
- Bot punya izin **Manage Roles**.
- Role bot berada **di atas** semua role yang dikelola.
- Peta role ada di `community_settings`, key `discord_roles` (nama role → ID role).

Alur: anggota menghubungkan akun Discord di dashboard, lalu sync berjalan saat approve, saat role berubah, saat menghubungkan, atau lewat tombol **Role Discord** di `/admin/members`.

Gejala dan tindakan:

| Gejala | Kemungkinan penyebab | Tindakan |
| --- | --- | --- |
| "DISCORD_BOT_TOKEN atau DISCORD_GUILD_ID belum diatur" | Env kosong | Set env, redeploy |
| "Peta role Discord belum diatur" | Key `discord_roles` kosong | Isi peta role |
| Sebagian role gagal | Role bot di bawah role target, atau izin kurang | Naikkan posisi role bot, beri Manage Roles |
| Anggota tidak tersentuh | Belum menghubungkan Discord | Minta anggota menghubungkan akun |
| Role `Member` tidak berubah | Memang tidak dikelola portal | Biarkan auto-role Discord |

Jangan menambahkan role yang tidak ada di peta; sync hanya menyentuh role yang dikelola.

## 5. GitHub

- Undangan org dan pembacaan PR memakai `GITHUB_ORG_TOKEN`.
- Undangan memerlukan izin organisasi yang sesuai; jika gagal, approve tetap tercatat dan maintainer harus mengundang manual.
- Cron kontribusi hanya membaca repo **publik** org.
- Token dengan scope berlebih meningkatkan risiko. Gunakan token khusus bot/organisasi dan rotasi berkala.

Jika GitHub down: cron akan defer, bukan menganggap gagal. Jalankan ulang setelah pulih.

## 6. Supabase

- OAuth lokal: Redirect URL `http://localhost:3000/api/auth/callback`.
- Produksi: Redirect URL `https://muaraai.com/api/auth/callback`.
- Jangan menonaktifkan RLS untuk "memperbaiki" akses. Perbaiki policy atau gunakan service role setelah otorisasi.
- Service role key hanya di server. Jika bocor: rotasi di Supabase, perbarui Vercel, redeploy, lalu audit log.
- Belum ada baseline schema di repo. Jangan mengharapkan `supabase db reset` berhasil dari repo saat ini.

## 7. Operasi keanggotaan

| Tindakan | Lokasi | Catatan |
| --- | --- | --- |
| Approve/reject | `/admin/review` | Reject menyimpan alasan dan cooldown |
| Ubah peran/divisi | `/admin/members` | Perubahan ditulis ke GitHub team dan Discord |
| Keluar sukarela | `/membership-exit` | RPC `request_membership_exit`; butuh `membership_started_at` dan masa aktif minimum |
| Ban | Database/admin | Set `membership_status='banned'`; portal mengarahkan ke halaman status |
| Reapply | `/onboarding` | Hanya setelah cooldown; exit dapat memblokir reapply permanen |

Jangan mengubah kolom lifecycle langsung dengan client user; trigger akan menolak. Gunakan service role atau RPC.

## 8. Health dan monitoring

```bash
curl -s "https://muaraai.com/api/health" | jq
```

- `200` + `ok:true`: Supabase merespons dan env wajib lengkap.
- `503`: cek field `missing` dan `supabase`.
- Endpoint tidak mengembalikan nilai secret.

Yang belum ada:

- Uptime monitor eksternal.
- Alert otomatis untuk cron parsial atau error 500.
- Dashboard metrik.

Saran sementara: pasang monitor eksternal ke `/api/health` dan periksa log Vercel setelah cron harian.

## 9. Rate limit dan penyalahgunaan

Saat ini belum ada rate limit aplikasi untuk pendaftaran. Jika terjadi spam:

1. Pantau notifikasi maintainer dan tabel `members` untuk akun baru.
2. Blokir/ban akun dan IP di Vercel Firewall jika perlu.
3. Nonaktifkan sementara alur pendaftaran lewat perubahan kode (butuh deploy), bukan dengan mematikan RLS.
4. Simpan bukti sebelum menghapus data.

Rate limit intake adalah item PRD yang belum diterapkan. Setelah ada, dokumentasikan ambang dan pesan 429 di sini.

## 10. Insiden umum

### Situs 503 / health gagal

1. Cek `missing` di respons health.
2. Cek status Supabase.
3. Cek env Vercel dan redeploy.
4. Cek log runtime Vercel.

### Login gagal

1. Cek Redirect URL di Supabase.
2. Cek cookie domain (`muaraai.com`) dan SameSite.
3. Cek callback log.
4. Pastikan akun GitHub punya email yang bisa dibaca.

### Anggota melihat data orang lain

Anggap serius:

1. Nonaktifkan deployment yang bermasalah.
2. Periksa grant dan policy di database.
3. Rotasi service role jika ada indikasi kebocoran.
4. Simpan log dan buka laporan privat.

### Deploy rusak

1. Rollback ke deployment sebelumnya.
2. Jika perubahan database penyebabnya, pulihkan dari backup.
3. Catat waktu dan perubahan di catatan rilis.
