import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  IsOptional,
  IsBoolean,
  IsArray,
  IsUUID,
  MaxLength,
  IsInt,
  Min,
  Max,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { IsCents } from '../../../shared/infrastructure/is-cents.decorator';
import { IsCalendarDate } from '../../../shared/infrastructure/is-calendar-date.decorator';

export class FindTransactionsQueryDto {
  @IsOptional()
  @IsUUID()
  periodId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @Transform(({ value }): string[] | undefined => {
    if (!value) return undefined;
    if (Array.isArray(value)) return value as string[];
    if (typeof value === 'string') {
      return value.includes(',') ? value.split(',') : [value];
    }
    return [String(value)];
  })
  @IsArray()
  @IsUUID(undefined, { each: true })
  @ApiProperty({ required: false, type: [String] })
  tagIds?: string[];

  @IsOptional()
  @Transform(({ value }): string[] | undefined => {
    if (!value) return undefined;
    if (Array.isArray(value)) return value as string[];
    if (typeof value === 'string') {
      return value.includes(',') ? value.split(',') : [value];
    }
    return [String(value)];
  })
  @IsArray()
  @IsUUID(undefined, { each: true })
  @ApiProperty({ required: false, type: [String] })
  ids?: string[];

  @IsOptional()
  @IsCents()
  minAmount?: string;

  @IsOptional()
  @IsCents()
  maxAmount?: string;

  @IsOptional()
  @Transform(({ value }): boolean | string | undefined => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value as string | undefined;
  })
  @IsBoolean()
  reconciled?: boolean;

  @IsOptional()
  @Transform(({ value }): boolean | string | undefined => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value as string | undefined;
  })
  @IsBoolean()
  pending?: boolean;

  @IsOptional()
  @IsCalendarDate()
  startDate?: string;

  @IsOptional()
  @IsCalendarDate()
  endDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5000)
  limit?: number;
}
