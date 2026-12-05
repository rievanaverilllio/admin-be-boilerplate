# Katalog Permission RBAC

> Sumber kode kanonik: [`src/common/constants/permissions.constants.ts`](../src/common/constants/permissions.constants.ts).
> Enforcement guard: [`src/common/guards/permissions.guard.ts`](../src/common/guards/permissions.guard.ts).

---

## 1. Konvensi Penamaan Permission

Gunakan format titik tiga bagian (atau dua bagian untuk resource tunggal) dengan huruf kecil:

```text
<domain>.<resource>.<aksi>
```

Contoh: `users.profile.read`, `roles.assignment.manage`, `projects.write`, `audit.events.read`.

---

## 2. Daftar Permission Bawaan

| Permission Key             | Modul    | Lingkup         | Deskripsi                                                                                |
| -------------------------- | -------- | --------------- | ---------------------------------------------------------------------------------------- |
| `users.profile.read`       | Users    | Tenant          | Melihat daftar dan profil pengguna aktif dalam tenant terverifikasi.                     |
| `users.profile.update`     | Users    | Tenant + Policy | Memperbarui profil pengguna dalam batas tenant terverifikasi.                            |
| `users.account.disable`    | Users    | Tenant Admin    | Menonaktifkan akun pengguna dalam tenant.                                                |
| `tenants.current.read`     | Tenants  | Tenant          | Membaca metadata dan konfigurasi tenant aktif.                                           |
| `roles.read`               | Roles    | Tenant Admin    | Melihat daftar role dan pemetaan permission di tenant aktif.                             |
| `roles.assignment.manage`  | Roles    | Tenant Admin    | Mengubah penugasan role anggota tenant (tercatat pada audit `ADMIN.PERMISSION.CHANGED`). |
| `reports.export`           | Reports  | Tenant          | Menjalankan atau mengunduh ekspor laporan tenant.                                        |
| `settings.branding.update` | Tenants  | Tenant Admin    | Memperbarui pengaturan/branding tenant.                                                  |
| `audit.events.read`        | Audit    | Tenant Admin    | Membaca catatan audit trail khusus tenant aktif.                                         |
| `projects.read`            | Projects | Tenant          | Melihat daftar dan detail project milik tenant aktif.                                    |
| `projects.write`           | Projects | Tenant          | Membuat dan memperbarui project milik tenant aktif.                                      |
| `projects.delete`          | Projects | Tenant          | Menghapus project milik tenant aktif.                                                    |
| `platform.tenants.manage`  | Platform | Platform Admin  | Operasi administrasi lintas tenant (khusus `isPlatformAdmin = true` dan wajib diaudit).  |

---

## 3. Cara Penggunaan di Controller & Service

### A. Guard RBAC Tingkat Endpoint (`@RequirePermissions`)

`PermissionsGuard` berjalan global secara **fail-closed**. Jika user tidak memiliki seluruh permission yang disyaratkan pada tenant aktifnya, request ditolak dengan `403 Forbidden` dan kode error `AUTH-004`.

```ts
@Get('events')
@RequirePermissions(Permission.AUDIT_EVENTS_READ)
listEvents(@CurrentTenant() tenant: VerifiedTenantContext) {
  return this.auditService.listByTenant(tenant.id, query);
}
```

### B. Resource / Ownership Policy di Service

RBAC di controller **tidak menggantikan** pemeriksaan kepemilikan atau batas tenant di service. Contoh pola pada [`UsersService.updateProfile`](../src/modules/users/services/users.service.ts):

1. Periksa apakah `actor.id === targetUserId` (mengubah diri sendiri) atau memiliki permission `users.profile.update`.
2. Pastikan target user benar-benar memiliki membership `ACTIVE` pada `tenant.id` pemanggil (jika tidak, tolak dengan `404 TENANT-003`).

---

## 4. Cara Menambahkan Permission Baru

1. Tambahkan key baru ke objek `Permission` pada [`src/common/constants/permissions.constants.ts`](../src/common/constants/permissions.constants.ts).
2. Dokumentasikan key baru tersebut pada tabel di file ini (`docs/permission-catalog.md`).
3. Terapkan `@RequirePermissions(Permission.NAMA_BARU)` pada handler controller terkait.
4. Tambahkan data seed/migrasi `role_permissions` untuk role tenant yang berhak menerimanya.
5. Tambahkan negative test (`BE-SEC-03`) untuk memastikan user tanpa permission tersebut menerima `403 AUTH-004`.
