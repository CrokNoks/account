import {
  Body,
  Controller,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsOptional, IsUUID, ValidateNested } from 'class-validator';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { BudgetInitDto } from '../../shared/infrastructure/dto/budget-init.dto';
import { IsCents } from '../../shared/infrastructure/is-cents.decorator';
import { parseCents } from '../../shared/domain/cents';
import {
  SimulatePeriodForecastUseCase,
  PeriodForecastSimulationResponse,
} from '../application/simulate-period-forecast.use-case';
import {
  SimulateWhatIfCurveUseCase,
  WhatIfCurveResponse,
} from '../application/simulate-what-if-curve.use-case';
import {
  SimulateWhatIfNextPeriodUseCase,
  WhatIfNextResponse,
} from '../application/simulate-what-if-next-period.use-case';

export class SimulateForecastDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BudgetInitDto)
  @ApiProperty({
    type: [BudgetInitDto],
    description:
      'Liste complète des budgets saisis : une catégorie absente = sans budget',
  })
  budgets: BudgetInitDto[];
}

export class WhatIfCurveDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BudgetInitDto)
  @ApiProperty({
    type: [BudgetInitDto],
    required: false,
    description:
      'Liste complète des budgets simulés ; absente = seule la courbe enregistrée',
  })
  budgets?: BudgetInitDto[];
}

export class WhatIfNextBudgetDto {
  @IsUUID()
  @ApiProperty()
  categoryId: string;

  @IsCents()
  @ApiProperty({ description: 'Montant en centimes (texte), signe conservé' })
  amount: string;
}

export class WhatIfNextDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WhatIfNextBudgetDto)
  @ApiProperty({
    type: [WhatIfNextBudgetDto],
    required: false,
    nullable: true,
    description:
      'Budgets simulés de l’active ; absent ou null = enregistrés, [] = aucun budget',
  })
  activeBudgets?: WhatIfNextBudgetDto[] | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WhatIfNextBudgetDto)
  @ApiProperty({
    type: [WhatIfNextBudgetDto],
    required: false,
    nullable: true,
    description:
      'Budgets simulés de la suivante ; absent ou null = montants par défaut, [] = aucun budget',
  })
  nextBudgets?: WhatIfNextBudgetDto[] | null;
}

class WhatIfCurvePointDto {
  @ApiProperty() date: string;
  @ApiProperty() balance: string;
}

class WhatIfCurveLineDto {
  @ApiProperty({ type: [WhatIfCurvePointDto] }) points: WhatIfCurvePointDto[];
  @ApiProperty({ type: WhatIfCurvePointDto }) lowest: WhatIfCurvePointDto;
}

class WhatIfCurveResponseDto implements WhatIfCurveResponse {
  @ApiProperty({ enum: ['ok', 'no_end_date', 'no_previous'] })
  status: 'ok' | 'no_end_date' | 'no_previous';
  @ApiProperty({ type: WhatIfCurveLineDto, required: false })
  saved?: WhatIfCurveLineDto;
  @ApiProperty({ type: WhatIfCurveLineDto, required: false, nullable: true })
  simulated?: WhatIfCurveLineDto | null;
}

class WhatIfNextLineDto extends WhatIfCurveLineDto {
  @ApiProperty() startBalance: string;
  @ApiProperty() forecastBalance: string;
}

class WhatIfNextDefaultDto {
  @ApiProperty() categoryId: string;
  @ApiProperty() amount: string;
}

class WhatIfNextResponseDto implements WhatIfNextResponse {
  @ApiProperty({ enum: ['ok', 'no_end_date', 'no_previous'] })
  status: 'ok' | 'no_end_date' | 'no_previous';
  @ApiProperty({ required: false }) startDate?: string;
  @ApiProperty({ required: false }) endDate?: string;
  @ApiProperty({ type: [WhatIfNextDefaultDto], required: false })
  defaults?: WhatIfNextDefaultDto[];
  @ApiProperty({ type: WhatIfNextLineDto, required: false })
  saved?: WhatIfNextLineDto;
  @ApiProperty({ type: WhatIfNextLineDto, required: false, nullable: true })
  simulated?: WhatIfNextLineDto | null;
}

class PeriodForecastSimulationResponseDto implements PeriodForecastSimulationResponse {
  @ApiProperty() forecastBalance: string;
  @ApiProperty() savedForecastBalance: string;
  @ApiProperty() delta: string;
  @ApiProperty() incomeEffect: string;
  @ApiProperty() expensesEffect: string;
  @ApiProperty() plannedIncome: string;
  @ApiProperty() plannedExpenses: string;
  @ApiProperty() realIncome: string;
  @ApiProperty() realExpenses: string;
}

@ApiTags('reporting')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller(':accountId')
export class ReportingWhatIfController {
  constructor(
    private readonly simulatePeriodForecastUseCase: SimulatePeriodForecastUseCase,
    private readonly simulateWhatIfCurveUseCase: SimulateWhatIfCurveUseCase,
    private readonly simulateWhatIfNextPeriodUseCase: SimulateWhatIfNextPeriodUseCase,
  ) {}

  @Post('periods/:periodId/reporting/forecast-simulation')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Simulate the period forecast with a full list of budgets (read only, nothing is saved)',
  })
  @ApiResponse({ status: 200, type: PeriodForecastSimulationResponseDto })
  async simulateForecast(
    @Param('accountId') accountId: string,
    @Param('periodId') periodId: string,
    @Body() dto: SimulateForecastDto,
  ): Promise<PeriodForecastSimulationResponseDto> {
    return this.simulatePeriodForecastUseCase.execute({
      accountId,
      periodId,
      budgets: dto.budgets.map((b) => ({
        categoryId: b.categoryId,
        amount: parseCents(b.amountAllocated),
      })),
    });
  }

  @Post('periods/:periodId/reporting/what-if-curve')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Day-by-day À venir balance with saved budgets and, if given, simulated budgets (read only)',
  })
  @ApiResponse({ status: 200, type: WhatIfCurveResponseDto })
  async getWhatIfCurve(
    @Param('accountId') accountId: string,
    @Param('periodId') periodId: string,
    @Body() dto: WhatIfCurveDto,
  ): Promise<WhatIfCurveResponseDto> {
    return this.simulateWhatIfCurveUseCase.execute({
      accountId,
      periodId,
      budgets: dto.budgets
        ? dto.budgets.map((b) => ({
            categoryId: b.categoryId,
            amount: parseCents(b.amountAllocated),
          }))
        : null,
    });
  }

  @Post('periods/:periodId/reporting/what-if-next')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Simulated next period chained on the active one: start = simulated forecast of the active, day-by-day curve (read only)',
  })
  @ApiResponse({ status: 200, type: WhatIfNextResponseDto })
  async getWhatIfNext(
    @Param('accountId') accountId: string,
    @Param('periodId') periodId: string,
    @Body() dto: WhatIfNextDto,
  ): Promise<WhatIfNextResponseDto> {
    const toBudgets = (list?: WhatIfNextBudgetDto[] | null) =>
      list
        ? list.map((b) => ({
            categoryId: b.categoryId,
            amount: parseCents(b.amount),
          }))
        : null;
    return this.simulateWhatIfNextPeriodUseCase.execute({
      accountId,
      periodId,
      activeBudgets: toBudgets(dto.activeBudgets),
      nextBudgets: toBudgets(dto.nextBudgets),
    });
  }
}
