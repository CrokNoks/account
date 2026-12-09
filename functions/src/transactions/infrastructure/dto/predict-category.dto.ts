import { ApiProperty } from '@nestjs/swagger';
import { IsArray, ArrayMaxSize, IsString, MaxLength } from 'class-validator';
import { MAX_TRANSACTION_DESCRIPTION } from './transaction.dto';

export class PredictionResponseDto {
  @ApiProperty({ nullable: true })
  categoryId: string | null;
}

export const MAX_PREDICTIONS_PER_REQUEST = 1000;

export class PredictCategoriesDto {
  @ApiProperty({ type: [String], maxItems: MAX_PREDICTIONS_PER_REQUEST })
  @IsArray()
  @ArrayMaxSize(MAX_PREDICTIONS_PER_REQUEST)
  @IsString({ each: true })
  @MaxLength(MAX_TRANSACTION_DESCRIPTION, { each: true })
  descriptions: string[];
}

export class PredictCategoriesResponseDto {
  @ApiProperty({ type: [PredictionResponseDto] })
  predictions: PredictionResponseDto[];
}

export const MAX_SPOKEN_PHRASE = 300;

export class AnalyzeSpokenDto {
  @ApiProperty({ maxLength: MAX_SPOKEN_PHRASE })
  @IsString()
  @MaxLength(MAX_SPOKEN_PHRASE)
  phrase: string;
}

export class AnalyzeSpokenResponseDto {
  @ApiProperty({ enum: ['ok', 'refused'] })
  status: 'ok' | 'refused';

  @ApiProperty({ required: false, description: 'Centimes entiers, positif' })
  amountCents?: number;

  @ApiProperty({ required: false })
  label?: string;

  @ApiProperty({ required: false, nullable: true })
  accountId?: string | null;

  @ApiProperty({ required: false, type: [String] })
  accountCandidates?: string[];

  @ApiProperty({ required: false, nullable: true })
  categoryId?: string | null;

  @ApiProperty({ required: false })
  reason?: string;
}
