import { ApiProperty } from '@nestjs/swagger';
import type { PermissionKey } from '../../../common/constants/permissions.constants.js';

export class EffectivePermissionsResponseDto {
  @ApiProperty({ format: 'uuid' })
  tenantId: string;

  @ApiProperty({ example: 'tenant_admin' })
  roleKey: string;

  @ApiProperty({ type: [String] })
  permissions: PermissionKey[];

  @ApiProperty({ type: [String] })
  catalog: readonly PermissionKey[];
}
