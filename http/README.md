# Koleksi Request HTTP (Template Hit API)

Folder ini berisi file `.http` siap klik untuk menguji endpoint backend secara cepat selama pengembangan maupun saat membuat modul baru.

## File yang Tersedia

- [`api.http`](./api.http) — Seluruh endpoint bawaan boilerplate (Health, Auth dengan auto-capture token, Users, Tenants, Memberships, Permissions, Roles, Audit, Projects, dan contoh negative security test).
- [`_template-modul.http`](./_template-modul.http) — Template bersih untuk disalin saat membuat modul baru. Saat Anda menjalankan `npm run module:create -- <nama-modul>`, file `http/<nama-modul>.http` dibuatkan otomatis.

## Cara Menggunakan

1. **VS Code / Antigravity / Cursor**: Instal ekstensi **REST Client** (`humao.rest-client`), buka `http/api.http`, lalu klik **Send Request** di atas setiap blok request.
2. **WebStorm / IntelliJ IDEA**: Didukung secara bawaan — buka file `.http` dan klik ikon Play hijau di samping request.
3. **Postman / Bruno / Insomnia**: Jalankan `npm run openapi:generate`, lalu import file [`docs/openapi.json`](../docs/openapi.json) agar seluruh endpoint beserta skema DTO langsung terisi otomatis.
4. **Swagger UI**: Saat `npm run start:dev` aktif, buka `http://localhost:3001/api/docs` di browser.

> **Keamanan**: Jangan pernah menuliskan password produksi, JWT produksi, atau secret nyata ke dalam file `.http` lalu meng-commit-nya ke Git.
