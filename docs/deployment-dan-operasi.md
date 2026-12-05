# Panduan Deployment & Production Readiness (V1.4 — Non-Docker / Direct VPS)

> Acuan spesifikasi: **Part 5 — V1.4 Deployment & Production Readiness (BE-D1 sampai BE-D9)** dengan runtime **Node.js 20 LTS langsung di VPS (systemd / PM2)** tanpa Docker.

---

## 1. Topologi Deployment Baseline

Target awal adalah **satu Cloud VPS** yang menjalankan **Caddy** (reverse proxy publik), **Next.js BFF** (`127.0.0.1:3000`), dan **NestJS API** (`127.0.0.1:3001`) sebagai service OS terpisah (non-root via `systemd` atau `PM2`), serta **Managed PostgreSQL** terkelola di luar VPS pada region yang sama/dekat.

```text
Internet
  │  HTTPS :443 (HTTP :80 hanya redirect/ACME)
  ▼
Caddy Reverse Proxy [satu-satunya proses yang mendengarkan port publik 80/443]
  │  loopback 127.0.0.1:3000
  ▼
Next.js BFF (127.0.0.1:3000 — user OS non-root)
  ├──► Managed PostgreSQL: DB app_sessions (role: session_runtime)
  └──► loopback / jaringan privat: http://127.0.0.1:3001
         │
         ▼
       NestJS API (127.0.0.1:3001 — user OS non-root `nestjs`, TANPA port publik)
         └──► Managed PostgreSQL: DB app_business (role: app_runtime)
```

> **Catatan Availability**: Satu VPS adalah _single point of failure_. Konfigurasi ini sesuai untuk peluncuran awal dengan maintenance window terencana. Jika SLA menuntut High Availability (HA), gunakan minimal dua VPS/instance di belakang load balancer terkelola.

---

## 2. File & Konfigurasi Layanan di VPS

- [`deploy/Caddyfile`](../deploy/Caddyfile): Mengarahkan domain publik **hanya** ke Next.js (`127.0.0.1:3000`). NestJS API (`:3001`) tidak memiliki domain publik dan diblokir oleh firewall host.
- **Contoh Unit `systemd` (`/etc/systemd/system/admin-api.service`)**:
  - Jalankan sebagai user non-root `nestjs` dengan `EnvironmentFile=/etc/product/api.env`.
  - Build artifact (`dist/`, `node_modules/`, `prisma/`) dilakukan di CI, lalu disalin immutable ke direktori rilis (`/opt/product/releases/<COMMIT_SHA>`).
  - Aktifkan `Restart=on-failure`, `NoNewPrivileges=true`, dan log diarahkan ke `journald` (terotasi otomatis).

---

## 3. Pemisahan Database & Role pada Managed PostgreSQL

Meskipun berada pada satu cluster Managed PostgreSQL, pisahkan database dan kredensialnya:

| Database / Role                    | Pemilik Akses                        | Hak Minimum                                                                             |
| ---------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------- |
| `app_business` / `app_runtime`     | NestJS API (`DATABASE_URL`)          | CRUD tabel domain saja; **tanpa** `SUPERUSER`, `CREATEDB`, `CREATEROLE`, atau DDL umum. |
| `app_sessions` / `session_runtime` | Next.js BFF (`SESSION_DATABASE_URL`) | Baca/tulis/cabut session saja; **tidak dapat membaca** `app_business`.                  |
| `migration_role`                   | Job migrasi CI/CD                    | Hak DDL hanya saat menjalankan `npm run prisma:migrate:deploy`; tidak dipakai runtime.  |

**Aturan jaringan DB**: Utamakan private VPC endpoint. Jika belum tersedia, batasi firewall Managed PostgreSQL hanya ke **static egress IP VPS** + wajib TLS (`sslmode=verify-full` bila didukung). **Jangan pernah** membuka allowlist `0.0.0.0/0`.

---

## 4. Manajemen Secret di VPS & CI/CD

- Jangan pernah menyimpan secret nyata di repository, build log, atau response API.
- Di VPS, simpan file env di luar direktori kode (mis. `/etc/product/api.env`) dengan permission ketat:
  ```bash
  sudo chown root:nestjs /etc/product/api.env
  sudo chmod 0640 /etc/product/api.env
  ```
- Wajib set pada `/etc/product/api.env` di production:
  - `NODE_ENV=production`
  - `PORT=3001`
  - `LOG_LEVEL=info` _(dilarang `debug`)_
  - `REQUIRE_BFF_SERVICE_IDENTITY=true`
  - `LOG_PSEUDONYM_SECRET=<secret-unik-min-16-karakter>` _(default dev ditolak di production)_
  - `JWT_ALGORITHM=RS256` atau `EdDSA` (disarankan asimetris di production) beserta kunci private/public yang kuat.
  - `CORS_ALLOWED_ORIGINS=` _(kosongkan bila NestJS hanya diakses Next.js BFF secara privat)_.

---

## 5. Pola Migrasi Database Aman (Zero-Downtime)

Jangan pernah menjalankan `prisma migrate dev` di production. Gunakan `npm run prisma:migrate:deploy` dari pipeline rilis sebelum restart service baru, dengan pola **Expand → Deploy → Backfill → Verify → Contract**:

1. **Expand**: Tambah kolom/tabel/index baru yang _nullable_ dan kompatibel dengan kode lama.
2. **Deploy Compatible Code**: Rilis aplikasi yang kompatibel dengan skema lama dan baru.
3. **Backfill**: Isi data lama secara bertahap (_bounded & retryable batches_).
4. **Verify**: Verifikasi jumlah baris, constraint, dan integritas lintas tenant.
5. **Contract**: Hapus kolom/skema lama hanya setelah masa transisi selesai.

---

## 6. Health Probes & Monitoring Minimum

- **Liveness** (`GET /health/live`): Ringan, tanpa query DB.
- **Readiness** (`GET /health/ready`): Mengecek koneksi PostgreSQL dengan timeout pendek 2 detik; mengembalikan `503 DB-001` bila DB tidak siap. Wajib menyertakan `X-Service-Identity` di production.
- **Log & Rotasi**: Pino menulis structured JSON ke stdout/stderr → dikumpulkan `systemd-journald` (atur `SystemMaxUse` / `MaxRetentionSec`) atau diteruskan ke penyedia log cloud.
- **Alert Minimum**: Lonjakan HTTP 5xx, `DB-001`, timeout upstream (`API-003`), lonjakan `AUTH-001` (brute force), lonjakan `TENANT-002/003/004`, disk > 80%, CPU/RAM > 85%, dan kegagalan backup otomatis.

---

## 7. Checklist Go-Live Produksi (BE-D9)

Tandai hanya setelah ada bukti verifikasi aktual:

- [ ] Domain, DNS, HTTPS otomatis Caddy, dan redirect HTTP→HTTPS berfungsi.
- [ ] Cloud/host firewall hanya membuka TCP 80 & 443 (SSH dibatasi IP/VPN + SSH key saja); port NestJS `3001` & PostgreSQL `5432` tidak terbuka ke internet.
- [ ] Service NestJS & Next.js berjalan sebagai user OS non-root dari artifact build CI (bukan build di host produksi).
- [ ] Managed PostgreSQL memakai TLS, private endpoint / static IP allowlist, backup harian otomatis, dan pemisahan role `app_runtime` vs `session_runtime`.
- [ ] Swagger `/api/docs` dipastikan **nonaktif** di production (`NODE_ENV=production`).
- [ ] Tidak ada secret di repository, artifact, atau log runtime.
- [ ] Seluruh pengujian (`format:check`, `typecheck`, `lint`, `build`, unit test, E2E, `BE-SEC-*`, `TEN-01..10`, `BE-L11`, `npm audit --omit=dev`) lulus di CI.
- [ ] Migrasi telah diuji di staging; backup checkpoint & rencana forward-fix tersedia.
- [ ] Monitoring, rotasi log `journald`/host, alert 5xx/DB/security, dan [runbook operasional](./runbooks.md) siap digunakan.
