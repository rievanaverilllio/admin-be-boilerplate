import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class SwitchTenantDto {
  @ApiProperty({ format: 'uuid', description: 'Target tenant ID to switch active context to' })
  @IsUUID()
  tenantId: string;
}

export class MembershipResponseDto {
  @ApiProperty({ format: 'uuid' })
  membershipId: string;

  @ApiProperty({ format: 'uuid' })
  tenantId: string;

  @ApiProperty({ example: 'acme-corp' })
  tenantSlug: string;

  @ApiProperty({ example: 'Acme Corp' })
  tenantName: string;

  @ApiProperty({ example: 'ACTIVE' })
  tenantStatus: string;

  @ApiProperty({ example: 'tenant_admin' })
  roleKey: string;

  @ApiProperty({ example: 'Tenant Admin' })
  roleName: string;

  @ApiProperty({ example: 'ACTIVE' })
  membershipStatus: string;
}
