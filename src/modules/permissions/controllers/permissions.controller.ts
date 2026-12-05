import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HEADERS } from '../../../common/constants/headers.constants.js';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { EndpointClass } from '../../../common/decorators/endpoint-class.decorator.js';
import { CurrentTenant } from '../../../common/decorators/tenant.decorator.js';
import type {
  AuthenticatedUser,
  VerifiedTenantContext,
} from '../../../common/logging/request-context.js';
import { EffectivePermissionsResponseDto } from '../dto/permission.dto.js';
import { PermissionsService } from '../services/permissions.service.js';

@ApiTags('Permissions')
@ApiBearerAuth('bearer')
@ApiHeader({ name: HEADERS.TENANT_ID, required: true })
@EndpointClass('AUTHENTICATED')
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly permissionsService: PermissionsService) {}

  @Get('me')
  @ApiOperation({ summary: 'Get effective server-verified permissions for the active tenant' })
  @ApiOkResponse({ type: EffectivePermissionsResponseDto })
  getMyPermissions(
    @CurrentUser() user: AuthenticatedUser,
    @CurrentTenant() tenant: VerifiedTenantContext,
  ): EffectivePermissionsResponseDto {
    return this.permissionsService.getEffectivePermissions(user, tenant);
  }
}
