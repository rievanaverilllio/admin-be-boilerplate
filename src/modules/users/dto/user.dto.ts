import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Mass-assignment safe profile update DTO (Specification Section 11 & BE-SEC-06).
 * Privileged fields (role, tenantId, status, isPlatformAdmin, passwordHash) are intentionally absent.
 */
export class UpdateUserProfileDto {
  @ApiPropertyOptional({ minLength: 2, maxLength: 120, example: 'Jane Doe' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName?: string;
}

/**
 * Response allowlist DTO (Specification Section 11 & BE-SEC-12).
 * Never exposes passwordHash or internal security columns.
 */
export class UserResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'jane@acme.test' })
  email: string;

  @ApiProperty({ example: 'Jane Doe' })
  fullName: string;

  @ApiProperty({ example: 'ACTIVE' })
  status: string;

  @ApiProperty({ example: false })
  mfaEnabled: boolean;

  @ApiPropertyOptional({ example: 'tenant_admin' })
  roleKey?: string;

  @ApiProperty({ example: '2026-11-24T00:00:00.000Z' })
  createdAt: string;
}
