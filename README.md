# Admin Backend Boilerplate (NestJS V1.4.1)

Template backend **production-ready** untuk aplikasi SaaS multi-tenant berbasis **NestJS 12**, **TypeScript Strict (ESM)**, **PostgreSQL + Prisma ORM (shared schema + `tenant_id`)**, **Structured JSON Logging (Pino)**, dan **Katalog Error Code Terpusat (`PREFIX-NNN`)**.

Dirancang mengikuti spesifikasi **Backend Boilerplate V1.4.1** dengan pendekatan **Modular Monolith Anti-Overengineering**: fondasi keamanan, isolasi tenant, audit trail, dan observability langsung aktif sejak hari pertama, tanpa menambah infrastruktur berat (Redis, Kafka, microservices) sebelum ada pemicu terukur.

---

## Daftar Isi

1. [Gambaran Umum & Fitur Utama](#1-gambaran-umum--fitur-utama)
2. [Prasyarat](#2-prasyarat)
3. [Instalasi & Menjalankan Secara Lokal](#3-instalasi--menjalankan-secara-lokal)
4. [Konfigurasi Environment (`.env`)](#4-konfigurasi-environment-env)
5. [Struktur Direktori Proyek](#5-struktur-direktori-proyek)
6. [Daftar Endpoint Bawaan](#6-daftar-endpoint-bawaan)
7. [Kontrak Response & Error Standar](#7-kontrak-response--error-standar)
8. [Daftar Perintah NPM](#8-daftar-perintah-npm)
9. [Indeks Dokumentasi Lengkap](#9-indeks-dokumentasi-lengkap)
10. [Troubleshooting Umum](#10-troubleshooting-umum)

---

## 1. Gambaran Umum & Fitur Utama

- **Arsitektur Modular Monolith yang Terpisah Rapi (`src/modules/*`)**: Setiap domain bisnis (`auth`, `users`, `tenants`, `memberships`, `roles`, `permissions`, `audit`, `projects`) terisolasi dalam folder modulnya masing-masing dengan sub-folder seragam (`controllers/`, `services/`, `dto/`, `<modul>.module.ts`) agar mudah dirawat oleh tim.
- **Keamanan Default-Deny pada Seluruh Endpoint**:
  - Semua route dilindungi secara otomatis oleh pipeline guard global:
    `Rate Limit` → `Service Identity (BFF)` → `JWT Authentication` → `Tenant Context Resolver` → `RBAC Permissions` → `DTO ValidationPipe`.
  - Route publik harus ditandai secara eksplisit dengan `@Public()`.
- **Isolasi Multi-Tenant Sejak Tabel Pertama**:
  - Satu PostgreSQL shared schema dengan `tenant_id NOT NULL`, composite foreign key lintas tabel (`(role_id, tenant_id)`), dan query wajib tersaring oleh `tenantId` hasil verifikasi server (bukan dari body request).
  - Akses lintas tenant dikembalikan sebagai `404` (`TENANT-003`) untuk mencegah resource enumeration.
- **Logging Terpusat & Katalog Error Code Resmi (V1.4.1)**:
  - Log JSON terstruktur via **Pino** ke stdout/stderr lengkap dengan `correlation_id` (`req_...`), `request_id` (`api_...`), `error_instance_id` (`err_...`), `route_template`, dan `tenant_ref`/`actor_ref` ter-pseudonimkan.
  - Redaction otomatis untuk password, token, cookie, header `Authorization`, `x-service-identity`, OTP, dan `DATABASE_URL`.
  - 22 kode error stabil (`AUTH-001` sampai `SYS-002`) dan 8 `event_code` operasional/audit resmi.
- **Siap Produksi (Deployment V1.4)**:
  - `Dockerfile` multi-stage non-root, template `deploy/compose.yaml` + `deploy/Caddyfile` (NestJS tidak pernah memiliki port publik), probe `/health/live` & `/health/ready`, serta generator OpenAPI (`docs/openapi.json`) untuk Next.js BFF.

---

## 2. Prasyarat

Pastikan mesin pengembangan Anda memiliki:

- **Node.js** `v20 LTS` atau lebih baru (disarankan `20.19.2` sesuai pin di `Dockerfile`).
- **npm** `v10+`.
- **PostgreSQL** `15+` (lokal atau Managed PostgreSQL) jika ingin menjalankan migrasi dan API secara live.
  > Catatan: Seluruh unit test dan E2E security test berjalan deterministik menggunakan in-memory mock sehingga dapat dijalankan **tanpa** PostgreSQL aktif.

---

## 3. Instalasi & Menjalankan Secara Lokal

```bash
# 1. Salin template environment
cp .env.example .env

# 2. Instal dependensi
npm ci

# 3. (Opsional) Jalankan PostgreSQL 16 lokal via Docker Compose dev
npm run db:dev:up

# 4. Generate Prisma Client, jalankan migrasi, dan isi data seed lokal (cocok dengan http/api.http)
npm run prisma:generate
npm run prisma:migrate:dev
npm run prisma:seed

# 5. Jalankan server development (port default 3001)
npm run start:dev
```

Akun dev bawaan hasil `npm run prisma:seed` _(dilarang & otomatis diblokir di production)_:

- **Admin Tenant A**: `admin@acme.test` / `StrongPass123!` (Tenant ID: `11111111-1111-4111-8111-111111111111`)
- **Viewer Tenant A**: `viewer@acme.test` / `StrongPass123!` (hanya izin baca — cocok untuk uji `403 AUTH-004`)
- **Tenant B** (`22222222-2222-4222-8222-222222222222`) & Project B (`eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee`) siap untuk uji isolasi lintas tenant (`404 TENANT-003`).

Setelah server berjalan di mode development:

- **Base URL API**: `http://localhost:3001/api/v1`
- **Swagger / OpenAPI UI**: `http://localhost:3001/api/docs` _(otomatis mati jika `NODE_ENV=production`)_
- **Liveness Probe**: `http://localhost:3001/health/live`
- **Readiness Probe**: `http://localhost:3001/health/ready`

---

## 4. Konfigurasi Environment (`.env`)

Aplikasi memvalidasi seluruh environment variable saat startup melalui [validation.schema.ts](./src/config/validation.schema.ts). Jika ada variabel wajib yang kosong atau tidak valid, aplikasi akan langsung berhenti secara aman dengan log `FATAL` berlabel `SYS-002`.

| Variabel                                           | Wajib          | Default                              | Penjelasan                                                                       |
| -------------------------------------------------- | -------------- | ------------------------------------ | -------------------------------------------------------------------------------- |
| `NODE_ENV`                                         | Tidak          | `development`                        | `development`, `test`, `staging`, atau `production`.                             |
| `PORT`                                             | Tidak          | `3001`                               | Port internal NestJS (sesuai topologi V1.4 `api:3001`).                          |
| `SERVICE_NAME`                                     | Tidak          | `admin-api`                          | Nama service yang ditulis pada setiap baris log JSON.                            |
| `RELEASE_VERSION`                                  | Tidak          | `0.0.1`                              | Versi rilis / commit SHA untuk korelasi log saat insiden.                        |
| `LOG_LEVEL`                                        | Tidak          | `info`                               | `fatal`, `error`, `warn`, `info`, atau `debug` (`debug` dilarang di production). |
| `DATABASE_URL`                                     | **Ya**         | —                                    | Connection string PostgreSQL untuk database bisnis (`app_business`).             |
| `JWT_ALGORITHM`                                    | Tidak          | `HS256`                              | Allowlist: `HS256`, `RS256`, `ES256`, atau `EdDSA` (tidak boleh `none`).         |
| `JWT_ACCESS_SECRET`                                | Jika `HS256`   | —                                    | Secret minimal 32 karakter untuk signing JWT lokal/simetris.                     |
| `JWT_ACCESS_PRIVATE_KEY` / `JWT_ACCESS_PUBLIC_KEY` | Jika asimetris | —                                    | Kunci PEM PKCS8/SPKI untuk `RS256` / `ES256` / `EdDSA`.                          |
| `JWT_ISSUER` / `JWT_AUDIENCE`                      | Tidak          | `admin-be-boilerplate` / `admin-bff` | Divalidasi ketat pada setiap access token.                                       |
| `REQUIRE_BFF_SERVICE_IDENTITY`                     | Tidak          | `true` di prod, `false` di dev       | Mengaktifkan verifikasi header `x-service-identity` dari Next.js BFF.            |
| `BFF_SERVICE_IDENTITY_SECRET`                      | Jika aktif     | —                                    | Secret minimal 32 karakter untuk otentikasi workload BFF.                        |
| `CORS_ALLOWED_ORIGINS`                             | Tidak          | `""` (nonaktif)                      | Daftar exact origin dipisah koma. Wildcard `*` selalu ditolak.                   |
| `LOG_PSEUDONYM_SECRET`                             | Tidak          | Dev key                              | Secret HMAC (min. 16 karakter) untuk membuat `tenant_ref` & `actor_ref`.         |
| `OUTBOUND_HOST_ALLOWLIST`                          | Tidak          | `""`                                 | Daftar hostname eksternal yang diizinkan oleh SSRF guard.                        |

Lihat contoh lengkap pada [.env.example](./.env.example).

---

## 5. Struktur Direktori Proyek

Setiap modul bisnis ditempatkan secara terpisah di `src/modules/<nama-modul>/` dengan struktur internal yang **seragam** agar mudah dipahami dan dirawat:

```text
admin-be-boilerplate/
├── .github/
│   └── workflows/ci.yml               # Pipeline CI quality gate (typecheck, lint, test, e2e, build, audit)
├── compose.dev.yaml                   # PostgreSQL 16 khusus development lokal (bukan production)
├── prisma/
│   ├── schema.prisma                  # Skema PostgreSQL multi-tenant (shared schema + tenant_id)
│   └── seed.mjs                       # Seed idempotent data sintetis lokal (cocok dengan http/api.http)
├── deploy/
│   ├── compose.yaml                   # Template Docker Compose produksi (Caddy + Web + API privat)
│   └── Caddyfile                      # Konfigurasi reverse proxy publik hanya ke Next.js BFF
├── http/                              # Koleksi template hit API (REST Client / JetBrains)
│   ├── api.http                       # Request siap klik semua endpoint bawaan + auto-token
│   ├── _template-modul.http           # Template copy-paste hit API untuk modul baru
│   └── README.md                      # Panduan penggunaan koleksi .http & import Postman/Bruno
├── docs/                              # Seluruh dokumentasi teknis & operasional (Bahasa Indonesia)
│   ├── architecture.md                # Arsitektur, request lifecycle, trust boundary & ADR-BE-001
│   ├── panduan-membuat-modul-baru.md  # Panduan langkah-demi-langkah + contoh membuat modul baru
│   ├── permission-catalog.md          # Katalog permission RBAC & cara pemakaiannya
│   ├── logging-dan-error-handling.md  # Standar Pino JSON, correlation/reference ID & redaction
│   ├── deployment-dan-operasi.md      # Panduan deployment VPS, Managed PostgreSQL & Go-Live gate
│   ├── runbooks.md                    # Runbook penanganan insiden & pemulihan operasional
│   └── openapi.json                   # Kontrak OpenAPI 3.0 hasil generate untuk Next.js BFF
├── scripts/
│   ├── create-module.mjs              # Generator CLI modul baru fleksibel (npm run module:create)
│   └── generate-openapi.mjs           # Script ekspor kontrak OpenAPI
├── src/
│   ├── main.ts                        # Entrypoint bootstrap aplikasi
│   ├── app.module.ts                  # Root module & registrasi global guard/interceptor/filter
│   ├── bootstrap/
│   │   └── configure-app.ts           # Konfigurasi HTTP bersama (helmet, CORS, prefix, Swagger)
│   ├── config/
│   │   ├── configuration.ts           # Typed config loader
│   │   └── validation.schema.ts       # Validasi env Zod (fail-fast SYS-002)
│   ├── common/                        # Cross-cutting infrastructure (BUKAN business logic)
│   │   ├── constants/                 # Permission keys, Event codes, Header names
│   │   ├── decorators/                # @Public, @RequirePermissions, @CurrentUser, @CurrentTenant, @IdempotencyKey
│   │   ├── dto/                       # PaginationQueryDto, PaginatedResult, ErrorResponseDto
│   │   ├── errors/                    # error-codes.ts, app-exception.ts, global-exception.filter.ts, error-catalog.md
│   │   ├── guards/                    # Throttler, ServiceIdentity, JwtAuth, TenantContext, Permissions
│   │   ├── http/                      # OutboundHttpClient (hit API eksternal aman SSRF + timeout API-003/004)
│   │   ├── interceptors/              # ResponseEnvelopeInterceptor
│   │   ├── logging/                   # AppLoggerService (Pino), CorrelationIdMiddleware, Redaction, HttpLoggingInterceptor
│   │   ├── pipes/                     # Global ValidationPipe (API-001)
│   │   └── security/                  # SSRF outbound URL guard & verifikasi Webhook HMAC-SHA256
│   ├── infrastructure/
│   │   └── database/                  # DatabaseModule & PrismaService
│   ├── health/                        # HealthModule (/health/live & /health/ready)
│   └── modules/                       # Modul domain terpisah & seragam
│       ├── auth/                      # Autentikasi, Argon2id, JWT, rotasi refresh token
│       │   ├── controllers/
│       │   ├── dto/
│       │   ├── services/
│       │   └── auth.module.ts
│       ├── users/                     # Profil user & daftar anggota tenant
│       │   ├── controllers/
│       │   ├── dto/
│       │   ├── services/
│       │   └── users.module.ts
│       ├── tenants/                   # Info tenant aktif & lifecycle tenant
│       │   ├── controllers/
│       │   ├── dto/
│       │   ├── services/
│       │   └── tenants.module.ts
│       ├── memberships/               # Keanggotaan user-tenant, verifikasi & switch tenant
│       │   ├── controllers/
│       │   ├── dto/
│       │   ├── services/
│       │   └── memberships.module.ts
│       ├── roles/                     # Manajemen role & penugasan role tenant (ter-audit)
│       │   ├── controllers/
│       │   ├── dto/
│       │   ├── services/
│       │   └── roles.module.ts
│       ├── permissions/               # Permission efektif user & katalog permission
│       │   ├── controllers/
│       │   ├── dto/
│       │   ├── services/
│       │   └── permissions.module.ts
│       ├── audit/                     # Append-only audit trail & query audit per tenant
│       │   ├── controllers/
│       │   ├── dto/
│       │   ├── services/
│       │   └── audit.module.ts
│       └── projects/                  # Modul contoh CRUD tenant-owned (referensi pembuatan modul baru)
│           ├── controllers/
│           ├── dto/
│           ├── services/
│           └── projects.module.ts
├── test/
│   └── app.e2e-spec.ts                # Pengujian E2E, keamanan negatif (BE-SEC-*), isolasi tenant (TEN-*) & logging
├── Dockerfile                         # Multi-stage build produksi (non-root)
└── package.json
```

---

## 6. Daftar Endpoint Bawaan

Seluruh endpoint API memakai prefix `/api/v1` (kecuali `/health/*`):

| Method                  | Path                         | Akses                  | Permission / Catatan                                                               |
| ----------------------- | ---------------------------- | ---------------------- | ---------------------------------------------------------------------------------- |
| `GET`                   | `/health/live`               | `PUBLIC`               | Liveness probe ringan (tanpa query DB).                                            |
| `GET`                   | `/health/ready`              | `INTERNAL`             | Readiness probe (cek koneksi DB timeout 2 detik → `503 DB-001` bila gagal).        |
| `POST`                  | `/api/v1/auth/login`         | `INTERNAL` (`@Public`) | Login via Next.js BFF; mengembalikan access token + rotating refresh token.        |
| `POST`                  | `/api/v1/auth/refresh`       | `INTERNAL` (`@Public`) | Rotasi refresh token dengan deteksi reuse (`AUTH-003` membatalkan seluruh family). |
| `POST`                  | `/api/v1/auth/logout`        | `AUTHENTICATED`        | Mencabut refresh token family & mencatat `AUTH.SESSION.REVOKED`.                   |
| `GET`                   | `/api/v1/users/me`           | `AUTHENTICATED`        | Profil user login (skip tenant check, memakai response DTO allowlist).             |
| `GET`                   | `/api/v1/users`              | `AUTHENTICATED`        | Daftar user aktif pada tenant terverifikasi (`users.profile.read`).                |
| `PATCH`                 | `/api/v1/users/:id`          | `AUTHENTICATED`        | Ubah profil dalam batas tenant (`users.profile.update` + ownership policy).        |
| `GET`                   | `/api/v1/tenants/current`    | `AUTHENTICATED`        | Metadata tenant aktif hasil verifikasi server.                                     |
| `GET`                   | `/api/v1/memberships`        | `AUTHENTICATED`        | Daftar tenant aktif milik user login.                                              |
| `POST`                  | `/api/v1/memberships/switch` | `AUTHENTICATED`        | Verifikasi perpindahan tenant aktif & audit `TENANT.SWITCH.SUCCESS`.               |
| `GET`                   | `/api/v1/roles`              | `ADMIN`                | Daftar role dalam tenant aktif (`roles.read`).                                     |
| `POST`                  | `/api/v1/roles/assignments`  | `ADMIN`                | Penugasan role anggota tenant (`roles.assignment.manage` + audit).                 |
| `GET`                   | `/api/v1/permissions/me`     | `AUTHENTICATED`        | Permission efektif user pada tenant aktif.                                         |
| `GET`                   | `/api/v1/audit/events`       | `ADMIN`                | Daftar audit trail terpaginasi milik tenant aktif (`audit.events.read`).           |
| `GET/POST/PATCH/DELETE` | `/api/v1/projects` & `/:id`  | `AUTHENTICATED`        | Referensi CRUD tenant-owned (`projects.read/write/delete`, optimistic locking).    |

---

## 7. Kontrak Response & Error Standar

**Sukses (Single Object):**

```json
{
  "success": true,
  "data": { "id": "..." },
  "meta": {
    "correlation_id": "req_01JEXAMPLE0000000000000000",
    "request_id": "api_01JEXAMPLE0000000000000000"
  }
}
```

**Sukses (Paginated):**

```json
{
  "success": true,
  "data": [],
  "meta": {
    "page": 1,
    "pageSize": 20,
    "total": 125,
    "totalPages": 7,
    "correlation_id": "req_01JEXAMPLE0000000000000000",
    "request_id": "api_01JEXAMPLE0000000000000000"
  }
}
```

**Error (BE-L5):**

```json
{
  "success": false,
  "error": {
    "code": "TENANT-003",
    "message": "Data tidak ditemukan atau Anda tidak memiliki akses ke data ini.",
    "reference_id": "err_01JEXAMPLE0000000000000000"
  },
  "meta": {
    "correlation_id": "req_01JEXAMPLE0000000000000000",
    "request_id": "api_01JEXAMPLE0000000000000000"
  }
}
```

---

## 8. Daftar Perintah NPM

| Perintah                            | Fungsi                                                                                               |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `npm run start:dev`                 | Menjalankan server dalam mode watch development.                                                     |
| `npm run build`                     | Mengompilasi TypeScript ke `dist/main.js`.                                                           |
| `npm run start:prod`                | Menjalankan hasil build produksi (`node dist/main.js`).                                              |
| `npm run typecheck`                 | Menjalankan pengecekan tipe TypeScript ketat (`tsc --noEmit`).                                       |
| `npm run lint`                      | Menjalankan linter Oxlint type-aware pada `src/` dan `test/`.                                        |
| `npm run format`                    | Memformat seluruh kode (`src/`, `test/`, `scripts/`, `prisma/`) menggunakan Prettier.                |
| `npm run format:check`              | Mengecek kepatuhan format Prettier (otomatis dijalankan di CI & pre-commit via Husky + lint-staged). |
| `npm test`                          | Menjalankan seluruh unit test dengan Vitest.                                                         |
| `npm run test:e2e`                  | Menjalankan E2E, negative security (`BE-SEC-*`), isolasi tenant (`TEN-*`), dan logging tests.        |
| `npm run prisma:generate`           | Menghasilkan Prisma Client terbaru.                                                                  |
| `npm run prisma:migrate:dev`        | Membuat & menerapkan migrasi database di lingkungan lokal.                                           |
| `npm run prisma:migrate:deploy`     | Menerapkan migrasi aman di staging/production (jangan gunakan `migrate dev` di prod).                |
| `npm run prisma:seed`               | Mengisi data sintetis lokal (2 tenant, roles, permissions, akun dev untuk `http/api.http`).          |
| `npm run db:dev:up` / `db:dev:down` | Menyalakan / mematikan PostgreSQL 16 lokal via `compose.dev.yaml`.                                   |
| `npm run module:create -- <nama>`   | Membuat kerangka modul baru + unit test + `http/<nama>.http` secara otomatis.                        |
| `npm run openapi:generate`          | Membangun aplikasi dan mengekspor kontrak `docs/openapi.json` untuk Next.js BFF.                     |
| `npm run error-catalog:export`      | Mengekspor katalog 22 error code & 8 event code ke `docs/error-catalog.json` untuk frontend/CI.      |

---

## 9. Indeks Dokumentasi Lengkap

Seluruh dokumentasi proyek disusun dalam Bahasa Indonesia:

1. **[Panduan Membuat Modul Baru (dengan Contoh Lengkap)](./docs/panduan-membuat-modul-baru.md)** — **Mulai dari sini** jika Anda ingin menambahkan fitur/modul domain baru secara rapi dan aman.
2. **[Arsitektur Backend & ADR-BE-001](./docs/architecture.md)** — Prinsip modular monolith, urutan request lifecycle, trust boundary BFF ↔ NestJS, aturan dependency antar modul, dan keputusan database/ORM.
3. **[Katalog Error Code Resmi](./src/common/errors/error-catalog.md)** — Daftar 22 kode error stabil `PREFIX-NNN`, HTTP status, dan aturan penggunaannya.
4. **[Panduan Logging Terpusat & Error Handling](./docs/logging-dan-error-handling.md)** — Format log Pino JSON, alur Correlation ID / Request ID / Reference ID, aturan redaction, event code BE-L6, dan alur diagnosis bug.
5. **[Katalog Permission RBAC](./docs/permission-catalog.md)** — Daftar seluruh permission key, pemakaian `@RequirePermissions`, dan cara menambah permission baru.
6. **[Panduan Deployment & Production Readiness (V1.4)](./docs/deployment-dan-operasi.md)** — Topologi VPS + Docker Compose + Caddy + Managed PostgreSQL, pemisahan role DB, manajemen secret, migrasi aman, dan Go-Live checklist.
7. **[Runbook Operasional & Keamanan Minimum](./docs/runbooks.md)** — Prosedur penanganan insiden (API down, DB unavailable, kebocoran kredensial, dugaan cross-tenant exposure, backup/restore).

---

## 10. Troubleshooting Umum

- **Aplikasi gagal start dengan `[SYS-002]`**: Periksa pesan JSON di stderr — biasanya `DATABASE_URL` belum diisi, `JWT_ACCESS_SECRET` kurang dari 32 karakter, `CORS_ALLOWED_ORIGINS` mengandung `*`, atau `LOG_LEVEL=debug` dipakai saat `NODE_ENV=production`.
- **Error `AUTH-002` pada setiap request lokal**: Pastikan Anda mengirim header `Authorization: Bearer <token>`. Jika `REQUIRE_BFF_SERVICE_IDENTITY=true`, sertakan juga header `x-service-identity: <BFF_SERVICE_IDENTITY_SECRET>`.
- **Error `TENANT-001` atau `TENANT-002`**: Endpoint tenant-scoped memerlukan header `x-tenant-id: <uuid-tenant>` yang valid dan user harus berstatus `ACTIVE` di tabel `tenant_memberships` dengan tenant berstatus `ACTIVE`.
- **Error `Cannot find native binding` saat menjalankan `npm run lint` (Windows)**: Bug optional dependencies npm (`npm/cli#4828`). Solusi: hapus `node_modules` dan `package-lock.json`, lalu jalankan ulang `npm install`.
