# Runbook Operasional & Keamanan Minimum

> Acuan spesifikasi: **Section 28.1, Part 5 BE-D10, dan Part 6 BE-L10**.

---

## 1. Alur Diagnosis Insiden Menggunakan Error Code & Reference ID

1. Minta **`error.code`** dan **`error.reference_id`** (`err_...`) dari tiket support atau tampilan error UI (jangan meminta screenshot yang memperlihatkan data pribadi/rahasia).
2. Cari `error_instance_id = <reference_id>` pada log JSON NestJS untuk menemukan tepat satu kejadian error beserta detail server-side.
3. Telusuri **`correlation_id`** (`req_...`) untuk mengikuti alur lengkap dari Next.js BFF hingga NestJS API.
4. Identifikasi domain berdasarkan prefix kode (`AUTH`, `TENANT`, `API`, `DB`, `FILE`, `BIZ`, `WEB`, `SYS`) dan cocokkan waktu kejadian dengan `release` SHA terakhir.

---

## 2. API / Service Down atau Health Check Gagal

- **Tindakan Awal**:
  1. Periksa status service & restart loop: `sudo systemctl status admin-api` (atau `pm2 status`).
  2. Cek probe internal dari host/jaringan internal: `/health/live` dan `/health/ready`.
  3. Periksa 200 baris log terakhir: `sudo journalctl -u admin-api -n 200 --no-pager` (atau `pm2 logs admin-api --lines 200`).
  4. Periksa penggunaan CPU, RAM, dan disk host (`df -h`, `free -m`, `top -bn1`).
- **Pemulihan / Eskalasi**:
  - Jika error startup `SYS-002`, periksa variabel wajib pada `/etc/product/api.env`.
  - Jika terjadi tepat setelah rilis baru dan skema DB masih kompatibel, arahkan symlink rilis kembali ke commit SHA sebelumnya lalu restart service.

---

## 3. Database Tidak Dapat Diakses (`DB-001`) atau Migrasi Gagal

- **Tindakan Awal**:
  1. Periksa status provider Managed PostgreSQL, firewall/VPC/egress IP allowlist, masa berlaku sertifikat TLS, serta saturasi connection pool.
  2. Jika migrasi gagal, **hentikan rollout segera** dan simpan seluruh log status `prisma migrate deploy`.
- **Pemulihan / Eskalasi**:
  - **JANGAN pernah** membuka firewall database ke `0.0.0.0/0`.
  - Jangan mengulang migrasi secara membabi buta; analisis kondisi tabel aktual lalu buat _forward-fix migration_ atau jalankan prosedur restore PITR yang disetujui.

---

## 4. Dugaan Kebocoran Kredensial / Rotasi Kunci Signing Token

- **Tindakan Awal (Containment)**:
  1. Cabut (`revoked_at = NOW()`) seluruh `refresh_tokens` terdampak atau milik akun/tenant terkait.
  2. Batasi akses yang dicurigai dan amankan bukti log + `audit_events`.
- **Pemulihan**:
  1. Rotasi `JWT_ACCESS_SECRET` / pasangan keypair asimetris dan/atau `BFF_SERVICE_IDENTITY_SECRET` di `/etc/product/*.env` (atau secret manager), lalu restart terkontrol service `web` dan `admin-api`.
  2. Tinjau `audit_events` untuk `AUTH.LOGIN.*` dan `AUTH.SESSION.REVOKED`, evaluasi paparan data, dan susun postmortem.

---

## 5. Dugaan Cross-Tenant Data Exposure atau Bypass Otorisasi (`TENANT-003`)

- **Tindakan Awal (Containment)**:
  1. Hentikan/nonaktifkan sementara endpoint atau job yang terdampak.
  2. Amankan log dan `audit_events` dengan filter `tenant_ref`, `actor_ref`, dan `correlation_id`.
- **Pemulihan**:
  1. Identifikasi cakupan tenant dan data yang terakses.
  2. Perbaiki query scoping / policy pada service terkait.
  3. Tambahkan regression test cross-tenant (`TEN-01..TEN-10`) dan verifikasi seluruh batas tenant lulus sebelum membuka kembali layanan.

---

## 6. Backup Gagal atau Uji Restore (Quarterly Restore Drill)

- **Aturan Wajib**: Backup **tidak dianggap valid** sebelum berhasil dipulihkan pada lingkungan terisolasi.
- **Langkah Uji Restore Berkala (minimal per kuartal & setelah perubahan besar)**:
  1. Pulihkan snapshot/PITR Managed PostgreSQL ke instance staging/terisolasi.
  2. Verifikasi jumlah baris tabel inti, integritas foreign key/composite key, dan jalankan smoke test API.
  3. Jalankan pengujian isolasi multi-tenant (`TEN-01..TEN-10`) terhadap data hasil restore.
  4. Catat waktu pemulihan aktual (RTO), titik data (RPO), dan bukti hasil pengujian.
