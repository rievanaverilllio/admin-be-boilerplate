import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HEADERS } from '../../../common/constants/headers.constants.js';
import { EndpointClass } from '../../../common/decorators/endpoint-class.decorator.js';
import { CurrentTenant } from '../../../common/decorators/tenant.decorator.js';
import type { VerifiedTenantContext } from '../../../common/logging/request-context.js';
import { TenantCurrentResponseDto } from '../dto/tenant.dto.js';
import { TenantsService } from '../services/tenants.service.js';

@ApiTags('Tenants')
@ApiBearerAuth('bearer')
@ApiHeader({ name: HEADERS.TENANT_ID, required: true })
@EndpointClass('AUTHENTICATED')
@Controller('tenants')
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  @Get('current')
  @ApiOperation({ summary: 'Get active verified tenant metadata' })
  @ApiOkResponse({ type: TenantCurrentResponseDto })
  getCurrent(@CurrentTenant() tenant: VerifiedTenantContext): Promise<TenantCurrentResponseDto> {
    return this.tenantsService.getCurrent(tenant);
  }
}
