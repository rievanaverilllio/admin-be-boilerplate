import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { MembershipsModule } from '../memberships/memberships.module.js';
import { AuthController } from './controllers/auth.controller.js';
import { AuthTokenService } from './services/auth-token.service.js';
import { AuthService } from './services/auth.service.js';
import { PasswordService } from './services/password.service.js';

@Module({
  imports: [AuditModule, MembershipsModule],
  controllers: [AuthController],
  providers: [AuthService, AuthTokenService, PasswordService],
  exports: [AuthService, AuthTokenService, PasswordService],
})
export class AuthModule {}
