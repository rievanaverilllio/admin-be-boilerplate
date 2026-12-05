import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HEADERS } from '../../../common/constants/headers.constants.js';
import { Permission } from '../../../common/constants/permissions.constants.js';
import { EndpointClass } from '../../../common/decorators/endpoint-class.decorator.js';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator.js';
import { CurrentTenant } from '../../../common/decorators/tenant.decorator.js';
import { PaginatedResult, PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import type { VerifiedTenantContext } from '../../../common/logging/request-context.js';
import { AuditEventResponseDto } from '../dto/audit-event-response.dto.js';
import { AuditService } from '../services/audit.service.js';

@ApiTags('Audit')
@ApiBearerAuth('bearer')
@ApiHeader({ name: HEADERS.TENANT_ID, required: true, description: 'Active tenant ID hint' })
@EndpointClass('ADMIN')
@Controller('audit')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get('events')
  @RequirePermissions(Permission.AUDIT_EVENTS_READ)
  @ApiOperation({ summary: 'List tenant-scoped audit trail events' })
  @ApiOkResponse({ type: AuditEventResponseDto, isArray: true })
  listEvents(
    @CurrentTenant() tenant: VerifiedTenantContext,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResult<AuditEventResponseDto>> {
    return this.auditService.listByTenant(tenant.id, query);
  }
}
