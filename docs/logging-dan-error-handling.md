# Panduan Logging Terpusat & Error Handling (V1.4.1)

> Acuan spesifikasi: **Part 6 — Centralized Logging & Error Code Management (BE-L1 sampai BE-L12)**.

---

## 1. Standar Logger (Pino Structured JSON)

Seluruh modul backend **wajib** memakai satu logger terpusat yaitu [`AppLoggerService`](../src/common/logging/app-logger.service.ts) (di-export secara global oleh `LoggerModule`). Jangan membuat instance logger baru atau memakai `console.log` di modul bisnis.

- **Format Output**: Structured JSON ke `stdout`/`stderr` agar dikumpulkan oleh `systemd-journald` / host / cloud logging. Jangan menulis file log lokal sebagai satu-satunya penyimpanan.
- **Aturan Level Log**:
  - `debug`: Hanya untuk lokal/development (otomatis ditolak oleh validasi env jika diaktifkan di `production`).
  - `info`: Event operasional normal dan ringkasan HTTP request yang sukses.
  - `warn`: Penolakan yang diharapkan (kredensial salah, akses tenant ditolak, validasi gagal, rate limit).
  - `error`: Kegagalan internal/upstream/database yang membutuhkan perhatian operator.
  - `fatal`: Kegagalan konfigurasi/startup kritis (`SYS-002`).
- **Log Sekali di Boundary (dan Hemat CPU)**:
  - Request sukses dicatat **sekali** oleh [`HttpLoggingInterceptor`](../src/common/logging/http-logging.interceptor.ts) melalui jalur cepat `logger.logAccess(...)` (tanpa deep-clone/regex scan berulang karena seluruh field access log sudah allowlisted & ter-pseudonimkan).
  - Request gagal/exception dicatat **sekali** oleh [`GlobalExceptionFilter`](../src/common/errors/global-exception.filter.ts).
  - `AppLoggerService` melakukan short-circuit `isLevelEnabled(...)` sebelum menjalankan `redactLogData()` jika level log sedang nonaktif.
  - **Jangan** mencatat ulang exception yang sama di repository, service, controller, dan filter.

---

## 2. Alur Correlation ID, Request ID, dan Reference ID

Setiap alur request dari browser hingga backend saling terhubung melalui tiga identitas berbeda:

```text
Browser
  │
  ▼
Next.js BFF
  ├── Membuat correlation_id = req_01J...
  ├── Mencatat log service=web, request_id=web_01J..., correlation_id=req_01J...
  └── Mengirim header X-Correlation-ID: req_01J... ke NestJS API
        │
        ▼
NestJS API (CorrelationIdMiddleware)
  ├── Memvalidasi format X-Correlation-ID (/^[A-Za-z0-9_-]{8,128}$/)
  │     (Jika kosong/tidak valid, buat baru req_<ULID>)
  ├── Membuat request_id baru khusus hop ini: api_<ULID>
  ├── Jika terjadi error, GlobalExceptionFilter membuat reference_id: err_<ULID>
  └── Mengembalikan header X-Correlation-ID, X-Request-ID, serta body error.reference_id
```

| Identitas                            | Prefix | Fungsi                                                                                          |
| ------------------------------------ | ------ | ----------------------------------------------------------------------------------------------- |
| `correlation_id`                     | `req_` | Menghubungkan seluruh log lintas service (Next.js BFF → NestJS API) dalam satu alur user.       |
| `request_id`                         | `api_` | Mengisolasi satu hop eksekusi di dalam service NestJS.                                          |
| `reference_id` (`error_instance_id`) | `err_` | Menemukan tepat **satu kejadian error** di log server ketika pengguna melaporkannya ke support. |

---

## 3. Field Wajib pada Setiap Baris Log JSON

| Field                                                         | Kapan Muncul         | Keterangan                                                                              |
| ------------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------- |
| `timestamp`, `level`                                          | Selalu               | UTC ISO-8601 dan severity (`info`/`warn`/`error`/`fatal`).                              |
| `service`, `environment`, `release`                           | Selalu               | Identitas komponen, environment, dan versi rilis/commit SHA.                            |
| `correlation_id`, `request_id`                                | Setiap request HTTP  | Korelasi lintas service dan ID per hop.                                                 |
| `http_method`, `route_template`, `status_code`, `duration_ms` | Setiap request HTTP  | Menggunakan **route template** (`/api/v1/projects/:id`), bukan URL/query string mentah. |
| `module`, `event_code`                                        | Event terpilih       | Konteks modul dan kode event operasional BE-L6.                                         |
| `error_code`, `error_instance_id`                             | Saat error           | Kode stabil `PREFIX-NNN` dan `err_<ULID>`.                                              |
| `tenant_ref`, `actor_ref`                                     | Jika relevan         | Referensi pseudonim HMAC (`tnt_...`, `usr_...`) untuk melindungi PII.                   |
| `stack`, `exception_class`                                    | Error internal (5xx) | Hanya di log server dengan akses terbatas; **tidak pernah** dikirim ke klien.           |

---

## 4. Redaction & Privasi Log

[`log-redaction.ts`](../src/common/logging/log-redaction.ts) secara otomatis menyensor (`[REDACTED]`) baik melalui Pino redact paths maupun sanitasi rekursif:

- **Key sensitif**: `password`, `passwordHash`, `token`, `accessToken`, `refreshToken`, `authorization`, `cookie`, `set-cookie`, `otp`, `mfaCode`, `secret`, `apiKey`, `privateKey`, `databaseUrl`, `x-service-identity`, dll.
- **Pola string sensitif**: `Bearer ...`, `Basic ...`, JWT (`eyJ...`), dan URL koneksi `postgresql://...` / `redis://...`.
- **Pseudonimisasi**: Gunakan `logger.pseudonymize('tnt', tenantId)` atau `logger.pseudonymize('usr', userId)` agar log tetap bisa dikorelasikan tanpa menulis email/nama/ID mentah.

---

## 5. Cara Melempar Exception di Modul Fitur

Selalu gunakan [`AppException`](../src/common/errors/app-exception.ts) dengan kode dari [`ErrorCode`](../src/common/errors/error-codes.ts):

```ts
import { HttpStatus } from '@nestjs/common';
import { EventCode } from '../../../common/constants/event-codes.constants.js';
import { AppException } from '../../../common/errors/app-exception.js';
import { ErrorCode } from '../../../common/errors/error-codes.js';

throw new AppException({
  code: ErrorCode.TENANT_RESOURCE_DENIED, // TENANT-003
  httpStatus: HttpStatus.NOT_FOUND,
  module: 'projects',
  eventCode: EventCode.TENANT_ACCESS_DENIED,
  // internalDetails hanya dicatat di log server (ter-redact), TIDAK dikirim ke klien:
  internalDetails: { resourceType: 'project' },
});
```

Daftar lengkap 22 kode error dapat dilihat di [`src/common/errors/error-catalog.md`](../src/common/errors/error-catalog.md). Untuk sinkronisasi otomatis dengan frontend Next.js BFF di CI, jalankan `npm run error-catalog:export` yang menghasilkan [`docs/error-catalog.json`](./error-catalog.json).

### Mengapa Beberapa Kode Memiliki `httpStatus` yang Sama & Cara Membedakan `message`

- **`httpStatus`** (`401`, `403`, `409`, `503`) menjelaskan kategori protokol HTTP, sedangkan **`error.code`** (`AUTH-001` vs `AUTH-003`, `TENANT-002` vs `TENANT-004`) menentukan penyebab domain & tindakan spesifik di frontend.
- Setiap kode di `error-codes.ts` memiliki `defaultMessage` unik masing-masing. Untuk kode generik seperti `BIZ-001`, service dapat mengisi `message` khusus konteks yang tetap aman bagi pengguna.
- **Aturan untuk Frontend (Next.js)**: Selalu bedakan alur UI berdasarkan **`response.error.code`**, bukan berdasarkan `httpStatus` atau teks `message`. Tampilkan `error.message` (atau terjemahan UI berdasarkan `error.code`) beserta `error.reference_id` untuk kebutuhan tiket support.

---

## 6. Katalog Event Code Operasional & Audit (BE-L6)

Audit trail keamanan/bisnis dicatat melalui [`AuditService.record(...)`](../src/modules/audit/services/audit.service.ts) ke tabel `audit_events` (append-only) sekaligus dipancarkan sebagai structured event log:

| Event Code                 | Kapan Dicatat                                             | Data Minimum                                                   |
| -------------------------- | --------------------------------------------------------- | -------------------------------------------------------------- |
| `AUTH.LOGIN.SUCCESS`       | Login berhasil                                            | `actor_ref`, `correlation_id`, `authMethod`; tanpa credential. |
| `AUTH.LOGIN.FAILURE`       | Login gagal                                               | `actor_ref` pseudonim, `AUTH-001`, alasan generik.             |
| `AUTH.SESSION.REVOKED`     | Logout / reuse refresh token terdeteksi                   | `actor_ref`, `session_ref`, alasan pencabutan.                 |
| `TENANT.SWITCH.SUCCESS`    | User berpindah tenant aktif                               | `actor_ref`, `previousTenantId`, `targetTenantId`.             |
| `TENANT.ACCESS.DENIED`     | Membership tidak aktif / tenant suspended / lintas tenant | `actor_ref`, `tenant_ref`, `TENANT-xxx`.                       |
| `ADMIN.PERMISSION.CHANGED` | Role atau permission anggota diubah                       | `actor_ref`, target membership, perubahan role.                |
| `FILE.DOWNLOAD.DENIED`     | Unduhan file ditolak                                      | `actor_ref`, `tenant_ref`, `file_ref`, kode `FILE`/`TENANT`.   |
| `SYSTEM.RELEASE.DEPLOYED`  | Deployment rilis selesai                                  | `release` SHA, `environment`, timestamp.                       |

---

## 7. Alur Diagnosis Bug / Incident (BE-L10)

1. Minta pengguna/tim support memberikan **`error.code`** dan **`error.reference_id`** (`err_...`) — jangan meminta screenshot berisi data sensitif.
2. Cari `error_instance_id = <reference_id>` pada log NestJS untuk melihat detail exception dan stack trace server.
3. Ambil nilai `correlation_id` (`req_...`) dari baris log tersebut untuk menelusuri seluruh alur request dari Next.js BFF hingga NestJS.
4. Kelompokkan akar masalah berdasarkan prefix (`AUTH`, `TENANT`, `API`, `DB`, `FILE`, `BIZ`, `SYS`).
5. Setelah diperbaiki, tambahkan **regression test** agar masalah tidak terulang dan pastikan semantik error code yang sudah dipublikasikan tidak berubah.
