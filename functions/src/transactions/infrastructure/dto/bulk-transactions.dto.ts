import { ApiProperty } from '@nestjs/swagger';
import {
  IsOptional,
  IsBoolean,
  IsObject,
  IsArray,
  ValidateNested,
  IsUUID,
  IsInt,
  Min,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsOptionalNotNull } from '../../../shared/infrastructure/is-optional-not-null.decorator';
import type { PeriodSwitchInfo } from '../../../periods/application/apply-period-switch.service';
import { CreateTransactionDto } from './transaction.dto';
import { PeriodSwitchDto } from './transaction-response.dto';

/** Comptage de l'écran d'import (mesure seulement : journalisé, sans effet sur l'écriture). */
export class ImportStatsDto {
  @IsInt()
  @Min(0)
  @Max(100000)
  @ApiProperty({ description: 'Lines unchecked by default (already present)' })
  excluded: number;

  @IsInt()
  @Min(0)
  @Max(100000)
  @ApiProperty({ description: 'Unchecked lines checked again and sent' })
  rechecked: number;

  @IsInt()
  @Min(0)
  @Max(100000)
  @ApiProperty({ description: 'Lines flagged as close to an existing one' })
  closeFlagged: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  @ApiProperty({
    required: false,
    description: 'Lines set aside thanks to an unreconciled voice entry',
  })
  voiceMatched?: number;
}

export class BulkCreateTransactionsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateTransactionDto)
  @ApiProperty({ type: [CreateTransactionDto] })
  transactions: CreateTransactionDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => ImportStatsDto)
  @ApiProperty({ type: ImportStatsDto, required: false })
  importStats?: ImportStatsDto;
}

export class BulkUpdateTransactionsDataDto {
  @IsOptional()
  @IsUUID()
  @ApiProperty({ required: false, nullable: true })
  categoryId?: string | null;

  @IsOptionalNotNull()
  @IsArray()
  @IsUUID(undefined, { each: true })
  @ApiProperty({ required: false, type: [String] })
  tagIds?: string[];

  @IsOptionalNotNull()
  @IsBoolean()
  @ApiProperty({ required: false })
  reconciled?: boolean;

  @IsOptionalNotNull()
  @IsBoolean()
  @ApiProperty({ required: false })
  pending?: boolean;
}

export class BulkUpdateTransactionsDto {
  @IsArray()
  @IsUUID(undefined, { each: true })
  @ApiProperty({ type: [String] })
  ids: string[];

  @IsObject()
  @ValidateNested()
  @Type(() => BulkUpdateTransactionsDataDto)
  @ApiProperty({ type: BulkUpdateTransactionsDataDto })
  data: BulkUpdateTransactionsDataDto;
}

export class BulkDeleteTransactionsDto {
  @IsArray()
  @IsUUID(undefined, { each: true })
  @ApiProperty({ type: [String] })
  ids: string[];
}

export class BulkUpdateResponseDto {
  @ApiProperty({ type: PeriodSwitchDto, required: false })
  periodSwitch?: PeriodSwitchInfo;
}
