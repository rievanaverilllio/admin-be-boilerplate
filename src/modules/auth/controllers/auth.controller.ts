import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { EndpointClass } from '../../../common/decorators/endpoint-class.decorator.js';
import { Public } from '../../../common/decorators/public.decorator.js';
import { SkipTenantCheck } from '../../../common/decorators/tenant.decorator.js';
import type { AppRequest, AuthenticatedUser } from '../../../common/logging/request-context.js';
import { AuthTokensResponseDto, LoginDto, LogoutDto, RefreshTokenDto } from '../dto/auth.dto.js';
import { AuthService } from '../services/auth.service.js';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @SkipTenantCheck()
  @EndpointClass('INTERNAL')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Authenticate credentials (BFF server-to-server) and issue access + rotating refresh token',
  })
  @ApiOkResponse({ type: AuthTokensResponseDto })
  login(@Body() dto: LoginDto, @Req() req: AppRequest): Promise<AuthTokensResponseDto> {
    return this.authService.login(dto, req.context);
  }

  @Public()
  @SkipTenantCheck()
  @EndpointClass('INTERNAL')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Rotate refresh token with reuse detection (revokes token family on reuse)',
  })
  @ApiOkResponse({ type: AuthTokensResponseDto })
  refresh(@Body() dto: RefreshTokenDto, @Req() req: AppRequest): Promise<AuthTokensResponseDto> {
    return this.authService.refresh(dto, req.context);
  }

  @ApiBearerAuth('bearer')
  @SkipTenantCheck()
  @EndpointClass('AUTHENTICATED')
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke active session token family' })
  logout(
    @Body() dto: LogoutDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: AppRequest,
  ): Promise<{ revoked: true }> {
    return this.authService.logout(dto, user, req.context);
  }
}
