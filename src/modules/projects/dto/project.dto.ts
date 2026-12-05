import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

/**
 * Create Project DTO — tenantId and ownerId are NEVER accepted from client input (SaaS-BE2 / TEN-02).
 */
export class CreateProjectDto {
  @ApiProperty({ minLength: 2, maxLength: 120, example: 'Q4 Analytics Migration' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional({ maxLength: 500, example: 'Tenant-scoped analytics project' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

/**
 * Update Project DTO with optional optimistic concurrency version field (Section 13).
 */
export class UpdateProjectDto {
  @ApiPropertyOptional({ minLength: 2, maxLength: 120 })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({
    minimum: 1,
    example: 1,
    description: 'Expected current record version for optimistic concurrency control',
  })
  @IsInt()
  @Min(1)
  version: number;
}

export class ProjectResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid' })
  tenantId: string;

  @ApiProperty()
  name: string;

  @ApiPropertyOptional({ nullable: true })
  description: string | null;

  @ApiProperty({ enum: ['ACTIVE', 'ARCHIVED'] })
  status: string;

  @ApiProperty({ format: 'uuid' })
  ownerId: string;

  @ApiProperty({ example: 1 })
  version: number;

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  updatedAt: string;
}
