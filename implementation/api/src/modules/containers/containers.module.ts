import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApiKey } from '../storage/entities/api-key.entity';
import { Application } from '../storage/entities/application.entity';
import { AuditLog } from '../storage/entities/audit-log.entity';
import { RedisModule } from '../redis/redis.module';
import { ApiKeyGuard } from '../ingestion/guards/api-key.guard';
import { ContainersController } from './containers.controller';
import { ContainersService } from './containers.service';

@Module({
  imports: [TypeOrmModule.forFeature([Application, ApiKey, AuditLog]), RedisModule],
  controllers: [ContainersController],
  providers: [ContainersService, ApiKeyGuard],
})
export class ContainersModule {}
