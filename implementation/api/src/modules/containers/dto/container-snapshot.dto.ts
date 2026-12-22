import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsIn, IsNumber, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested,
} from 'class-validator';

export class ContainerDto {
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/)
  @MaxLength(200)
  name!: string;

  @IsString()
  @MaxLength(512)
  image!: string;

  @IsString()
  @MaxLength(32)
  state!: string;

  @IsIn(['healthy', 'unhealthy', 'starting', 'none'])
  health!: 'healthy' | 'unhealthy' | 'starting' | 'none';

  @IsString()
  @MaxLength(255)
  status_text!: string;

  /** Unix seconds */
  @IsNumber()
  created!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  cpu_percent?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  memory_mb?: number;
}

export class ContainerSnapshotDto {
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ContainerDto)
  containers!: ContainerDto[];
}
