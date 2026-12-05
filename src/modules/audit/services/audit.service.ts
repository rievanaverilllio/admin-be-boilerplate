import { Injectable } from '@nestjs/common';
import type { AuditOutcome, Prisma } from '@prisma/client';
import type { EventCodeType } from '../../../common/constants/event-codes.constants.js';
import { PaginatedResult, type PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import { AppLoggerService } from '../../../common/logging/app-logger.service.js';
import { redactLogData } from '../../../common/logging/log-redaction.js';
import { generateAuditEventId } from '../../../common/logging/request-context.js';
import { PrismaService } from '../../../infrastructure/database/prisma.service.js';
import type { AuditEventResponseDto } from '../dto/audit-event-response.dto.js';

export interface RecordAuditEventInput {
  tenantId?: string | null;
  actorId?: string | null;
  action: string;
  eventCode: EventCodeType;
  targetType: string;
  targetId?: string | null;
  outcome: AuditOutcome;
  correlationId: string;
  requestId: string;
  source?: 'api' | 'worker' | 'admin';
  metadata?: Record<string, unknown>;
}

/**
 * Append-only Audit Trail Service (Specification Section 18.1 & BE-L6).
 *
 * - Redacts all sensitive metadata before persisting or logging.
 * - Emits structured event log with pseudonymized actor_ref / tenant_ref.
 */
@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: AppLoggerService,
  ) {}

  async record(input: RecordAuditEventInput): Promise<void> {
    const eventId = generateAuditEventId();
    const safeMetadata = redactLogData(input.metadata ?? {});

    const logLevel = input.outcome === 'SUCCESS' ? 'info' : 'warn';
    this.logger.logEvent(logLevel, input.eventCode, `Audit event: ${input.action}`, {
      module: 'audit',
      correlation_id: input.correlationId,
      request_id: input.requestId,
      tenant_ref: this.logger.pseudonymize('tnt', input.tenantId),
      actor_ref: this.logger.pseudonymize('usr', input.actorId),
      action: input.action,
      target_type: input.targetType,
      target_ref: this.logger.pseudonymize('tgt', input.targetId),
      outcome: input.outcome,
    });

    await this.prisma.auditEvent.create({
      data: {
        eventId,
        tenantId: input.tenantId ?? null,
        actorId: input.actorId ?? null,
        action: input.action,
        eventCode: input.eventCode,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        outcome: input.outcome,
        correlationId: input.correlationId,
        requestId: input.requestId,
        source: input.source ?? 'api',
        metadata: safeMetadata as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * Lists audit events strictly scoped to the verified tenant (Section 18.1 & SaaS-BE2).
   */
  async listByTenant(
    tenantId: string,
    query: PaginationQueryDto,
  ): Promise<PaginatedResult<AuditEventResponseDto>> {
    const skip = (query.page - 1) * query.pageSize;

    const [items, total] = await Promise.all([
      this.prisma.auditEvent.findMany({
        where: { tenantId },
        orderBy: { occurredAt: 'desc' },
        skip,
        take: query.pageSize,
      }),
      this.prisma.auditEvent.count({ where: { tenantId } }),
    ]);

    const mapped: AuditEventResponseDto[] = items.map((event) => ({
      eventId: event.eventId,
      occurredAt: event.occurredAt.toISOString(),
      tenantId: event.tenantId,
      actorId: event.actorId,
      action: event.action,
      eventCode: event.eventCode,
      targetType: event.targetType,
      targetId: event.targetId,
      outcome: event.outcome,
      correlationId: event.correlationId,
      requestId: event.requestId,
      source: event.source,
      metadata: (event.metadata as Record<string, unknown>) ?? {},
    }));

    return new PaginatedResult(mapped, total, query.page, query.pageSize);
  }
}
