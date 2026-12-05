# Katalog Error Code Resmi Backend (Sumber Kebenaran Tunggal)

> Referensi spesifikasi: **Part 6 — Centralized Logging & Error Code Management (BE-L2, BE-L3, BE-L5, BE-L9)**.
> Sumber kode kanonik: [`src/common/errors/error-codes.ts`](./error-codes.ts).

---

## Aturan Baku Pengelolaan Error Code

1. **Format resmi**: `PREFIX-NNN` (huruf kapital domain + tepat 3 digit angka stabil).
2. **Satu kode = satu makna tetap**: Jangan mengubah arti kode yang sudah dipublikasikan atau memakai ulang nomor kode yang sudah dihentikan (_deprecated_).
3. **Tanpa data dinamis**: Kode error tidak boleh memuat tenant ID, user ID, record ID, atau tanggal.
4. **NestJS sebagai sumber kebenaran (_source of truth_)**: Frontend Next.js BFF mengonsumsi daftar kode ini melalui kontrak OpenAPI (`docs/openapi.json`) atau mirror yang diverifikasi di CI.
5. **Tidak ada kebocoran informasi internal**: Pesan error ke klien tidak pernah memuat stack trace, query SQL, nama tabel/kolom internal, path file, hostname internal, atau secret.

---

## Format Kontrak Error Response Standar

Seluruh exception yang ditangani oleh [`GlobalExceptionFilter`](./global-exception.filter.ts) dikembalikan dengan struktur berikut:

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

Khusus untuk error validasi input (`API-001`), objek `error.fields` ditambahkan berisi daftar pesan kesalahan per field tanpa menggemakan nilai input mentah yang sensitif:

```json
{
  "success": false,
  "error": {
    "code": "API-001",
    "message": "Periksa kembali data yang dikirim.",
    "reference_id": "err_01JEXAMPLE0000000000000000",
    "fields": {
      "email": ["email must be an email"]
    }
  },
  "meta": {
    "correlation_id": "req_01JEXAMPLE0000000000000000",
    "request_id": "api_01JEXAMPLE0000000000000000"
  }
}
```

---

## Daftar Prefix Domain

| Prefix   | Domain                                                            | Contoh                     |
| -------- | ----------------------------------------------------------------- | -------------------------- |
| `AUTH`   | Autentikasi, token, session, dan otorisasi                        | `AUTH-001`, `AUTH-004`     |
| `TENANT` | Konteks tenant, membership, status tenant, dan isolasi data       | `TENANT-001`, `TENANT-003` |
| `API`    | Validasi DTO, rate limit, dan upstream eksternal                  | `API-001`, `API-002`       |
| `DB`     | Koneksi database, query/transaksi, dan constraint conflict        | `DB-001`, `DB-003`         |
| `FILE`   | Upload, download, dan object storage                              | `FILE-001`, `FILE-002`     |
| `BIZ`    | Aturan bisnis dan konflik concurrency                             | `BIZ-001`                  |
| `WEB`    | Integrasi BFF/client (dicadangkan dalam katalog terpadu)          | `WEB-001`, `WEB-002`       |
| `SYS`    | Exception internal tidak tertangani dan error konfigurasi startup | `SYS-001`, `SYS-002`       |

---

## Tabel 22 Error Code Resmi (V1.4.1)

| Kode         | Domain | HTTP Default    | Level Log | Definisi                                        | Panduan Penanganan                                                          |
| ------------ | ------ | --------------- | --------- | ----------------------------------------------- | --------------------------------------------------------------------------- |
| `AUTH-001`   | AUTH   | `401`           | `WARN`    | Kredensial login tidak valid                    | Kembalikan pesan generik; jangan ungkap apakah email terdaftar.             |
| `AUTH-002`   | AUTH   | `401`           | `WARN`    | Session/token tidak valid atau kedaluwarsa      | Hapus session di BFF dan arahkan user login ulang.                          |
| `AUTH-003`   | AUTH   | `401`           | `INFO`    | Session dicabut (termasuk reuse refresh token)  | Tolak request, cabut token family, dan bersihkan cookie/session klien.      |
| `AUTH-004`   | AUTH   | `403`           | `WARN`    | Permission tidak mencukupi                      | Tolak akses tanpa membocorkan detail policy internal.                       |
| `TENANT-001` | TENANT | `400` / `403`   | `WARN`    | Konteks tenant hilang atau format tidak valid   | Jangan percaya tenant ID mentah dari browser.                               |
| `TENANT-002` | TENANT | `403`           | `WARN`    | Membership user tidak aktif / tidak ditemukan   | Verifikasi keanggotaan langsung terhadap database backend.                  |
| `TENANT-003` | TENANT | `404` / `403`   | `WARN`    | Akses lintas tenant ditolak                     | Default `404` agar keberadaan resource tenant lain tidak dapat dienumerasi. |
| `TENANT-004` | TENANT | `403` / `423`   | `WARN`    | Tenant sedang suspended / nonaktif              | Tolak akses tenant dan catat audit event `TENANT.ACCESS.DENIED`.            |
| `API-001`    | API    | `422` / `400`   | `WARN`    | Validasi input DTO/parameter gagal              | Kembalikan `fields` yang aman tanpa menyertakan nilai sensitif.             |
| `API-002`    | API    | `429`           | `WARN`    | Rate limit terlampaui                           | Sertakan header `Retry-After`; jangan catat credential pada log.            |
| `API-003`    | API    | `504`           | `ERROR`   | Upstream timeout                                | Retry hanya untuk operasi aman/idempotent.                                  |
| `API-004`    | API    | `503`           | `ERROR`   | Upstream service tidak tersedia                 | Simpan detail upstream hanya di log internal.                               |
| `DB-001`     | DB     | `503`           | `ERROR`   | Database tidak dapat dihubungi                  | Catat kelas error tanpa connection string.                                  |
| `DB-002`     | DB     | `500`           | `ERROR`   | Query atau transaksi gagal                      | Stack trace hanya dicatat di log server terbatas.                           |
| `DB-003`     | DB     | `409`           | `WARN`    | Conflict / pelanggaran constraint (mis. unique) | Petakan ke konflik bisnis aman; jangan bocorkan SQL atau nama kolom.        |
| `FILE-001`   | FILE   | `400` / `413`   | `WARN`    | File ditolak karena tipe atau ukuran            | Catat metadata aman, bukan isi berkas.                                      |
| `FILE-002`   | FILE   | `503`           | `ERROR`   | Object storage tidak tersedia                   | Catat operasi provider dan `reference_id`.                                  |
| `BIZ-001`    | BIZ    | `409` / `422`   | `WARN`    | Aturan bisnis / concurrency menolak operasi     | Berikan alasan bisnis yang aman dan jelas bagi pengguna.                    |
| `WEB-001`    | WEB    | `502` / `503`   | `ERROR`   | BFF gagal menghubungi backend                   | Tampilkan `reference_id`; detail jaringan hanya pada log BFF.               |
| `WEB-002`    | WEB    | `500`           | `ERROR`   | Client-side runtime/render error                | Kirim telemetry tersanitasi.                                                |
| `SYS-001`    | SYS    | `500`           | `ERROR`   | Unhandled internal exception                    | Kode fallback wajib; stack trace hanya server-side.                         |
| `SYS-002`    | SYS    | `500` / Startup | `FATAL`   | Konfigurasi wajib hilang atau tidak valid       | Hentikan startup secara aman saat bootstrap.                                |

---

## Cara Menambahkan Kode Error Baru

Jika fitur baru membutuhkan kode error spesifik:

1. Tambahkan konstanta baru pada objek `ErrorCode` dan metadata lengkapnya pada `ERROR_CATALOG` di [`src/common/errors/error-codes.ts`](./error-codes.ts) menggunakan nomor urut berikutnya pada prefix domain yang sesuai (misalnya `BIZ-002`).
2. Dokumentasikan kode baru tersebut pada tabel di file ini (`error-catalog.md`).
3. Perbarui unit test [`error-catalog.spec.ts`](./error-catalog.spec.ts) bila jumlah kode bertambah.
4. Generate ulang OpenAPI (`npm run openapi:generate`) agar frontend Next.js BFF menerima enum error terbaru.
