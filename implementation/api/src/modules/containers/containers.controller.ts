import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiKeyGuard } from '../ingestion/guards/api-key.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { ContainersService } from './containers.service';
import { HealthUrlDto } from './dto/health-url.dto';
import { ContainerSnapshotDto } from './dto/container-snapshot.dto';

@ApiTags('Containers')
@ApiBearerAuth()
@Controller()
export class ContainersController {
  constructor(private readonly containers: ContainersService) {}

  @Post('ingest/containers')
  @UseGuards(ApiKeyGuard)
  @ApiOperation({ summary: 'Push the state of every container on a machine (sent by Pulse)' })
  ingest(@Body() dto: ContainerSnapshotDto, @Req() req: any) {
    return this.containers.ingest(req.application, dto.containers);
  }

  @Get('fleet')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'operator', 'viewer')
  @ApiOperation({ summary: 'Machines, containers and sites with uptime and current usage' })
  fleet(@CurrentUser() user: any) {
    return this.containers.overview(user.orgId);
  }

  @Patch('fleet/:id/health-url')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin', 'operator')
  @ApiOperation({ summary: 'Set or clear the address used as a service health check' })
  setHealthUrl(@Param('id', ParseUUIDPipe) id: string, @Body() dto: HealthUrlDto, @CurrentUser() user: any) {
    return this.containers.setHealthUrl(id, user.orgId, dto.url);
  }
}
