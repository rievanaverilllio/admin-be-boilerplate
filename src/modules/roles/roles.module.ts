import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { RolesController } from './controllers/roles.controller.js';
import { RolesService } from './services/roles.service.js';

@Module({
  imports: [AuditModule],
  controllers: [RolesController],
  providers: [RolesService],
  exports: [RolesService],
})
export class RolesModule {}
