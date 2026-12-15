import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { IsCents } from '../is-cents.decorator';

export class BudgetInitDto {
  @IsUUID()
  @ApiProperty()
  categoryId: string;

  @IsCents()
  @ApiProperty({
    description: 'Amount allocated in cents (stringified BigInt)',
  })
  amountAllocated: string;
}
