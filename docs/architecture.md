# Arsitektur Backend & ADR (Architecture Decision Record)

> Acuan spesifikasi: **Backend Boilerplate NestJS V1.4.1 — Logging, Error Codes & Production Readiness**.

---

## 1. Gambaran Besar & Trust Boundary

NestJS adalah **otoritas final (source of truth)** untuk seluruh data bisnis, validasi identitas, otorisasi permission, isolasi tenant, transaksi database, audit trail, dan integrasi eksternal. Frontend Next.js bertindak sebagai **BFF (Backend-for-Frontend)** — NestJS **tidak pernah** mempercayai role, tenant ID, kepemilikan resource, atau field sensitif yang dikirim browser.

```text
Internet (Browser Pengguna — UNTRUSTED)
   │  HTTPS :443 (Cookie session opaque HttpOnly)
   ▼
Caddy Reverse Proxy (satu-satunya pintu publik :80/:443)
   │
   ▼
Next.js BFF (:3000 — server-side session store di DB app_sessions)
   │  Jaringan Privat / Loopback (http://127.0.0.1:3001)
   │  + Header X-Service-Identity + Bearer Access Token + X-Tenant-ID + X-Correlation-ID
   ▼
NestJS Modular Monolith API (:3001 — TANPA port publik)
   ├── CorrelationIdMiddleware (validasi/buat req_xxx & api_xxx)
   ├── Helmet & CORS ketat (nonaktif jika hanya BFF)
   ├── AppThrottlerGuard (rate limit -> 429 API-002)
   ├── ServiceIdentityGuard (verifikasi caller BFF)
   ├── JwtAuthGuard (default-deny; cek alg allowlist, iss, aud, exp, nbf, user ACTIVE)
   ├── TenantContextGuard (verifikasi TenantMembership & status Tenant ACTIVE di DB)
   ├── PermissionsGuard (fail-closed RBAC -> 403 AUTH-004)
   ├── Global ValidationPipe (whitelist + forbidNonWhitelisted -> 422 API-001)
   ├── Controllers -> Application Services -> Prisma (scoping tenantId) -> AuditService
   ├── HttpLoggingInterceptor (1 log summary per request, route template saja)
   ├── ResponseEnvelopeInterceptor ({ success: true, data, meta })
   └── GlobalExceptionFilter ({ success: false, error: { code, message, reference_id }, meta })
         │
         ▼
   Managed PostgreSQL (DB app_business, role app_runtime least-privilege)
```

---

## 2. Prinsip Modular Monolith & Batas Antar Modul

1. **Satu aplikasi & satu deployment backend** pada tahap awal; hindari microservices sebelum ada kebutuhan independensi deployment/scaling yang terbukti.
2. **Pemisahan modul per domain bisnis (`src/modules/*`)**:
   - `auth`: Autentikasi, hashing Argon2id, signing/verifikasi JWT, rotasi refresh token & deteksi reuse.
   - `users`: Profil akun pengguna dan daftar anggota dalam satu tenant.
   - `tenants`: Metadata tenant aktif dan penegakan lifecycle (`PENDING`, `ACTIVE`, `SUSPENDED`, `CLOSED`).
   - `memberships`: Otoritas relasi `user <-> tenant`, verifikasi membership, dan perpindahan tenant aktif.
   - `roles`: Manajemen role tenant dan penugasan role (wajib ter-audit).
   - `permissions`: Permission efektif user pada tenant aktif dan katalog permission.
   - `audit`: Pencatatan audit trail append-only dan query audit khusus admin tenant.
   - `projects`: Modul referensi CRUD tenant-owned (pola acuan untuk modul bisnis baru).
3. **Aturan Dependency Antar Modul**:
   - Modul hanya boleh berkomunikasi melalui **exported service** dari modul lain (contoh: `AuthModule` mengimpor `MembershipsModule` dan `AuditModule`).
   - **Dilarang** membuat _circular dependency_; jika dua modul membutuhkan logika bersama, ekstrak ke modul domain terpisah.
   - `src/common/` hanya untuk infrastruktur lintas-modul (_cross-cutting_ seperti logging, error, guard, decorator, pipe, SSRF guard) — **bukan** tempat menaruh logika bisnis.
4. **Hindari Abstraksi Kosong (Anti-Overengineering)**:
   - Jangan membuat interface + factory + generic repository hanya demi banyaknya folder.
   - Tambahkan `policies/` atau `repositories/` pada modul hanya jika kompleksitas domain membutuhkannya.

---

## 3. ADR-BE-001: Database, ORM, dan Model Isolasi Multi-Tenant

- **Konteks**: Sistem merupakan satu aplikasi SaaS yang melayani banyak tenant dengan kebutuhan isolasi data ketat, integritas relasional, migrasi terkontrol, dan efisiensi biaya operasional sejak tahap peluncuran.
- **Keputusan**:
  - Menggunakan **Managed PostgreSQL** + **Prisma ORM** + model **Shared Schema dengan kolom `tenant_id NOT NULL`** pada seluruh tabel tenant-owned.
  - Database bisnis (`app_business`, diakses oleh NestJS melalui role `app_runtime`) **dipisahkan** dari database session (`app_sessions`, diakses oleh Next.js BFF melalui role `session_runtime`).
  - Integritas lintas tenant ditegakkan di dua lapis:
    1. **Lapisan Aplikasi**: `TenantContextGuard` memverifikasi `TenantMembership` di DB; setiap query service wajib memfilter `tenantId` dari konteks terverifikasi; akses lintas tenant mengembalikan `404 TENANT-003`.
    2. **Lapisan Database**: `NOT NULL`, `UNIQUE(tenant_id, ...)`, index berawalan `tenant_id`, dan **composite foreign key** (`(role_id, tenant_id) -> tenant_roles(id, tenant_id)`).
- **Alternatif yang Dipertimbangkan**:
  - _Schema per tenant_: ditunda karena kompleksitas migrasi dan connection pooling lebih tinggi.
  - _Database per tenant_: dicadangkan hanya untuk kontrak enterprise dengan syarat isolasi khusus.
  - _TypeORM_: alternatif yang valid; Prisma dipilih sebagai satu-satunya ORM agar tidak mencampur dua ORM pada domain yang sama.
- **Dampak Keamanan & Defense-in-Depth**:
  - Pengujian otomatis lintas tenant (`TEN-01..TEN-10`) wajib lulus sebelum rilis.
  - PostgreSQL **Row-Level Security (RLS)** dengan `SET LOCAL` per transaksi dapat diaktifkan sebagai lapis pertahanan tambahan (_defense-in-depth_) setelah pola transaksi dan connection pooling tervalidasi.
- **Pemicu Evaluasi Ulang (Review Trigger)**: Kontrak enterprise yang mewajibkan database terdedikasi, bottleneck koneksi/CPU setelah optimasi query & index, atau kewajiban regulasi residensi data.

---

## 4. Kapan Menambahkan Infrastruktur Tambahan? (Anti-Overengineering)

Sesuai Part 3 (P6) & Part 4 (SaaS-BE12), jangan menambahkan teknologi berikut sebelum pemicu nyatanya terukur:

| Komponen                                 | Tambahkan Hanya Jika...                                                                                  | Belum Perlu Jika...                                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Redis**                                | Beban session/rate-limit/cache antar banyak replica membebani PostgreSQL atau ada kebutuhan queue Redis. | Satu instance VPS + PostgreSQL shared session store masih mencukupi.                                |
| **Queue / Worker (BullMQ)**              | Ada export laporan besar, batch processing, atau email/notifikasi panjang yang butuh retry & progress.   | Operasi selesai cepat dalam request HTTP normal.                                                    |
| **Read Replica PostgreSQL**              | Beban read membebani primary setelah optimasi query, index, dan pooling selesai dilakukan.               | Primary PostgreSQL masih jauh di bawah batas CPU/IOPS.                                              |
| **PostgreSQL RLS**                       | Dibutuhkan defense-in-depth tambahan dan transaksi + pooling sudah siap memakai `SET LOCAL`.             | Tahap awal yang belum menguji reset variabel koneksi pool.                                          |
| **ELK / Loki / OpenTelemetry Collector** | Pencarian log lintas banyak host/worker atau distributed tracing sudah menyulitkan debugging.            | Satu backend dengan Pino JSON stdout + rotasi log host (`journald`) + correlation ID sudah memadai. |
| **Microservices / Kubernetes**           | Tim, skala, atau siklus deploy antar domain benar-benar butuh dipisah independen.                        | Satu NestJS modular monolith di satu VPS masih mudah dikelola.                                      |
