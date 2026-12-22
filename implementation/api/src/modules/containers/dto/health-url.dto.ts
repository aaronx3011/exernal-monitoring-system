import { IsUrl, MaxLength, ValidateIf } from 'class-validator';

export class HealthUrlDto {
  /** null goes back to Docker's own health check. */
  @ValidateIf((o) => o.url !== null)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(2048)
  url!: string | null;
}
