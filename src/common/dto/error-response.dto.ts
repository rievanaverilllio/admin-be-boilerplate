import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ALL_ERROR_CODES, type ErrorCodeType } from '../errors/error-codes.js';

export class ErrorDetailDto {
  @ApiProperty({
    enum: ALL_ERROR_CODES,
    example: 'TENANT-003',
    description: 'Canonical stable error code (PREFIX-NNN)',
  })
  code: ErrorCodeType;

  @ApiProperty({
    example: 'Data tidak ditemukan atau Anda tidak memiliki akses ke data ini.',
    description: 'Safe user-facing error message without internal details',
  })
  message: string;

  @ApiProperty({
    example: 'err_01JEXAMPLE0000000000000000',
    description: 'Unique error instance reference ID for support/log lookup',
  })
  reference_id: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'array', items: { type: 'string' } },
    example: { email: ['email must be an email'] },
    description: 'Safe field-level validation errors (only on API-001)',
  })
  fields?: Record<string, string[]>;
}

export class ResponseMetaDto {
  @ApiProperty({ example: 'req_01JEXAMPLE0000000000000000' })
  correlation_id: string;

  @ApiProperty({ example: 'api_01JEXAMPLE0000000000000000' })
  request_id: string;
}

export class ErrorResponseDto {
  @ApiProperty({ example: false })
  success: false;

  @ApiProperty({ type: ErrorDetailDto })
  error: ErrorDetailDto;

  @ApiProperty({ type: ResponseMetaDto })
  meta: ResponseMetaDto;
}
