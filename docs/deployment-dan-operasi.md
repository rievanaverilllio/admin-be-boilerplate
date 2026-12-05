# Panduan Deployment & Production Readiness (V1.4)

> Acuan spesifikasi: **Part 5 — V1.4 Deployment & Production Readiness (BE-D1 sampai BE-D9)**.

---

## 1. Topologi Deployment Baseline

Target awal yang dibakukan adalah **satu Cloud VPS** dengan **Docker Compose** (container `caddy`, `web`, dan `api` terpisah) serta **Managed PostgreSQL** terkelola di luar VPS pada region yang sama/dekat.

```text
Internet
  │  HTTPS :443 (HTTP :80 hanya redirect/ACME)
  ▼
Caddy Reverse Proxy [satu-satunya container dengan public ports 80/443]
  │  jaringan: edge
  ▼
Next.js BFF (:3000) [jaringan: edge, app — tanpa host port publik]
  ├──► Managed PostgreSQL: DB app_sessions (role: session_runtime)
  └──► jaringan Docker internal `app` (http://api:3001)
         │
         ▼
       NestJS API (:3001) [jaringan: app — internal: true, TANPA host port publik]
         └──► Managed PostgreSQL: DB app_business (role: app_runtime)
```

> **Catatan Availability**: Satu VPS adalah _single point of failure_. Konfigurasi ini sesuai untuk peluncuran awal dengan maintenance window terencana. Jika SLA menuntut High Availability (HA), gunakan minimal dua compute instance + load balancer terkelola.

---

## 2. File Konfigurasi Deployment yang Tersedia

- [`Dockerfile`](../Dockerfile): Multi-stage build memakai base image Node LTS yang dipin (`node:20.19.2-bookworm-slim`), menghapus devDependencies di stage runtime, berjalan sebagai user non-root `nestjs`, dan menyediakan `HEALTHCHECK` ke `/health/live`.
- [`deploy/compose.yaml`](../deploy/compose.yaml):
  - Hanya `caddy` yang mem-publish port `80:80` dan `443:443`.
  - Container `api` berada di jaringan `app` (`internal: true`), memakai `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`, dan rotasi log JSON (`max-size: 20m`, `max-file: 5`).
  - Image di-pin menggunakan `${RELEASE_SHA}` hasil build CI (bukan tag `latest`).
- [`deploy/Caddyfile`](../deploy/Caddyfile): Mengarahkan domain publik **hanya** ke `web:3000`. API NestJS tidak memiliki domain publik.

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

- Jangan pernah menyimpan secret nyata di repository, Docker image, build log, atau response API.
- Di VPS, simpan file env di luar repository (mis. `/etc/product/api.env`) dengan kepemilikan terbatas dan permission ketat:
  ```bash
  sudo chown root:deploy /etc/product/api.env
  sudo chmod 0600 /etc/product/api.env
  ```
- Wajib set pada `/etc/product/api.env` di production:
  - `NODE_ENV=production`
  - `PORT=3001`
  - `LOG_LEVEL=info` _(dilarang `debug`)_
  - `REQUIRE_BFF_SERVICE_IDENTITY=true`
  - `JWT_ALGORITHM=RS256` atau `EdDSA` (disarankan asimetris di production) beserta kunci private/public yang kuat.
  - `CORS_ALLOWED_ORIGINS=` _(kosongkan bila NestJS hanya diakses Next.js BFF secara privat)_.

---

## 5. Pola Migrasi Database Aman (Zero-Downtime)

Jangan pernah menjalankan `prisma migrate dev` di production. Gunakan `npm run prisma:migrate:deploy` dari pipeline CI/CD sebelum rollout container baru, dengan pola **Expand → Deploy → Backfill → Verify → Contract**:

1. **Expand**: Tambah kolom/tabel/index baru yang _nullable_ dan kompatibel dengan kode lama.
2. **Deploy Compatible Code**: Rilis aplikasi yang kompatibel dengan skema lama dan baru.
3. **Backfill**: Isi data lama secara bertahap (_bounded & retryable batches_).
4. **Verify**: Verifikasi jumlah baris, constraint, dan integritas lintas tenant.
5. **Contract**: Hapus kolom/skema lama hanya setelah masa transisi selesai.

---

## 6. Health Probes & Monitoring Minimum

- **Liveness** (`GET /health/live`): Ringan, tanpa query DB. Dipakai Docker `HEALTHCHECK` untuk mendeteksi proses hang.
- **Readiness** (`GET /health/ready`): Mengecek koneksi PostgreSQL dengan timeout pendek 2 detik; mengembalikan `503 DB-001` bila DB tidak siap. Hanya diakses dari jaringan internal.
- **Alert Minimum**: Lonjakan HTTP 5xx, `DB-001`, timeout upstream (`API-003`), lonjakan `AUTH-001` (brute force), lonjakan `TENANT-002/003/004`, disk > 80%, CPU/RAM > 85%, dan kegagalan backup otomatis.

---

## 7. Checklist Go-Live Produksi (BE-D9)

Tandai hanya setelah ada bukti verifikasi aktual:

- [ ] Domain, DNS, HTTPS otomatis Caddy, dan redirect HTTP→HTTPS berfungsi.
- [ ] Cloud/host firewall hanya membuka TCP 80 & 443 (SSH dibatasi IP/VPN + SSH key saja); NestJS `3001` & PostgreSQL `5432` tidak terbuka ke internet.
- [ ] Container berjalan dari image immutable bertag commit SHA (bukan build di VPS produksi) dengan user non-root.
- [ ] Managed PostgreSQL memakai TLS, private endpoint / static IP allowlist, backup harian otomatis, dan pemisahan role `app_runtime` vs `session_runtime`.
- [ ] Swagger `/api/docs` dipastikan **nonaktif** di production (`NODE_ENV=production`).
- [ ] Tidak ada secret di repository, image, atau log runtime.
- [ ] Seluruh pengujian (`typecheck`, `build`, unit test, E2E, `BE-SEC-*`, `TEN-01..10`, `BE-L11`) lulus di CI.
- [ ] Migrasi telah diuji di staging; backup checkpoint & rencana forward-fix tersedia.
- [ ] Monitoring, rotasi log Docker, alert 5xx/DB/security, dan [runbook operasional](./runbooks.md) siap digunakan.
