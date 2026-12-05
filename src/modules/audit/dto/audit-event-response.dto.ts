import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AuditEventResponseDto {
  @ApiProperty({ example: 'evt_01JEXAMPLE0000000000000000' })
  eventId: string;

  @ApiProperty({ example: '2026-11-24T00:00:00.000Z' })
  occurredAt: string;

  @ApiPropertyOptional({ nullable: true })
  tenantId: string | null;

  @ApiPropertyOptional({ nullable: true })
  actorId: string | null;

  @ApiProperty({ example: 'roles.assignment.update' })
  action: string;

  @ApiProperty({ example: 'ADMIN.PERMISSION.CHANGED' })
  eventCode: string;

  @ApiProperty({ example: 'membership' })
  targetType: string;

  @ApiPropertyOptional({ nullable: true })
  targetId: string | null;

  @ApiProperty({ enum: ['SUCCESS', 'DENIED', 'FAILURE'] })
  outcome: string;

  @ApiProperty({ example: 'req_01JEXAMPLE0000000000000000' })
  correlationId: string;

  @ApiProperty({ example: 'api_01JEXAMPLE0000000000000000' })
  requestId: string;

  @ApiProperty({ example: 'api' })
  source: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  metadata: Record<string, unknown>;
}
