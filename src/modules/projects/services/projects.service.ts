import { HttpStatus, Injectable } from '@nestjs/common';
import { PaginatedResult, type PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { AppException } from '../../../common/errors/app-exception.js';
import { ErrorCode } from '../../../common/errors/error-codes.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import type { CreateProjectDto, ProjectResponseDto, UpdateProjectDto } from '../dto/project.dto.js';

/**
 * Reference Tenant-Owned Domain Service (Specification SaaS-BE1.1, SaaS-BE2, SaaS-BE5, TEN-01..04).
 *
 * Every single query explicitly filters by verified `tenantId`.
 * Cross-tenant IDs return TENANT-003 (HTTP 404) so resource existence cannot be enumerated.
 */
@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    tenantId: string,
    query: PaginationQueryDto,
  ): Promise<PaginatedResult<ProjectResponseDto>> {
    const skip = (query.page - 1) * query.pageSize;

    const [items, total] = await Promise.all([
      this.prisma.project.findMany({
        where: { tenantId, status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.pageSize,
      }),
      this.prisma.project.count({ where: { tenantId, status: 'ACTIVE' } }),
    ]);

    return new PaginatedResult(
      items.map((p) => this.toResponse(p)),
      total,
      query.page,
      query.pageSize,
    );
  }

  async findById(tenantId: string, projectId: string): Promise<ProjectResponseDto> {
    const project = await this.prisma.project.findFirst({
      where: {
        id: projectId,
        tenantId, // Mandatory tenant boundary (TEN-01)
      },
    });

    if (!project) {
      throw new AppException({
        code: ErrorCode.TENANT_RESOURCE_DENIED,
        httpStatus: HttpStatus.NOT_FOUND,
        module: 'projects',
      });
    }

    return this.toResponse(project);
  }

  async create(
    tenantId: string,
    ownerId: string,
    dto: CreateProjectDto,
  ): Promise<ProjectResponseDto> {
    const created = await this.prisma.project.create({
      data: {
        tenantId, // Always sourced from server-verified context, never DTO (TEN-02)
        ownerId,
        name: dto.name.trim(),
        description: dto.description?.trim() ?? null,
      },
    });

    return this.toResponse(created);
  }

  async update(
    tenantId: string,
    projectId: string,
    dto: UpdateProjectDto,
  ): Promise<ProjectResponseDto> {
    // Attempt tenant-scoped optimistic-lock update directly (saves 1 DB RTT on happy path)
    const result = await this.prisma.project.updateMany({
      where: {
        id: projectId,
        tenantId,
        version: dto.version,
      },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
        version: { increment: 1 },
      },
    });

    if (result.count === 0) {
      // Distinguish cross-tenant / missing record (404 TENANT-003) from version conflict (409 BIZ-001)
      const existing = await this.prisma.project.findFirst({
        where: { id: projectId, tenantId },
        select: { id: true },
      });

      if (!existing) {
        throw new AppException({
          code: ErrorCode.TENANT_RESOURCE_DENIED,
          httpStatus: HttpStatus.NOT_FOUND,
          module: 'projects',
        });
      }

      throw new AppException({
        code: ErrorCode.BIZ_RULE_VIOLATION,
        httpStatus: HttpStatus.CONFLICT,
        message: 'Data telah diperbarui oleh proses lain. Muat ulang lalu coba lagi.',
        module: 'projects.concurrency',
      });
    }

    return this.findById(tenantId, projectId);
  }

  async remove(tenantId: string, projectId: string): Promise<{ deleted: true }> {
    const result = await this.prisma.project.deleteMany({
      where: {
        id: projectId,
        tenantId, // Mandatory tenant boundary (TEN-04)
      },
    });

    if (result.count === 0) {
      throw new AppException({
        code: ErrorCode.TENANT_RESOURCE_DENIED,
        httpStatus: HttpStatus.NOT_FOUND,
        module: 'projects',
      });
    }

    return { deleted: true };
  }

  private toResponse(record: {
    id: string;
    tenantId: string;
    name: string;
    description: string | null;
    status: string;
    ownerId: string;
    version: number;
    createdAt: Date;
    updatedAt: Date;
  }): ProjectResponseDto {
    return {
      id: record.id,
      tenantId: record.tenantId,
      name: record.name,
      description: record.description,
      status: record.status,
      ownerId: record.ownerId,
      version: record.version,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }
}
