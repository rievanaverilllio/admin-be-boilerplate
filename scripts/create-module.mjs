import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

const ROOT_DIR = resolve(import.meta.dirname, '..');

function printHelp() {
  process.stdout.write(`
Generator Modul Baru — Admin Backend Boilerplate (NestJS V1.4.1)

Penggunaan:
  npm run module:create -- <nama-modul> [opsi]

Contoh:
  npm run module:create -- invoices
  npm run module:create -- billing-reports --with-repository --with-policy
  npm run module:create -- payment-gateways --with-outbound
  npm run module:create -- public-catalog --no-tenant
  npm run module:create -- invoices --dry-run

Opsi fleksibel:
  --no-tenant        Modul tanpa tenant context (memakai @SkipTenantCheck)
  --with-repository  Tambahkan folder repositories/<nama>.repository.ts
  --with-policy      Tambahkan folder policies/<nama>.policy.ts (ownership/ABAC)
  --with-outbound    Sertakan template OutboundHttpClient (hit API eksternal aman)
  --no-http          Jangan membuat file http/<nama>.http
  --dry-run          Tampilkan daftar file yang akan dibuat tanpa menulis file
  --force            Timpa file jika folder modul sudah ada
  -h, --help         Tampilkan bantuan ini
`);
}

function toPascalCase(kebab) {
  return kebab
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

function toCamelCase(kebab) {
  const pascal = toPascalCase(kebab);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

function toSingular(kebab) {
  if (kebab.endsWith('ies') && kebab.length > 3) {
    return `${kebab.slice(0, -3)}y`;
  }
  if (kebab.endsWith('s') && !kebab.endsWith('ss') && kebab.length > 2) {
    return kebab.slice(0, -1);
  }
  return kebab;
}

function buildDtoTemplate({ singularPascal, isTenantScoped }) {
  return `import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

/**
 * DTO Create — ${isTenantScoped ? 'tenantId dan ownerId TIDAK boleh diterima dari body request (TEN-02).' : 'whitelist ketat anti-mass-assignment (BE-SEC-06).'}
 */
export class Create${singularPascal}Dto {
  @ApiProperty({ minLength: 2, maxLength: 120, example: 'Contoh ${singularPascal}' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional({ maxLength: 500, example: 'Deskripsi singkat' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

/**
 * DTO Update dengan optimistic locking (Section 13).
 */
export class Update${singularPascal}Dto {
  @ApiPropertyOptional({ minLength: 2, maxLength: 120 })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({ minimum: 1, example: 1, description: 'Versi record saat ini untuk optimistic locking' })
  @IsInt()
  @Min(1)
  version: number;
}

/**
 * Response Allowlist DTO — hanya field yang diizinkan keluar ke klien (BE-SEC-12).
 */
export class ${singularPascal}ResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;
${isTenantScoped ? `\n  @ApiProperty({ format: 'uuid' })\n  tenantId: string;\n` : ''}
  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ nullable: true })
  description: string | null;

  @ApiProperty({ format: 'uuid' })
  ownerId: string;

  @ApiProperty({ example: 1 })
  version: number;

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  updatedAt: string;
}
`;
}

function buildPolicyTemplate({ singularPascal, isTenantScoped }) {
  return `import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../common/errors/app-exception.js';
import { ErrorCode } from '../../../common/errors/error-codes.js';
import type {
  AuthenticatedUser,${isTenantScoped ? '\n  VerifiedTenantContext,' : ''}
} from '../../../common/logging/request-context.js';

export interface ${singularPascal}PolicySubject {
  id: string;
  ownerId: string;${isTenantScoped ? '\n  tenantId: string;' : ''}
}

/**
 * Resource / Ownership Policy (Specification Section 7 & B7).
 * Gunakan untuk aturan otorisasi berbasis kepemilikan, status record, atau atribut domain.
 */
@Injectable()
export class ${singularPascal}Policy {
  assertCanModify(
    actor: AuthenticatedUser,
    ${isTenantScoped ? 'tenant: VerifiedTenantContext,\n    ' : ''}record: ${singularPascal}PolicySubject,
  ): void {${
    isTenantScoped
      ? `\n    if (record.tenantId !== tenant.id) {\n      throw new AppException({\n        code: ErrorCode.TENANT_RESOURCE_DENIED,\n        httpStatus: HttpStatus.NOT_FOUND,\n        module: '${singularPascal.toLowerCase()}.policy',\n      });\n    }\n`
      : ''
  }
    const isOwner = record.ownerId === actor.id;
    const isPrivileged = actor.isPlatformAdmin${isTenantScoped ? " || tenant.roleKey === 'tenant_admin'" : ''};

    if (!isOwner && !isPrivileged) {
      throw new AppException({
        code: ErrorCode.AUTH_PERMISSION_DENIED,
        httpStatus: HttpStatus.FORBIDDEN,
        module: '${singularPascal.toLowerCase()}.policy',
      });
    }
  }
}
`;
}

function buildRepositoryTemplate({ kebab, pascal, singularPascal, isTenantScoped }) {
  return `import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';

export interface ${singularPascal}Record {
  id: string;${isTenantScoped ? '\n  tenantId: string;' : ''}
  name: string;
  description: string | null;
  ownerId: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Repository ${pascal}.
 *
 * Starter menggunakan in-memory Map agar modul langsung bisa dikompilasi, dites, dan di-hit
 * lewat http/${kebab}.http. Ganti implementasi di bawah dengan PrismaService setelah
 * menambahkan model Prisma di prisma/schema.prisma.
 */
@Injectable()
export class ${pascal}Repository {
  private readonly store = new Map<string, ${singularPascal}Record>();

  async findMany(${isTenantScoped ? 'tenantId: string, ' : ''}skip: number, take: number): Promise<${singularPascal}Record[]> {
    const rows = Array.from(this.store.values())${isTenantScoped ? '.filter((r) => r.tenantId === tenantId)' : ''};
    return rows.slice(skip, skip + take);
  }

  async count(${isTenantScoped ? 'tenantId: string' : ''}): Promise<number> {
    return Array.from(this.store.values())${isTenantScoped ? '.filter((r) => r.tenantId === tenantId)' : ''}.length;
  }

  async findById(${isTenantScoped ? 'tenantId: string, ' : ''}id: string): Promise<${singularPascal}Record | null> {
    const record = this.store.get(id);
    if (!record${isTenantScoped ? ' || record.tenantId !== tenantId' : ''}) {
      return null;
    }
    return record;
  }

  async create(input: {
    ${isTenantScoped ? 'tenantId: string;\n    ' : ''}ownerId: string;
    name: string;
    description: string | null;
  }): Promise<${singularPascal}Record> {
    const now = new Date();
    const record: ${singularPascal}Record = {
      id: randomUUID(),${isTenantScoped ? '\n      tenantId: input.tenantId,' : ''}
      ownerId: input.ownerId,
      name: input.name,
      description: input.description,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.store.set(record.id, record);
    return record;
  }

  async updateWithVersion(input: {
    ${isTenantScoped ? 'tenantId: string;\n    ' : ''}id: string;
    expectedVersion: number;
    name?: string;
    description?: string;
  }): Promise<${singularPascal}Record | null> {
    const existing = await this.findById(${isTenantScoped ? 'input.tenantId, ' : ''}input.id);
    if (!existing || existing.version !== input.expectedVersion) {
      return null;
    }

    const updated: ${singularPascal}Record = {
      ...existing,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      version: existing.version + 1,
      updatedAt: new Date(),
    };
    this.store.set(updated.id, updated);
    return updated;
  }

  async delete(${isTenantScoped ? 'tenantId: string, ' : ''}id: string): Promise<boolean> {
    const existing = await this.findById(${isTenantScoped ? 'tenantId, ' : ''}id);
    if (!existing) {
      return false;
    }
    return this.store.delete(id);
  }
}
`;
}

function buildServiceTemplate({
  kebab,
  pascal,
  singularKebab,
  singularPascal,
  isTenantScoped,
  withRepository,
  withPolicy,
  withOutbound,
}) {
  const imports = [
    ...(withRepository ? [] : ["import { randomUUID } from 'node:crypto';"]),
    "import { HttpStatus, Injectable } from '@nestjs/common';",
    "import { PaginatedResult, type PaginationQueryDto } from '../../../common/dto/pagination.dto.js';",
    "import { AppException } from '../../../common/errors/app-exception.js';",
    "import { ErrorCode } from '../../../common/errors/error-codes.js';",
  ];

  if (withOutbound) {
    imports.push(
      "import { OutboundHttpClient } from '../../../common/http/outbound-http.client.js';",
    );
  }

  if (withPolicy) {
    imports.push(
      `import type { AuthenticatedUser${isTenantScoped ? ', VerifiedTenantContext' : ''} } from '../../../common/logging/request-context.js';`,
      `import { ${singularPascal}Policy } from '../policies/${singularKebab}.policy.js';`,
    );
  }

  imports.push(
    `import type {\n  Create${singularPascal}Dto,\n  ${singularPascal}ResponseDto,\n  Update${singularPascal}Dto,\n} from '../dto/${singularKebab}.dto.js';`,
  );

  if (withRepository) {
    imports.push(
      `import { ${pascal}Repository, type ${singularPascal}Record } from '../repositories/${kebab}.repository.js';`,
    );
  }

  const recordTypeBlock = withRepository
    ? ''
    : `\ninterface ${singularPascal}Record {\n  id: string;${isTenantScoped ? '\n  tenantId: string;' : ''}\n  name: string;\n  description: string | null;\n  ownerId: string;\n  version: number;\n  createdAt: Date;\n  updatedAt: Date;\n}\n`;

  const constructorParams = [];
  if (withRepository) {
    constructorParams.push(`private readonly repository: ${pascal}Repository`);
  }
  if (withPolicy) {
    constructorParams.push(`private readonly policy: ${singularPascal}Policy`);
  }
  if (withOutbound) {
    constructorParams.push('private readonly outboundHttp: OutboundHttpClient');
  }

  const constructorBlock =
    constructorParams.length > 0
      ? `  constructor(\n    ${constructorParams.join(',\n    ')},\n  ) {}\n`
      : '';

  const inMemoryField = withRepository
    ? ''
    : `  // TODO: Ganti in-memory Map ini dengan PrismaService setelah menambahkan model di prisma/schema.prisma\n  private readonly store = new Map<string, ${singularPascal}Record>();\n\n`;

  const notFoundCode = isTenantScoped
    ? 'ErrorCode.TENANT_RESOURCE_DENIED'
    : 'ErrorCode.BIZ_RULE_VIOLATION';

  const outboundMethod = withOutbound
    ? `
  /**
   * Contoh pemanggilan API eksternal aman menggunakan OutboundHttpClient
   * (otomatis SSRF guard, timeout API-003, upstream error API-004, dan propagasi correlation_id).
   */
  async syncWithExternalProvider(
    recordId: string,
    correlationId: string,
    providerBaseUrl = 'https://api.partner.example.com',
  ): Promise<unknown> {
    const client = this.outboundHttp.createScopedClient({
      baseUrl: providerBaseUrl,
      timeoutMs: 5000,
      retries: 2,
      module: '${kebab}.external_sync',
    });

    const response = await client.get(\`/v1/records/\${recordId}\`, {
      correlationId,
    });
    return response.data;
  }
`
    : '';

  const listBody = withRepository
    ? `    const [items, total] = await Promise.all([\n      this.repository.findMany(${isTenantScoped ? 'tenantId, ' : ''}skip, query.pageSize),\n      this.repository.count(${isTenantScoped ? 'tenantId' : ''}),\n    ]);`
    : `    const all = Array.from(this.store.values())${isTenantScoped ? '.filter((r) => r.tenantId === tenantId)' : ''};\n    const items = all.slice(skip, skip + query.pageSize);\n    const total = all.length;`;

  const findRecordExpr = withRepository
    ? `await this.repository.findById(${isTenantScoped ? 'tenantId, ' : ''}id)`
    : `(() => {\n      const r = this.store.get(id);\n      if (!r${isTenantScoped ? ' || r.tenantId !== tenantId' : ''}) return null;\n      return r;\n    })()`;

  const createBody = withRepository
    ? `    const created = await this.repository.create({\n      ${isTenantScoped ? 'tenantId,\n      ' : ''}ownerId,\n      name: dto.name.trim(),\n      description: dto.description?.trim() ?? null,\n    });`
    : `    const now = new Date();\n    const created: ${singularPascal}Record = {\n      id: randomUUID(),${isTenantScoped ? '\n      tenantId,' : ''}\n      ownerId,\n      name: dto.name.trim(),\n      description: dto.description?.trim() ?? null,\n      version: 1,\n      createdAt: now,\n      updatedAt: now,\n    };\n    this.store.set(created.id, created);`;

  const updatePolicyCheck = withPolicy
    ? `\n    this.policy.assertCanModify(actor, ${isTenantScoped ? 'tenant, ' : ''}existing);\n`
    : '';

  const updateBody = withRepository
    ? `    const updated = await this.repository.updateWithVersion({\n      ${isTenantScoped ? 'tenantId: ' + (withPolicy ? 'tenant.id' : 'tenantId') + ',\n      ' : ''}id,\n      expectedVersion: dto.version,\n      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),\n      ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),\n    });\n\n    if (!updated) {\n      throw new AppException({\n        code: ErrorCode.BIZ_RULE_VIOLATION,\n        httpStatus: HttpStatus.CONFLICT,\n        message: 'Data telah diperbarui oleh proses lain. Muat ulang lalu coba lagi.',\n        module: '${kebab}.concurrency',\n      });\n    }\n\n    return this.toResponse(updated);`
    : `    if (existing.version !== dto.version) {\n      throw new AppException({\n        code: ErrorCode.BIZ_RULE_VIOLATION,\n        httpStatus: HttpStatus.CONFLICT,\n        message: 'Data telah diperbarui oleh proses lain. Muat ulang lalu coba lagi.',\n        module: '${kebab}.concurrency',\n      });\n    }\n\n    const updated: ${singularPascal}Record = {\n      ...existing,\n      ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),\n      ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),\n      version: existing.version + 1,\n      updatedAt: new Date(),\n    };\n    this.store.set(updated.id, updated);\n    return this.toResponse(updated);`;

  const deleteBody = withRepository
    ? `    const deleted = await this.repository.delete(${isTenantScoped ? (withPolicy ? 'tenant.id' : 'tenantId') + ', ' : ''}id);\n    if (!deleted) {\n      throw new AppException({\n        code: ${notFoundCode},\n        httpStatus: HttpStatus.NOT_FOUND,\n        module: '${kebab}',\n      });\n    }`
    : `    this.store.delete(existing.id);`;

  const tenantParamName = withPolicy ? 'tenant: VerifiedTenantContext' : 'tenantId: string';
  const tenantIdRef = withPolicy ? 'tenant.id' : 'tenantId';

  return `${imports.join('\n')}
${recordTypeBlock}
@Injectable()
export class ${pascal}Service {
${inMemoryField}${constructorBlock}
  async list(
    ${isTenantScoped ? 'tenantId: string,\n    ' : ''}query: PaginationQueryDto,
  ): Promise<PaginatedResult<${singularPascal}ResponseDto>> {
    const skip = (query.page - 1) * query.pageSize;
${listBody}

    return new PaginatedResult(
      items.map((item) => this.toResponse(item)),
      total,
      query.page,
      query.pageSize,
    );
  }

  async findById(${isTenantScoped ? 'tenantId: string, ' : ''}id: string): Promise<${singularPascal}ResponseDto> {
    const record = ${findRecordExpr};
    if (!record) {
      throw new AppException({
        code: ${notFoundCode},
        httpStatus: HttpStatus.NOT_FOUND,
        module: '${kebab}',
      });
    }
    return this.toResponse(record);
  }

  async create(
    ${isTenantScoped ? 'tenantId: string,\n    ' : ''}ownerId: string,
    dto: Create${singularPascal}Dto,
  ): Promise<${singularPascal}ResponseDto> {
${createBody}
    return this.toResponse(created);
  }

  async update(
    ${isTenantScoped ? `${tenantParamName},\n    ` : ''}${withPolicy ? 'actor: AuthenticatedUser,\n    ' : ''}id: string,
    dto: Update${singularPascal}Dto,
  ): Promise<${singularPascal}ResponseDto> {
    const existing = ${withRepository ? `await this.repository.findById(${isTenantScoped ? `${tenantIdRef}, ` : ''}id)` : `(() => {\n      const r = this.store.get(id);\n      if (!r${isTenantScoped ? ` || r.tenantId !== ${tenantIdRef}` : ''}) return null;\n      return r;\n    })()`};

    if (!existing) {
      throw new AppException({
        code: ${notFoundCode},
        httpStatus: HttpStatus.NOT_FOUND,
        module: '${kebab}',
      });
    }
${updatePolicyCheck}
${updateBody}
  }

  async remove(
    ${isTenantScoped ? `${tenantParamName},\n    ` : ''}${withPolicy ? 'actor: AuthenticatedUser,\n    ' : ''}id: string,
  ): Promise<{ deleted: true }> {
    const existing = ${withRepository ? `await this.repository.findById(${isTenantScoped ? `${tenantIdRef}, ` : ''}id)` : `(() => {\n      const r = this.store.get(id);\n      if (!r${isTenantScoped ? ` || r.tenantId !== ${tenantIdRef}` : ''}) return null;\n      return r;\n    })()`};

    if (!existing) {
      throw new AppException({
        code: ${notFoundCode},
        httpStatus: HttpStatus.NOT_FOUND,
        module: '${kebab}',
      });
    }
${updatePolicyCheck}
${deleteBody}
    return { deleted: true };
  }
${outboundMethod}
  private toResponse(record: ${singularPascal}Record): ${singularPascal}ResponseDto {
    return {
      id: record.id,${isTenantScoped ? '\n      tenantId: record.tenantId,' : ''}
      name: record.name,
      description: record.description,
      ownerId: record.ownerId,
      version: record.version,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }
}
`;
}

function buildControllerTemplate({
  kebab,
  pascal,
  camel,
  singularKebab,
  singularPascal,
  isTenantScoped,
  withPolicy,
}) {
  return `import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,${isTenantScoped ? '\n  ApiHeader,' : ''}
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
${isTenantScoped ? "import { HEADERS } from '../../../common/constants/headers.constants.js';\n" : ''}import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { EndpointClass } from '../../../common/decorators/endpoint-class.decorator.js';
import { ${isTenantScoped ? 'CurrentTenant' : 'SkipTenantCheck'} } from '../../../common/decorators/tenant.decorator.js';
import { PaginatedResult, PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import type {
  AuthenticatedUser,${isTenantScoped ? '\n  VerifiedTenantContext,' : ''}
} from '../../../common/logging/request-context.js';
import {
  Create${singularPascal}Dto,
  ${singularPascal}ResponseDto,
  Update${singularPascal}Dto,
} from '../dto/${singularKebab}.dto.js';
import { ${pascal}Service } from '../services/${kebab}.service.js';

@ApiTags('${pascal}')
@ApiBearerAuth('bearer')
${isTenantScoped ? "@ApiHeader({ name: HEADERS.TENANT_ID, required: true, description: 'Hint ID tenant aktif' })\n" : '@SkipTenantCheck()\n'}@EndpointClass('AUTHENTICATED')
@Controller('${kebab}')
export class ${pascal}Controller {
  constructor(private readonly ${camel}Service: ${pascal}Service) {}

  @Get()
  // TODO: Tambahkan @RequirePermissions(Permission.XXX_READ) setelah mendaftarkan key di permissions.constants.ts
  @ApiOperation({ summary: 'Daftar ${kebab} (paginasi)' })
  @ApiOkResponse({ type: ${singularPascal}ResponseDto, isArray: true })
  list(
    ${isTenantScoped ? '@CurrentTenant() tenant: VerifiedTenantContext,\n    ' : ''}@Query() query: PaginationQueryDto,
  ): Promise<PaginatedResult<${singularPascal}ResponseDto>> {
    return this.${camel}Service.list(${isTenantScoped ? 'tenant.id, ' : ''}query);
  }

  @Get(':id')
  // TODO: Tambahkan @RequirePermissions(Permission.XXX_READ)
  @ApiOperation({ summary: 'Detail satu ${singularKebab}' })
  @ApiOkResponse({ type: ${singularPascal}ResponseDto })
  findOne(
    ${isTenantScoped ? '@CurrentTenant() tenant: VerifiedTenantContext,\n    ' : ''}@Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<${singularPascal}ResponseDto> {
    return this.${camel}Service.findById(${isTenantScoped ? 'tenant.id, ' : ''}id);
  }

  @Post()
  // TODO: Tambahkan @RequirePermissions(Permission.XXX_WRITE)
  @ApiOperation({ summary: 'Buat ${singularKebab} baru' })
  @ApiCreatedResponse({ type: ${singularPascal}ResponseDto })
  create(
    ${isTenantScoped ? '@CurrentTenant() tenant: VerifiedTenantContext,\n    ' : ''}@CurrentUser() user: AuthenticatedUser,
    @Body() dto: Create${singularPascal}Dto,
  ): Promise<${singularPascal}ResponseDto> {
    return this.${camel}Service.create(${isTenantScoped ? 'tenant.id, ' : ''}user.id, dto);
  }

  @Patch(':id')
  // TODO: Tambahkan @RequirePermissions(Permission.XXX_WRITE)
  @ApiOperation({ summary: 'Perbarui ${singularKebab} dengan optimistic locking' })
  @ApiOkResponse({ type: ${singularPascal}ResponseDto })
  update(
    ${isTenantScoped ? '@CurrentTenant() tenant: VerifiedTenantContext,\n    ' : ''}${withPolicy ? '@CurrentUser() user: AuthenticatedUser,\n    ' : ''}@Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: Update${singularPascal}Dto,
  ): Promise<${singularPascal}ResponseDto> {
    return this.${camel}Service.update(${isTenantScoped ? (withPolicy ? 'tenant, ' : 'tenant.id, ') : ''}${withPolicy ? 'user, ' : ''}id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  // TODO: Tambahkan @RequirePermissions(Permission.XXX_DELETE)
  @ApiOperation({ summary: 'Hapus ${singularKebab}' })
  remove(
    ${isTenantScoped ? '@CurrentTenant() tenant: VerifiedTenantContext,\n    ' : ''}${withPolicy ? '@CurrentUser() user: AuthenticatedUser,\n    ' : ''}@Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ deleted: true }> {
    return this.${camel}Service.remove(${isTenantScoped ? (withPolicy ? 'tenant, ' : 'tenant.id, ') : ''}${withPolicy ? 'user, ' : ''}id);
  }
}
`;
}

function buildModuleTemplate({
  kebab,
  pascal,
  singularKebab,
  singularPascal,
  withRepository,
  withPolicy,
}) {
  const imports = [
    "import { Module } from '@nestjs/common';",
    `import { ${pascal}Controller } from './controllers/${kebab}.controller.js';`,
    `import { ${pascal}Service } from './services/${kebab}.service.js';`,
  ];
  const providers = [`${pascal}Service`];

  if (withRepository) {
    imports.push(`import { ${pascal}Repository } from './repositories/${kebab}.repository.js';`);
    providers.push(`${pascal}Repository`);
  }
  if (withPolicy) {
    imports.push(
      `import { ${singularPascal}Policy } from './policies/${singularKebab}.policy.js';`,
    );
    providers.push(`${singularPascal}Policy`);
  }

  return `${imports.join('\n')}

@Module({
  // Tambahkan AuditModule pada imports jika modul ini mencatat audit event
  imports: [],
  controllers: [${pascal}Controller],
  providers: [${providers.join(', ')}],
  exports: [${pascal}Service],
})
export class ${pascal}Module {}
`;
}

function buildSpecTemplate({
  kebab,
  pascal,
  singularKebab,
  singularPascal,
  isTenantScoped,
  withRepository,
  withPolicy,
  withOutbound,
}) {
  const imports = [
    "import { describe, expect, it } from 'vitest';",
    "import { ErrorCode } from '../../../common/errors/error-codes.js';",
    `import { ${pascal}Service } from './${kebab}.service.js';`,
  ];
  const setupLines = [];
  const ctorArgs = [];

  if (withRepository) {
    imports.push(`import { ${pascal}Repository } from '../repositories/${kebab}.repository.js';`);
    setupLines.push(`const repository = new ${pascal}Repository();`);
    ctorArgs.push('repository');
  }
  if (withPolicy) {
    imports.push(
      `import { ${singularPascal}Policy } from '../policies/${singularKebab}.policy.js';`,
    );
    setupLines.push(`const policy = new ${singularPascal}Policy();`);
    ctorArgs.push('policy');
  }
  if (withOutbound) {
    imports.push(
      "import type { OutboundHttpClient } from '../../../common/http/outbound-http.client.js';",
    );
    setupLines.push('const outboundHttp = {} as OutboundHttpClient;');
    ctorArgs.push('outboundHttp');
  }

  const setupStr = setupLines.length > 0 ? `${setupLines.join('\n    ')}\n    ` : '';

  if (isTenantScoped) {
    return `${imports.join('\n')}

describe('${pascal}Service', () => {
  it('membuat record pada tenant A dan menolak akses dari tenant B dengan TENANT-003 (TEN-01)', async () => {
    ${setupStr}const service = new ${pascal}Service(${ctorArgs.join(', ')});

    const created = await service.create('tenant-a', 'user-1', {
      name: 'Contoh ${singularPascal}',
    });

    expect(created.tenantId).toBe('tenant-a');
    expect(created.version).toBe(1);

    await expect(service.findById('tenant-b', created.id)).rejects.toMatchObject({
      code: ErrorCode.TENANT_RESOURCE_DENIED,
    });
  });
});
`;
  }

  return `${imports.join('\n')}

describe('${pascal}Service', () => {
  it('membuat dan membaca record dengan response allowlist', async () => {
    ${setupStr}const service = new ${pascal}Service(${ctorArgs.join(', ')});

    const created = await service.create('user-1', {
      name: 'Contoh ${singularPascal}',
    });

    const found = await service.findById(created.id);
    expect(found.id).toBe(created.id);
    expect(found.version).toBe(1);
  });
});
`;
}

function buildHttpTemplate({ kebab, singularPascal, isTenantScoped }) {
  const tenantHeader = isTenantScoped ? '\nX-Tenant-ID: {{tenantId}}' : '';
  return `### ============================================================================
### Koleksi Request API — Modul ${kebab}
### Dibuat otomatis oleh: npm run module:create -- ${kebab}
### ============================================================================

@baseUrl = http://localhost:3001/api/v1
@serviceIdentity = CHANGE_ME_AT_LEAST_32_CHARS_BFF_SERVICE_SECRET
@tenantId = 11111111-1111-4111-8111-111111111111
@accessToken = PASTE_JWT_ACCESS_TOKEN_DI_SINI
@correlationId = req_01J${kebab.replace(/-/g, '').toUpperCase().slice(0, 10).padEnd(10, '0')}000001

### 1. List ${kebab} (Paginated)
GET {{baseUrl}}/${kebab}?page=1&pageSize=20
Authorization: Bearer {{accessToken}}
X-Service-Identity: {{serviceIdentity}}${tenantHeader}
X-Correlation-ID: {{correlationId}}

### 2. Create ${singularPascal}
# @name create${singularPascal}
POST {{baseUrl}}/${kebab}
Content-Type: application/json
Authorization: Bearer {{accessToken}}
X-Service-Identity: {{serviceIdentity}}${tenantHeader}
X-Correlation-ID: {{correlationId}}

{
  "name": "Contoh ${singularPascal}",
  "description": "Dibuat lewat REST Client"
}

###
@recordId = {{create${singularPascal}.response.body.data.id}}

### 3. Get Detail ${singularPascal}
GET {{baseUrl}}/${kebab}/{{recordId}}
Authorization: Bearer {{accessToken}}
X-Service-Identity: {{serviceIdentity}}${tenantHeader}
X-Correlation-ID: {{correlationId}}

### 4. Update ${singularPascal} (Optimistic Locking)
PATCH {{baseUrl}}/${kebab}/{{recordId}}
Content-Type: application/json
Authorization: Bearer {{accessToken}}
X-Service-Identity: {{serviceIdentity}}${tenantHeader}
X-Correlation-ID: {{correlationId}}

{
  "name": "Contoh ${singularPascal} Diperbarui",
  "version": 1
}

### 5. Delete ${singularPascal}
DELETE {{baseUrl}}/${kebab}/{{recordId}}
Authorization: Bearer {{accessToken}}
X-Service-Identity: {{serviceIdentity}}${tenantHeader}
X-Correlation-ID: {{correlationId}}

### ----------------------------------------------------------------------------
### NEGATIVE SECURITY TESTS
### ----------------------------------------------------------------------------

### [BE-SEC-01] Tanpa token -> Ekspektasi 401 AUTH-002
GET {{baseUrl}}/${kebab}
X-Service-Identity: {{serviceIdentity}}${tenantHeader}

### [BE-SEC-06] Mass assignment field ilegal -> Ekspektasi 422 API-001
POST {{baseUrl}}/${kebab}
Content-Type: application/json
Authorization: Bearer {{accessToken}}
X-Service-Identity: {{serviceIdentity}}${tenantHeader}
X-Correlation-ID: {{correlationId}}

{
  "name": "Payload Ilegal",
  "tenantId": "22222222-2222-4222-8222-222222222222",
  "role": "super_admin"
}
`;
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
    printHelp();
    process.exit(0);
  }

  const rawName = args.find((a) => !a.startsWith('-'));
  const flags = new Set(args.filter((a) => a.startsWith('-')));

  if (!rawName || !/^[a-z][a-z0-9-]{1,40}$/.test(rawName)) {
    process.stderr.write(
      'Error: Nama modul harus kebab-case huruf kecil (2-41 karakter), contoh: invoices atau billing-reports.\n',
    );
    process.exit(1);
  }

  const kebab = rawName;
  const singularKebab = toSingular(kebab);
  const pascal = toPascalCase(kebab);
  const singularPascal = toPascalCase(singularKebab);
  const camel = toCamelCase(kebab);

  const isTenantScoped = !flags.has('--no-tenant');
  const withRepository = flags.has('--with-repository');
  const withPolicy = flags.has('--with-policy');
  const withOutbound = flags.has('--with-outbound');
  const withHttp = !flags.has('--no-http');
  const dryRun = flags.has('--dry-run');
  const force = flags.has('--force');

  const moduleDir = resolve(ROOT_DIR, 'src', 'modules', kebab);
  if (existsSync(moduleDir) && !force && !dryRun) {
    process.stderr.write(
      `Error: Folder modul sudah ada di ${relative(ROOT_DIR, moduleDir)}. Gunakan --force jika ingin menimpa.\n`,
    );
    process.exit(1);
  }

  const ctx = {
    kebab,
    singularKebab,
    pascal,
    singularPascal,
    camel,
    isTenantScoped,
    withRepository,
    withPolicy,
    withOutbound,
  };

  const files = [
    {
      path: resolve(moduleDir, 'dto', `${singularKebab}.dto.ts`),
      content: buildDtoTemplate(ctx),
    },
    {
      path: resolve(moduleDir, 'services', `${kebab}.service.ts`),
      content: buildServiceTemplate(ctx),
    },
    {
      path: resolve(moduleDir, 'services', `${kebab}.service.spec.ts`),
      content: buildSpecTemplate(ctx),
    },
    {
      path: resolve(moduleDir, 'controllers', `${kebab}.controller.ts`),
      content: buildControllerTemplate(ctx),
    },
    {
      path: resolve(moduleDir, `${kebab}.module.ts`),
      content: buildModuleTemplate(ctx),
    },
  ];

  if (withRepository) {
    files.push({
      path: resolve(moduleDir, 'repositories', `${kebab}.repository.ts`),
      content: buildRepositoryTemplate(ctx),
    });
  }

  if (withPolicy) {
    files.push({
      path: resolve(moduleDir, 'policies', `${singularKebab}.policy.ts`),
      content: buildPolicyTemplate(ctx),
    });
  }

  if (withHttp) {
    files.push({
      path: resolve(ROOT_DIR, 'http', `${kebab}.http`),
      content: buildHttpTemplate(ctx),
    });
  }

  process.stdout.write(
    `\n${dryRun ? '[DRY RUN] ' : ''}Membuat modul "${kebab}" (${isTenantScoped ? 'multi-tenant' : 'non-tenant'})...\n\n`,
  );

  for (const file of files) {
    const rel = relative(ROOT_DIR, file.path);
    if (dryRun) {
      process.stdout.write(`  (preview) ${rel}\n`);
    } else {
      mkdirSync(dirname(file.path), { recursive: true });
      writeFileSync(file.path, file.content, 'utf8');
      process.stdout.write(`  + ${rel}\n`);
    }
  }

  process.stdout.write(`
Langkah berikutnya:
  1. Daftarkan ${pascal}Module di src/app.module.ts:
       import { ${pascal}Module } from './modules/${kebab}/${kebab}.module.js';
  2. Tambahkan permission key di src/common/constants/permissions.constants.ts lalu aktifkan @RequirePermissions(...) di controller.
  3. Tambahkan model Prisma di prisma/schema.prisma (dengan tenantId NOT NULL jika tenant-owned), jalankan \`npm run prisma:migrate:dev\`, lalu hubungkan ke PrismaService.
  4. Uji endpoint lewat http/${kebab}.http dan verifikasi quality gate:
       npm run typecheck && npm test && npm run test:e2e && npm run openapi:generate
\n`);
}

main();
