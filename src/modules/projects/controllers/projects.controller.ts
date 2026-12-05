import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { HEADERS } from '../../../common/constants/headers.constants.js';
import { Permission } from '../../../common/constants/permissions.constants.js';
import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { EndpointClass } from '../../../common/decorators/endpoint-class.decorator.js';
import { RequirePermissions } from '../../../common/decorators/permissions.decorator.js';
import { CurrentTenant } from '../../../common/decorators/tenant.decorator.js';
import { PaginatedResult, PaginationQueryDto } from '../../../common/dto/pagination.dto.js';
import type {
  AuthenticatedUser,
  VerifiedTenantContext,
} from '../../../common/logging/request-context.js';
import { CreateProjectDto, ProjectResponseDto, UpdateProjectDto } from '../dto/project.dto.js';
import { ProjectsService } from '../services/projects.service.js';

@ApiTags('Projects')
@ApiBearerAuth('bearer')
@ApiHeader({ name: HEADERS.TENANT_ID, required: true, description: 'Active tenant ID hint' })
@EndpointClass('AUTHENTICATED')
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Get()
  @RequirePermissions(Permission.PROJECTS_READ)
  @ApiOperation({ summary: 'List projects in the verified tenant (paginated)' })
  @ApiOkResponse({ type: ProjectResponseDto, isArray: true })
  list(
    @CurrentTenant() tenant: VerifiedTenantContext,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResult<ProjectResponseDto>> {
    return this.projectsService.list(tenant.id, query);
  }

  @Get(':id')
  @RequirePermissions(Permission.PROJECTS_READ)
  @ApiOperation({ summary: 'Get a single project strictly within verified tenant scope' })
  @ApiOkResponse({ type: ProjectResponseDto })
  findOne(
    @CurrentTenant() tenant: VerifiedTenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<ProjectResponseDto> {
    return this.projectsService.findById(tenant.id, id);
  }

  @Post()
  @RequirePermissions(Permission.PROJECTS_WRITE)
  @ApiOperation({ summary: 'Create a project owned by the verified tenant' })
  @ApiCreatedResponse({ type: ProjectResponseDto })
  create(
    @CurrentTenant() tenant: VerifiedTenantContext,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateProjectDto,
  ): Promise<ProjectResponseDto> {
    return this.projectsService.create(tenant.id, user.id, dto);
  }

  @Patch(':id')
  @RequirePermissions(Permission.PROJECTS_WRITE)
  @ApiOperation({ summary: 'Update a project with tenant scope and optimistic locking' })
  @ApiOkResponse({ type: ProjectResponseDto })
  update(
    @CurrentTenant() tenant: VerifiedTenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateProjectDto,
  ): Promise<ProjectResponseDto> {
    return this.projectsService.update(tenant.id, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.PROJECTS_DELETE)
  @ApiOperation({ summary: 'Delete a project within verified tenant scope' })
  remove(
    @CurrentTenant() tenant: VerifiedTenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ deleted: true }> {
    return this.projectsService.remove(tenant.id, id);
  }
}
