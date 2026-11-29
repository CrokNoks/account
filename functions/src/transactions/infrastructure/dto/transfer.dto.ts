import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsUUID, MaxLength, Matches } from 'class-validator';
import { IsCents } from '../../../shared/infrastructure/is-cents.decorator';
import { IsCalendarDate } from '../../../shared/infrastructure/is-calendar-date.decorator';
import { MAX_TRANSACTION_DESCRIPTION } from './transaction.dto';

export class CreateTransferDto {
  @IsUUID()
  @ApiProperty({ description: 'Destination Account ID' })
  destinationAccountId: string;

  @IsCalendarDate()
  @ApiProperty({ description: 'Transfer date' })
  date: string;

  @IsString()
  @ApiProperty({ description: 'Description' })
  @MaxLength(MAX_TRANSACTION_DESCRIPTION)
  @Matches(/\S/, { message: 'Description is required' })
  description: string;

  @IsCents()
  @ApiProperty({ description: 'Amount in cents (must be positive)' })
  amount: string;
}
