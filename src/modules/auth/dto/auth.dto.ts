import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'admin@acme.test' })
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiProperty({ minLength: 8, maxLength: 128, example: 'StrongPass123!' })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Optional initial tenant context hint' })
  @IsOptional()
  @IsUUID()
  tenantId?: string;
}

export class RefreshTokenDto {
  @ApiProperty({ description: 'Opaque rotating refresh token stored by BFF server-side' })
  @IsString()
  @MinLength(32)
  @MaxLength(256)
  refreshToken: string;
}

export class LogoutDto {
  @ApiPropertyOptional({ description: 'Optional refresh token to revoke its token family' })
  @IsOptional()
  @IsString()
  @MinLength(32)
  @MaxLength(256)
  refreshToken?: string;
}

export class AuthTokensResponseDto {
  @ApiProperty({ description: 'Short-lived signed JWT access token' })
  accessToken: string;

  @ApiProperty({ example: 'Bearer' })
  tokenType: 'Bearer';

  @ApiProperty({ example: 900 })
  expiresInSeconds: number;

  @ApiProperty({ description: 'Opaque rotating refresh token (store server-side in BFF only)' })
  refreshToken: string;

  @ApiProperty({ format: 'uuid' })
  sessionId: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  activeTenantId: string | null;
}
