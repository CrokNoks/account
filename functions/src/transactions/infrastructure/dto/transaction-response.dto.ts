import { ApiProperty } from '@nestjs/swagger';
import type { PeriodSwitchInfo } from '../../../periods/application/apply-period-switch.service';

export class PeriodSwitchDto {
  @ApiProperty({ description: 'Période clôturée' })
  closed: { id: string; startDate: string; endDate: string };

  @ApiProperty({ description: 'Période ouverte' })
  opened: { id: string; startDate: string; endDate: string };

  @ApiProperty({ description: 'Nombre de bascules (import : plusieurs)' })
  count: number;

  @ApiProperty({
    description: 'La transaction a pris la date du jour en sortant du pending',
  })
  dateChanged: boolean;

  @ApiProperty({
    required: false,
    description:
      'Import : `pending` récurrentes supprimées car leur équivalent est importé',
  })
  removedPending?: number;

  @ApiProperty({
    required: false,
    description:
      'Import : récurrentes encore `pending` datées dans la période close',
  })
  remainingPending?: number;
}

export class TransactionResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  accountId: string;

  @ApiProperty({ nullable: true })
  categoryId: string | null;

  @ApiProperty()
  date: string;

  @ApiProperty()
  description: string;

  @ApiProperty()
  amount: string;

  @ApiProperty()
  reconciled: boolean;

  @ApiProperty()
  pending: boolean;

  @ApiProperty({ nullable: true })
  notes: string | null;

  @ApiProperty()
  metadata: Record<string, any>;

  @ApiProperty({ type: [String] })
  tagIds: string[];

  @ApiProperty()
  createdAt: string;

  @ApiProperty()
  updatedAt: string;

  @ApiProperty({
    type: PeriodSwitchDto,
    required: false,
    description:
      'Présent seulement si cette requête a clos la période active et en a ouvert une',
  })
  periodSwitch?: PeriodSwitchInfo;
}

export class PaginatedTransactionsResponseDto {
  @ApiProperty({ type: [TransactionResponseDto] })
  data: TransactionResponseDto[];

  @ApiProperty()
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}
