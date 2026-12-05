import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { EndpointClass } from '../../../common/decorators/endpoint-class.decorator.js';
import { SkipTenantCheck } from '../../../common/decorators/tenant.decorator.js';
import type {
  AppRequest,
  AuthenticatedUser,
  VerifiedTenantContext,
} from '../../../common/logging/request-context.js';
import { MembershipResponseDto, SwitchTenantDto } from '../dto/membership.dto.js';
import { MembershipsService } from '../services/memberships.service.js';

@ApiTags('Memberships')
@ApiBearerAuth('bearer')
@EndpointClass('AUTHENTICATED')
@SkipTenantCheck()
@Controller('memberships')
export class MembershipsController {
  constructor(private readonly membershipsService: MembershipsService) {}

  @Get()
  @ApiOperation({ summary: 'List active tenant memberships for the authenticated user' })
  @ApiOkResponse({ type: MembershipResponseDto, isArray: true })
  listMine(@CurrentUser() user: AuthenticatedUser): Promise<MembershipResponseDto[]> {
    return this.membershipsService.listForUser(user.id);
  }

  @Post('switch')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify and audit active tenant switch for BFF session context' })
  switchTenant(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SwitchTenantDto,
    @Req() req: AppRequest,
  ): Promise<VerifiedTenantContext> {
    return this.membershipsService.switchActiveTenant(
      user.id,
      dto.tenantId,
      user.tokenTenantId,
      req.context,
    );
  }
}
