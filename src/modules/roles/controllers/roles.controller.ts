import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HEADERS } from '../../../common/constants/headers.constants.js';
import { Permission } from '../../../common/constants/permissions.constants.js';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { EndpointClass } from '../../../common/decorators/endpoint-class.decorator.js';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator.js';
import { CurrentTenant } from '../../../common/decorators/tenant.decorator.js';
import type {
  AppRequest,
  AuthenticatedUser,
  VerifiedTenantContext,
} from '../../../common/logging/request-context.js';
import { AssignRoleDto, RoleResponseDto } from '../dto/role.dto.js';
import { RolesService } from '../services/roles.service.js';

@ApiTags('Roles')
@ApiBearerAuth('bearer')
@ApiHeader({ name: HEADERS.TENANT_ID, required: true })
@EndpointClass('ADMIN')
@Controller('roles')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Get()
  @RequirePermissions(Permission.ROLES_READ)
  @ApiOperation({ summary: 'List roles defined in the verified tenant' })
  @ApiOkResponse({ type: RoleResponseDto, isArray: true })
  listRoles(@CurrentTenant() tenant: VerifiedTenantContext): Promise<RoleResponseDto[]> {
    return this.rolesService.listByTenant(tenant.id);
  }

  @Post('assignments')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.ROLES_ASSIGNMENT_MANAGE)
  @ApiOperation({ summary: 'Assign a tenant role to a member (audited)' })
  assignRole(
    @Body() dto: AssignRoleDto,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTenant() tenant: VerifiedTenantContext,
    @Req() req: AppRequest,
  ) {
    return this.rolesService.assignRole(dto, actor, tenant, req.context);
  }
}
