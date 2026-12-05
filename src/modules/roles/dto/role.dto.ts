import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class AssignRoleDto {
  @ApiProperty({ format: 'uuid', description: 'Target user ID within the current tenant' })
  @IsUUID()
  userId: string;

  @ApiProperty({ format: 'uuid', description: 'Role ID belonging to the current tenant' })
  @IsUUID()
  roleId: string;
}

export class RoleResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'tenant_admin' })
  key: string;

  @ApiProperty({ example: 'Tenant Admin' })
  name: string;

  @ApiProperty({ example: true })
  isSystem: boolean;

  @ApiProperty({ type: [String] })
  permissions: string[];
}
