import { ApiProperty } from '@nestjs/swagger';

export class TenantCurrentResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'acme-corp' })
  slug: string;

  @ApiProperty({ example: 'Acme Corp' })
  name: string;

  @ApiProperty({ example: 'ACTIVE' })
  status: string;

  @ApiProperty({ example: 'starter' })
  planKey: string;

  @ApiProperty({ example: 'tenant_admin' })
  callerRoleKey: string;
}
