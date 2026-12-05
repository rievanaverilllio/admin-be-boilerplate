# Panduan Membuat Modul Baru (Langkah demi Langkah + Contoh Lengkap)

Boilerplate ini menggunakan arsitektur **Modular Monolith**: setiap fitur/domain bisnis dipisahkan dalam foldernya sendiri di bawah `src/modules/<nama-modul>/` dengan struktur internal yang **seragam**. Tujuannya agar setiap modul mudah dibaca, mudah diuji, tidak saling mengotori, dan mudah dirawat oleh tim.

Panduan ini menjelaskan:

1. Cara tercepat membuat kerangka modul baru otomatis dengan `npm run module:create`.
2. Standar struktur folder untuk setiap modul dan kapan folder opsional (`policies/`, `repositories/`) perlu dibuat.
3. Cara memakai **`OutboundHttpClient`** jika modul baru perlu memanggil API eksternal secara aman.
4. Cara mengetes endpoint baru dengan **template REST Client (`http/*.http`)**.
5. **Contoh nyata lengkap** membuat modul baru **`invoices`** (modul tenant-owned) dari skema database hingga pengujian keamanan lintas tenant.
6. Checklist wajib sebelum membuka Pull Request.

---

## 0. Cara Cepat: Generator Modul Otomatis (`npm run module:create`)

Anda tidak perlu membuat folder dan boilerplate secara manual dari nol. Jalankan generator bawaan:

```bash
# Modul multi-tenant standar (membuat controllers/, dto/, services/, *.spec.ts, *.module.ts + http/invoices.http)
npm run module:create -- invoices

# Dengan opsi fleksibel sesuai kebutuhan modul:
npm run module:create -- billing-reports --with-repository --with-policy
npm run module:create -- payment-gateways --with-outbound
npm run module:create -- public-catalog --no-tenant

# Preview file yang akan dibuat tanpa menulis ke disk:
npm run module:create -- invoices --dry-run
```

| Opsi Flag           | Fungsi                                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _(default)_         | Membuat modul tenant-scoped lengkap (`@CurrentTenant()`, `TENANT-003`, optimistic locking, DTO whitelist/allowlist, unit test, dan `http/<nama>.http`). |
| `--no-tenant`       | Membuat modul non-tenant dengan `@SkipTenantCheck()` (untuk resource global/milik user sendiri).                                                        |
| `--with-repository` | Menambahkan folder `repositories/<nama>.repository.ts`.                                                                                                 |
| `--with-policy`     | Menambahkan folder `policies/<nama>.policy.ts` untuk aturan ownership/ABAC.                                                                             |
| `--with-outbound`   | Menyuntikkan `OutboundHttpClient` beserta contoh adapter integrasi API eksternal aman.                                                                  |
| `--no-http`         | Tidak membuat file `http/<nama>.http`.                                                                                                                  |
| `--dry-run`         | Melihat daftar file yang akan dibuat tanpa menulis ke disk.                                                                                             |
| `--force`           | Menimpa folder modul jika sudah ada.                                                                                                                    |

### Cara Hit API Eksternal dari Modul Baru (`OutboundHttpClient`)

Jika modul baru Anda perlu memanggil API pihak ketiga (payment gateway, email/WA, webhook, ERP), gunakan **`OutboundHttpClient`** yang sudah terdaftar global via `OutboundHttpModule` ([`src/common/http/outbound-http.client.ts`](../src/common/http/outbound-http.client.ts)):

- Otomatis memvalidasi SSRF via `assertSafeOutboundUrl` + `OUTBOUND_HOST_ALLOWLIST`.
- Timeout otomatis → `API-003` (`504`), gangguan upstream → `API-004` (`503`).
- Otomatis membuang header internal (`Cookie`, `X-Service-Identity`) agar tidak bocor ke pihak ketiga.
- Retry exponential backoff hanya diizinkan pada operasi idempotent.

```ts
import { Injectable } from '@nestjs/common';
import { OutboundHttpClient } from '../../../common/http/outbound-http.client.js';

@Injectable()
export class PaymentAdapterService {
  private readonly partnerClient;

  constructor(outboundHttp: OutboundHttpClient) {
    this.partnerClient = outboundHttp.createScopedClient({
      baseUrl: 'https://api.partner.example.com/v1',
      allowedHosts: ['api.partner.example.com'],
      timeoutMs: 5000,
      retries: 2, // Hanya berlaku untuk GET/HEAD/PUT/DELETE atau saat idempotent: true
      module: 'integrations.partner',
    });
  }

  async checkStatus(externalId: string, correlationId: string) {
    const res = await this.partnerClient.get<{ status: string }>(`/charges/${externalId}`, {
      correlationId,
    });
    return res.data;
  }
}
```

### Helper Tambahan untuk Webhook & Operasi Kritis

- **Verifikasi Webhook Eksternal (`BE-SEC-11`)**: Gunakan `verifyWebhookHmacSignature(...)` dari [`src/common/security/webhook-signature.ts`](../src/common/security/webhook-signature.ts) untuk mengecek signature HMAC-SHA256 secara _constant-time_ sekaligus mencegah replay attack (batas default ±5 menit).
- **Idempotency-Key**: Gunakan decorator `@IdempotencyKey({ required: true })` dari [`src/common/decorators/idempotency-key.decorator.ts`](../src/common/decorators/idempotency-key.decorator.ts) pada endpoint create/pembayaran/job agar format header `Idempotency-Key` otomatis tervalidasi (`API-001` bila tidak valid).

### Cara Menguji Endpoint Modul Baru (`http/*.http`)

1. Buka file `http/<nama-modul>.http` yang dibuat otomatis (atau salin dari [`http/_template-modul.http`](../http/_template-modul.http)).
2. Login sekali melalui [`http/api.http`](../http/api.http) atau tempel JWT ke `@accessToken`.
3. Klik **Send Request** di VS Code (ekstensi REST Client) atau JetBrains untuk menguji CRUD dan skenario keamanan negatif (`401`, `422`, `404`).

---

## 1. Standar Struktur Folder Modul

Setiap modul di dalam `src/modules/<nama-modul>/` **wajib** mengikuti tata letak folder berikut (mengikuti modul referensi [`src/modules/projects/`](../src/modules/projects/)):

```text
src/modules/<nama-modul>/
├── controllers/
│   └── <nama-modul>.controller.ts      # Transport HTTP saja (routing, DTO, Swagger, decorator auth/permission)
├── dto/
│   └── <nama-modul>.dto.ts             # DTO input (validasi + anti-mass-assignment) & DTO output (allowlist)
├── services/
│   ├── <nama-modul>.service.ts         # Business logic, transaksi, tenant scoping, audit, error handling
│   └── <nama-modul>.service.spec.ts    # Unit test service & domain rules (sejajar dengan service)
├── policies/                           # [OPSIONAL] Hanya jika aturan ownership/ABAC/field-level sudah kompleks
│   └── <nama-modul>.policy.ts
├── repositories/                       # [OPSIONAL] Hanya jika query kompleks & perlu dipisah untuk testing
│   └── <nama-modul>.repository.ts
└── <nama-modul>.module.ts              # Definisi NestJS Module (imports, controllers, providers, exports)
```

### Penjelasan Tanggung Jawab Tiap Folder

| Folder / File                | Tanggung Jawab                                                                                                                      | Yang Dilarang                                                                                                            |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `controllers/`               | Menerima request HTTP, memvalidasi parameter/DTO, membaca `@CurrentUser()` / `@CurrentTenant()`, dan memanggil service.             | Menulis query Prisma langsung, menaruh logika bisnis, atau mengecek tenant secara manual tanpa guard.                    |
| `dto/`                       | Mendefinisikan kontrak input (`class-validator` + `@ApiProperty`) dan kontrak output allowlist (`*ResponseDto`).                    | Menerima `tenantId`, `ownerId`, `role`, atau field internal lain dari body request; mengembalikan entity Prisma mentah.  |
| `services/`                  | Menjalankan use case, aturan bisnis, scoping `tenantId`, optimistic locking, transaksi Prisma, dan pemanggilan `AuditService`.      | Bergantung pada objek `Request`/`Response` Express secara langsung (gunakan `RequestContext` bila butuh correlation ID). |
| `policies/` _(opsional)_     | Aturan otorisasi berbasis resource (ownership, status record, field-level access) bila terlalu panjang untuk ditaruh di service.    | Membuat file kosong jika belum ada aturan resource policy khusus.                                                        |
| `repositories/` _(opsional)_ | Abstraksi query database kompleks/berulang untuk satu domain.                                                                       | Membuat _generic base repository_ yang menyembunyikan filter `tenantId` (dilarang oleh prinsip anti-overengineering).    |
| `<nama-modul>.module.ts`     | Mendaftarkan controller, service, mengimpor modul lain yang dibutuhkan (mis. `AuditModule`), dan mengekspor service kontrak publik. | Mengekspor internal repository atau membentuk _circular dependency_ antar modul.                                         |

> **Catatan ESM Penting**: Proyek ini menggunakan ESM (`"type": "module"`, `"module": "nodenext"`). **Semua import relatif wajib diakhiri ekstensi `.js`**, meskipun file sumbernya berekstensi `.ts` (contoh: `import { InvoicesService } from '../services/invoices.service.js';`).

---

## 2. Contoh Lengkap: Membuat Modul Baru `invoices`

Misalkan kita ingin menambahkan modul **`invoices`** untuk mengelola tagihan milik masing-masing tenant. Ikuti 7 langkah berikut secara berurutan.

---

### Langkah 1 — Tambahkan Model Prisma (Multi-Tenant Safe)

Buka [`prisma/schema.prisma`](../prisma/schema.prisma) dan tambahkan model `Invoice` dengan aturan isolasi tenant (SaaS-BE2):

- Wajib memiliki `tenantId String @map("tenant_id")` (`NOT NULL`).
- Unique constraint menyertakan `tenantId` (`@@unique([tenantId, invoiceNumber])`) agar nomor invoice tenant A tidak bentrok dengan tenant B.
- Index diawali `tenantId` sesuai pola query dominan.
- Sertakan `version Int @default(1)` untuk _optimistic concurrency control_.

```prisma
enum InvoiceStatus {
  DRAFT
  ISSUED
  PAID
  VOID
}

model Invoice {
  id            String        @id @default(uuid())
  tenantId      String        @map("tenant_id")
  invoiceNumber String        @map("invoice_number")
  customerName  String        @map("customer_name")
  amountCents   Int           @map("amount_cents")
  status        InvoiceStatus @default(DRAFT)
  createdById   String        @map("created_by_id")
  version       Int           @default(1)
  createdAt     DateTime      @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt     DateTime      @updatedAt @map("updated_at") @db.Timestamptz(6)

  tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)

  @@unique([tenantId, invoiceNumber])
  @@index([tenantId, status])
  @@map("invoices")
}
```

Jangan lupa tambahkan relasi `invoices Invoice[]` pada model `Tenant`, lalu jalankan:

```bash
npm run prisma:generate
npm run prisma:migrate:dev -- --name add_invoices_table
```

---

### Langkah 2 — Daftarkan Permission Key di Katalog RBAC

Buka [`src/common/constants/permissions.constants.ts`](../src/common/constants/permissions.constants.ts) dan tambahkan permission mengikuti pola `<domain>.<resource>.<action>`:

```ts
export const Permission = {
  // ... permission yang sudah ada ...
  INVOICES_READ: 'invoices.read',
  INVOICES_WRITE: 'invoices.write',
  INVOICES_VOID: 'invoices.void',
} as const;
```

Perbarui juga dokumentasi di [`docs/permission-catalog.md`](./permission-catalog.md) agar katalog tetap sinkron.

---

### Langkah 3 — Periksa Error Code & Event Code yang Dibutuhkan

Sebelum membuat error code baru, periksa dulu [`src/common/errors/error-catalog.md`](../src/common/errors/error-catalog.md). Untuk sebagian besar kasus bisnis, kode yang sudah tersedia sudah mencukupi:

- Data tidak ditemukan / lintas tenant → `ErrorCode.TENANT_RESOURCE_DENIED` (`TENANT-003`, HTTP `404`).
- Validasi input → otomatis ditangani `ValidationPipe` menjadi `ErrorCode.API_VALIDATION_FAILED` (`API-001`, HTTP `422`).
- Konflik bisnis / versi optimistic lock → `ErrorCode.BIZ_RULE_VIOLATION` (`BIZ-001`, HTTP `409`).
- Duplikasi unique key di DB → otomatis ditangani `GlobalExceptionFilter` menjadi `ErrorCode.DB_CONFLICT` (`DB-003`, HTTP `409`).

Jika Anda perlu menambah error code baru yang spesifik, ikuti prosedur di bagian bawah [`src/common/errors/error-catalog.md`](../src/common/errors/error-catalog.md).

---

### Langkah 4 — Buat Struktur Folder & File Modul `src/modules/invoices/`

Buat direktori modul sesuai standar:

```text
src/modules/invoices/
├── controllers/
│   └── invoices.controller.ts
├── dto/
│   └── invoice.dto.ts
├── services/
│   ├── invoices.service.ts
│   └── invoices.service.spec.ts
└── invoices.module.ts
```

#### 4.1 Buat DTO (`src/modules/invoices/dto/invoice.dto.ts`)

Perhatikan:

- **DTO Input** hanya menerima field yang boleh diubah user (tanpa `tenantId`, `createdById`, atau `status` internal).
- **DTO Output** menggunakan allowlist eksplisit agar kolom internal tidak pernah bocor.

```ts
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class CreateInvoiceDto {
  @ApiProperty({ example: 'INV-2026-0001' })
  @IsString()
  @MinLength(3)
  @MaxLength(64)
  invoiceNumber: string;

  @ApiProperty({ example: 'PT Contoh Nusantara' })
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  customerName: string;

  @ApiProperty({ example: 1500000, minimum: 0, description: 'Nominal dalam satuan terkecil' })
  @IsInt()
  @Min(0)
  amountCents: number;
}

export class UpdateInvoiceDto {
  @ApiPropertyOptional({ example: 'PT Contoh Nusantara Tbk' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  customerName?: string;

  @ApiPropertyOptional({ example: 2000000, minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  amountCents?: number;

  @ApiProperty({ minimum: 1, example: 1, description: 'Versi record untuk optimistic locking' })
  @IsInt()
  @Min(1)
  version: number;
}

export class InvoiceResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid' })
  tenantId: string;

  @ApiProperty({ example: 'INV-2026-0001' })
  invoiceNumber: string;

  @ApiProperty({ example: 'PT Contoh Nusantara' })
  customerName: string;

  @ApiProperty({ example: 1500000 })
  amountCents: number;

  @ApiProperty({ enum: ['DRAFT', 'ISSUED', 'PAID', 'VOID'] })
  status: string;

  @ApiProperty({ example: 1 })
  version: number;

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  updatedAt: string;
}
```

#### 4.2 Buat Service (`src/modules/invoices/services/invoices.service.ts`)

Perhatikan:

- **Setiap query Prisma wajib memfilter `tenantId`** dari parameter hasil verifikasi server.
- Jika record tidak ditemukan di tenant pemanggil, lempar `AppException` dengan `ErrorCode.TENANT_RESOURCE_DENIED` (`404`) agar ID milik tenant lain tidak dapat dienumerasi.
- Gunakan `this.prisma.runInTransaction(...)` bila ada operasi multi-record yang harus atomik.
- Catat audit event via `AuditService` untuk operasi sensitif (misalnya membatalkan/void invoice).

```ts
import { HttpStatus, Injectable } from '@nestjs/common';
import { PaginatedResult, type PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { AppException } from '../../../common/errors/app-exception.js';
import { ErrorCode } from '../../../common/errors/error-codes.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import type { CreateInvoiceDto, InvoiceResponseDto, UpdateInvoiceDto } from '../dto/invoice.dto.js';

@Injectable()
export class InvoicesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    tenantId: string,
    query: PaginationQueryDto,
  ): Promise<PaginatedResult<InvoiceResponseDto>> {
    const skip = (query.page - 1) * query.pageSize;

    const [items, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.pageSize,
      }),
      this.prisma.invoice.count({ where: { tenantId } }),
    ]);

    return new PaginatedResult(
      items.map((item) => this.toResponse(item)),
      total,
      query.page,
      query.pageSize,
    );
  }

  async findById(tenantId: string, invoiceId: string): Promise<InvoiceResponseDto> {
    const invoice = await this.prisma.invoice.findFirst({
      where: {
        id: invoiceId,
        tenantId, // Wajib: isolasi batas tenant (TEN-01)
      },
    });

    if (!invoice) {
      throw new AppException({
        code: ErrorCode.TENANT_RESOURCE_DENIED,
        httpStatus: HttpStatus.NOT_FOUND,
        module: 'invoices',
      });
    }

    return this.toResponse(invoice);
  }

  async create(
    tenantId: string,
    actorId: string,
    dto: CreateInvoiceDto,
  ): Promise<InvoiceResponseDto> {
    const created = await this.prisma.invoice.create({
      data: {
        tenantId, // Selalu dari verified context server, bukan DTO (TEN-02)
        createdById: actorId,
        invoiceNumber: dto.invoiceNumber.trim(),
        customerName: dto.customerName.trim(),
        amountCents: dto.amountCents,
      },
    });

    return this.toResponse(created);
  }

  async update(
    tenantId: string,
    invoiceId: string,
    dto: UpdateInvoiceDto,
  ): Promise<InvoiceResponseDto> {
    const existing = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, tenantId },
    });

    if (!existing) {
      throw new AppException({
        code: ErrorCode.TENANT_RESOURCE_DENIED,
        httpStatus: HttpStatus.NOT_FOUND,
        module: 'invoices',
      });
    }

    if (existing.status !== 'DRAFT') {
      throw new AppException({
        code: ErrorCode.BIZ_RULE_VIOLATION,
        httpStatus: HttpStatus.CONFLICT,
        message: 'Hanya invoice berstatus DRAFT yang dapat diubah.',
        module: 'invoices',
      });
    }

    const updated = await this.prisma.invoice.updateMany({
      where: {
        id: invoiceId,
        tenantId,
        version: dto.version, // Optimistic locking
      },
      data: {
        ...(dto.customerName !== undefined ? { customerName: dto.customerName.trim() } : {}),
        ...(dto.amountCents !== undefined ? { amountCents: dto.amountCents } : {}),
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      throw new AppException({
        code: ErrorCode.BIZ_RULE_VIOLATION,
        httpStatus: HttpStatus.CONFLICT,
        message: 'Invoice telah diperbarui proses lain. Muat ulang lalu coba lagi.',
        module: 'invoices.concurrency',
      });
    }

    return this.findById(tenantId, invoiceId);
  }

  private toResponse(record: {
    id: string;
    tenantId: string;
    invoiceNumber: string;
    customerName: string;
    amountCents: number;
    status: string;
    version: number;
    createdAt: Date;
    updatedAt: Date;
  }): InvoiceResponseDto {
    return {
      id: record.id,
      tenantId: record.tenantId,
      invoiceNumber: record.invoiceNumber,
      customerName: record.customerName,
      amountCents: record.amountCents,
      status: record.status,
      version: record.version,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }
}
```

#### 4.3 Buat Controller (`src/modules/invoices/controllers/invoices.controller.ts`)

Controller tetap **tipis**: hanya routing, validasi parameter (`ParseUUIDPipe`), dekorator keamanan (`@RequirePermissions`, `@EndpointClass`), dan pendelegasian ke `InvoicesService`.

```ts
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { HEADERS } from '../../../common/constants/headers.constants.js';
import { Permission } from '../../../common/constants/permissions.constants.js';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { EndpointClass } from '../../../common/decorators/endpoint-class.decorator.js';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator.js';
import { CurrentTenant } from '../../../common/decorators/tenant.decorator.js';
import { PaginatedResult, PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import type {
  AuthenticatedUser,
  VerifiedTenantContext,
} from '../../../common/logging/request-context.js';
import { CreateInvoiceDto, InvoiceResponseDto, UpdateInvoiceDto } from '../dto/invoice.dto.js';
import { InvoicesService } from '../services/invoices.service.js';

@ApiTags('Invoices')
@ApiBearerAuth('bearer')
@ApiHeader({ name: HEADERS.TENANT_ID, required: true, description: 'Hint ID tenant aktif' })
@EndpointClass('AUTHENTICATED')
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoicesService: InvoicesService) {}

  @Get()
  @RequirePermissions(Permission.INVOICES_READ)
  @ApiOperation({ summary: 'Daftar invoice pada tenant aktif (paginasi)' })
  @ApiOkResponse({ type: InvoiceResponseDto, isArray: true })
  list(
    @CurrentTenant() tenant: VerifiedTenantContext,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResult<InvoiceResponseDto>> {
    return this.invoicesService.list(tenant.id, query);
  }

  @Get(':id')
  @RequirePermissions(Permission.INVOICES_READ)
  @ApiOperation({ summary: 'Detail satu invoice dalam ruang lingkup tenant aktif' })
  @ApiOkResponse({ type: InvoiceResponseDto })
  findOne(
    @CurrentTenant() tenant: VerifiedTenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<InvoiceResponseDto> {
    return this.invoicesService.findById(tenant.id, id);
  }

  @Post()
  @RequirePermissions(Permission.INVOICES_WRITE)
  @ApiOperation({ summary: 'Buat invoice baru pada tenant aktif' })
  @ApiCreatedResponse({ type: InvoiceResponseDto })
  create(
    @CurrentTenant() tenant: VerifiedTenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateInvoiceDto,
  ): Promise<InvoiceResponseDto> {
    return this.invoicesService.create(tenant.id, user.id, dto);
  }

  @Patch(':id')
  @RequirePermissions(Permission.INVOICES_WRITE)
  @ApiOperation({ summary: 'Ubah invoice DRAFT dengan optimistic locking' })
  @ApiOkResponse({ type: InvoiceResponseDto })
  update(
    @CurrentTenant() tenant: VerifiedTenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateInvoiceDto,
  ): Promise<InvoiceResponseDto> {
    return this.invoicesService.update(tenant.id, id, dto);
  }
}
```

#### 4.4 Buat File Module (`src/modules/invoices/invoices.module.ts`)

```ts
import { Module } from '@nestjs/common';
import { InvoicesController } from './controllers/invoices.controller.js';
import { InvoicesService } from './services/invoices.service.js';

@Module({
  // Tambahkan AuditModule di imports jika modul ini mencatat audit event
  imports: [],
  controllers: [InvoicesController],
  providers: [InvoicesService],
  exports: [InvoicesService],
})
export class InvoicesModule {}
```

---

### Langkah 5 — Daftarkan Modul di `src/app.module.ts`

Buka [`src/app.module.ts`](../src/app.module.ts) dan impor `InvoicesModule` di array `imports`:

```ts
import { InvoicesModule } from './modules/invoices/invoices.module.js';

@Module({
  imports: [
    // ... modul lain ...
    ProjectsModule,
    InvoicesModule,
  ],
  // ...
})
export class AppModule {}
```

Otomatis seluruh endpoint `/api/v1/invoices/*` langsung mewarisi:

- Correlation ID & Request ID (`req_...`, `api_...`)
- Structured access logging & redaction
- Rate limiting (`API-002`)
- Service identity BFF check
- JWT authentication (`AUTH-002`)
- Verifikasi tenant membership & status tenant (`TENANT-001/002/004`)
- RBAC permission check (`AUTH-004`)
- DTO ValidationPipe (`API-001`)
- Response envelope & global exception filter (`TENANT-003`, `DB-003`, `SYS-001`)

---

### Langkah 6 — Tulis Unit Test & Security Negative Test

Buat `src/modules/invoices/services/invoices.service.spec.ts` menggunakan **Vitest** (`vi.fn()`, bukan `jest.fn()`):

```ts
import { describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '../../../common/errors/error-codes.js';
import type { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import { InvoicesService } from './invoices.service.js';

describe('InvoicesService', () => {
  it('menolak akses lintas tenant dengan TENANT-003 (404)', async () => {
    const prisma = {
      invoice: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;

    const service = new InvoicesService(prisma);

    await expect(service.findById('tenant-a', 'invoice-milik-tenant-b')).rejects.toMatchObject({
      code: ErrorCode.TENANT_RESOURCE_DENIED,
    });

    expect(prisma.invoice.findFirst).toHaveBeenCalledWith({
      where: { id: 'invoice-milik-tenant-b', tenantId: 'tenant-a' },
    });
  });
});
```

Tambahkan juga skenario E2E di [`test/app.e2e-spec.ts`](../test/app.e2e-spec.ts) minimal untuk:

- User tanpa permission `invoices.write` ditolak `403 AUTH-004` (`BE-SEC-03`).
- Payload mengandung field ilegal `tenantId` ditolak `422 API-001` (`TEN-02` / `BE-SEC-06`).
- Tenant A mencoba baca/ubah invoice Tenant B ditolak `404 TENANT-003` (`TEN-01`, `TEN-04`).

---

### Langkah 7 — Generate OpenAPI & Jalankan Quality Gate

```bash
npm run typecheck
npm run build
npm test
npm run test:e2e
npm run openapi:generate
```

---

## 3. Aturan Boleh & Dilarang (Do's & Don'ts)

| Boleh (Do)                                                                                      | Dilarang (Don't)                                                                                                                         |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Selalu gunakan `tenant.id` dari `@CurrentTenant()` pada seluruh query Prisma.                   | Membaca `tenantId` dari `req.body` atau query berdasarkan `id` saja tanpa `tenantId`.                                                    |
| Lempar `AppException` dengan `ErrorCode` resmi dari `error-codes.ts`.                           | Melempar `new Error(...)` mentah untuk kondisi bisnis yang seharusnya bisa diprediksi, atau logging exception yang sama di setiap layer. |
| Gunakan `*ResponseDto` allowlist di controller/service.                                         | Mengembalikan objek hasil Prisma mentah ke response API.                                                                                 |
| Import antar modul hanya melalui service yang di-`export` oleh modul lain.                      | Mengimpor file internal modul lain secara langsung atau membuat _circular dependency_.                                                   |
| Gunakan `@SkipTenantCheck()` hanya untuk endpoint global milik user sendiri (mis. `/users/me`). | Menambahkan `@Public()` tanpa review keamanan yang jelas.                                                                                |

---

## 4. Checklist Sebelum Merge Pull Request Modul Baru

- [ ] Struktur folder mengikuti pola standar (`controllers/`, `dto/`, `services/`, `<modul>.module.ts`).
- [ ] Seluruh tabel tenant-owned memiliki `tenant_id NOT NULL`, index berawalan `tenant_id`, dan unique constraint mencakup `tenant_id`.
- [ ] Seluruh endpoint memiliki `@EndpointClass(...)` dan `@RequirePermissions(...)` yang sesuai.
- [ ] DTO input tidak menerima field sensitif (`tenantId`, `role`, `ownerId`, `status` internal) dan DTO output menggunakan allowlist.
- [ ] Seluruh query `read/create/update/delete` menyertakan `tenantId` dari `@CurrentTenant()`.
- [ ] Aksi sensitif mencatat audit event melalui `AuditService`.
- [ ] Unit test & negative cross-tenant test lulus (`npm test` & `npm run test:e2e`).
- [ ] `npm run typecheck`, `npm run build`, dan `npm run openapi:generate` lulus tanpa error.
