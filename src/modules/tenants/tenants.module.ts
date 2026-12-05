import { Module } from '@nestjs/common';
import { TenantsController } from './controllers/tenants.controller.js';
import { TenantsService } from './services/tenants.service.js';

@Module({
  controllers: [TenantsController],
  providers: [TenantsService],
  exports: [TenantsService],
})
export class TenantsModule {}
