import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { MembershipsController } from './controllers/memberships.controller.js';
import { MembershipsService } from './services/memberships.service.js';

@Module({
  imports: [AuditModule],
  controllers: [MembershipsController],
  providers: [MembershipsService],
  exports: [MembershipsService],
})
export class MembershipsModule {}
