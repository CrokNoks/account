import { ApiProperty, OmitType, PartialType } from '@nestjs/swagger';
import {
  IsString,
  IsOptional,
  IsBoolean,
  IsObject,
  IsArray,
  IsUUID,
  MaxLength,
  Matches,
} from 'class-validator';
import { IsOptionalNotNull } from '../../../shared/infrastructure/is-optional-not-null.decorator';
import { IgnoredLegacyField } from '../../../accounts/infrastructure/ignored-legacy-field.decorator';
import { IsCents } from '../../../shared/infrastructure/is-cents.decorator';
import { IsCalendarDate } from '../../../shared/infrastructure/is-calendar-date.decorator';

// Une seule limite pour toute description de transaction (saisie, import, virement, prédiction).
// Colonne `transactions.description` : text, sans plafond en base ; 1000 couvre les libellés
// bancaires multi-lignes (jusqu'à ~350 caractères constatés) avec de la marge.
export const MAX_TRANSACTION_DESCRIPTION = 1000;

// Commentaire (`notes`) : un mot court, 200 caractères. Posée sur l'API (colonne `text` sans plafond) ;
// un commentaire plus ancien et plus long reste lisible mais doit être raccourci pour être réenregistré.
export const MAX_TRANSACTION_NOTES = 200;

export class CreateTransactionDto {
  @IsOptional()
  @IsString()
  @ApiProperty({ description: 'Account ID', required: false })
  accountId?: string;

  @IsOptional()
  @IsUUID()
  @ApiProperty({ description: 'Category ID', required: false, nullable: true })
  categoryId: string | null;

  // Retiré (la période se déduit des dates) mais encore envoyé par un front en cache : accepté puis ignoré.
  @IgnoredLegacyField() periodId?: unknown;

  @IsCalendarDate()
  @ApiProperty({ description: 'Transaction date' })
  date: string;

  @IsString()
  @ApiProperty({ description: 'Description' })
  @MaxLength(MAX_TRANSACTION_DESCRIPTION)
  @Matches(/\S/, { message: 'Description is required' })
  description: string;

  @IsCents()
  @ApiProperty({ description: 'Amount in cents' })
  amount: string;

  @IsOptionalNotNull()
  @IsBoolean()
  @ApiProperty({ description: 'Reconciled status', required: false })
  reconciled?: boolean;

  @IsOptionalNotNull()
  @IsBoolean()
  @ApiProperty({ description: 'Pending status', required: false })
  pending?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_TRANSACTION_NOTES)
  @ApiProperty({ description: 'Notes', required: false })
  notes?: string;

  @IsOptionalNotNull()
  @IsObject()
  @ApiProperty({ description: 'Additional metadata', required: false })
  metadata?: Record<string, any>;

  @IsOptionalNotNull()
  @IsArray()
  @IsUUID(undefined, { each: true })
  @ApiProperty({
    description: 'Tag IDs associated with the transaction',
    required: false,
    type: [String],
  })
  tagIds?: string[];

  // Récurrente réglée par la transaction : le serveur pose le lien et l'échéance d'origine.
  // Création : absent ou null = aucun rattachement. Modification : absent = inchangé, null = détacher.
  @IsOptional()
  @IsUUID()
  @ApiProperty({
    description:
      'Recurring transaction settled by this transaction (null on update: detach)',
    required: false,
    nullable: true,
  })
  recurringId?: string | null;
}

// accountId vient de l'URL, jamais du body.
export class CreateTransactionBodyDto extends OmitType(CreateTransactionDto, [
  'accountId',
] as const) {}

export class UpdateTransactionDto extends PartialType(
  CreateTransactionBodyDto,
) {}

/** Champs de la modification qui n'acceptent pas `null` (400) ; `null` n'a de sens que pour catégorie et notes. */
export const NON_NULLABLE_UPDATE_FIELDS = [
  'date',
  'amount',
  'description',
  'reconciled',
  'pending',
  'metadata',
  'tagIds',
] as const;
