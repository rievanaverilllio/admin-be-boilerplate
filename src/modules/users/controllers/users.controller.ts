import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HEADERS } from '../../../common/constants/headers.constants.js';
import { Permission } from '../../../common/constants/permissions.constants.js';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { EndpointClass } from '../../../common/decorators/endpoint-class.decorator.js';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator.js';
import { CurrentTenant, SkipTenantCheck } from '../../../common/decorators/tenant.decorator.js';
import { PaginatedResult, PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import type {
  AuthenticatedUser,
  VerifiedTenantContext,
} from '../../../common/logging/request-context.js';
import { UpdateUserProfileDto, UserResponseDto } from '../dto/user.dto.js';
import { UsersService } from '../services/users.service.js';

@ApiTags('Users')
@ApiBearerAuth('bearer')
@EndpointClass('AUTHENTICATED')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @SkipTenantCheck()
  @ApiOperation({ summary: 'Get authenticated user profile (response allowlist DTO)' })
  @ApiOkResponse({ type: UserResponseDto })
  getMe(@CurrentUser() user: AuthenticatedUser): Promise<UserResponseDto> {
    return this.usersService.getSelf(user.id);
  }

  @Get()
  @ApiHeader({ name: HEADERS.TENANT_ID, required: true })
  @RequirePermissions(Permission.USERS_PROFILE_READ)
  @ApiOperation({ summary: 'List active users in the verified tenant' })
  @ApiOkResponse({ type: UserResponseDto, isArray: true })
  listUsers(
    @CurrentTenant() tenant: VerifiedTenantContext,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResult<UserResponseDto>> {
    return this.usersService.listByTenant(tenant.id, query);
  }

  @Patch(':id')
  @ApiHeader({ name: HEADERS.TENANT_ID, required: true })
  @RequirePermissions(Permission.USERS_PROFILE_UPDATE)
  @ApiOperation({ summary: 'Update user profile within verified tenant scope' })
  @ApiOkResponse({ type: UserResponseDto })
  updateUser(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateUserProfileDto,
    @CurrentUser() actor: AuthenticatedUser,
    @CurrentTenant() tenant: VerifiedTenantContext,
  ): Promise<UserResponseDto> {
    return this.usersService.updateProfile(id, dto, actor, tenant);
  }
}
