import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum } from 'class-validator';
import { Provider } from '../providers';

export class UploadSettlementDto {
  @ApiProperty({ enum: Provider, example: Provider.PAYSTACK })
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toUpperCase() : value)
  @IsEnum(Provider)
  provider!: Provider;
}
