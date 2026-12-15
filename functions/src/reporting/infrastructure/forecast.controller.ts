import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import {
  GetPeriodStatsUseCase,
  PeriodStatsResponse,
} from '../application/get-period-stats.use-case';
import {
  GetCashflowForecastUseCase,
  CashflowForecastResponse,
} from '../application/get-cashflow-forecast.use-case';
import {
  GetPeriodProjectionUseCase,
  PeriodProjectionPoint,
  PeriodProjectionResponse,
} from '../application/get-period-projection.use-case';

export class CashflowQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  @ApiProperty({
    required: false,
    minimum: 1,
    maximum: 365,
    default: 90,
    description: 'Forecast horizon in days',
  })
  days?: number;
}

class BudgetRemainingDetailLineDto {
  @ApiProperty() categoryId: string;
  @ApiProperty() name: string;
  @ApiProperty() remaining: string;
}

class PeriodStatsResponseDto implements PeriodStatsResponse {
  @ApiProperty() startBalance: string;
  @ApiProperty() realIncome: string;
  @ApiProperty() plannedIncome: string;
  @ApiProperty() realExpenses: string;
  @ApiProperty() plannedExpenses: string;
  @ApiProperty() plannedExpensesExTransfers: string;
  @ApiProperty() realBankBalance: string;
  @ApiProperty() upcomingBalance: string;
  @ApiProperty() forecastBalance: string;
  @ApiProperty() cardTotal: string;
  @ApiProperty() cardCount: number;
  @ApiProperty() billsTotal: string;
  @ApiProperty() reportsTotal: string;
  @ApiProperty() budgetRemaining: string;
  @ApiProperty() expectedIncome: string;
  @ApiProperty({ type: [BudgetRemainingDetailLineDto] })
  budgetRemainingDetail: BudgetRemainingDetailLineDto[];
}

class PeriodProjectionPointDto implements PeriodProjectionPoint {
  @ApiProperty() day: number;
  @ApiProperty() date: string;
  @ApiProperty({ type: String, nullable: true }) actual: string | null;
  @ApiProperty({ type: String, nullable: true }) projected: string | null;
  @ApiProperty({ type: String, nullable: true }) previous: string | null;
}

class PeriodProjectionCategoryDto {
  @ApiProperty({ type: String, nullable: true }) categoryId: string | null;
  @ApiProperty() amount: string;
}

/** `status` ≠ `ok` : seuls `status` et `previousPeriodId` sont renseignés. */
class PeriodProjectionResponseDto {
  @ApiProperty({ enum: ['ok', 'no_previous', 'no_end_date'] })
  status: 'ok' | 'no_previous' | 'no_end_date';
  @ApiProperty({ type: String, nullable: true })
  previousPeriodId: string | null;
  @ApiProperty({ type: [PeriodProjectionPointDto], required: false })
  points?: PeriodProjectionPointDto[];
  @ApiProperty({ required: false }) todayDay?: number;
  @ApiProperty({ required: false }) lastDay?: number;
  @ApiProperty({ required: false }) upcomingToday?: string;
  @ApiProperty({ required: false }) finalBalance?: string;
  @ApiProperty({ type: [PeriodProjectionCategoryDto], required: false })
  byCategory?: PeriodProjectionCategoryDto[];
}

@ApiTags('reporting')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller(':accountId')
export class ReportingForecastController {
  constructor(
    private readonly getPeriodStatsUseCase: GetPeriodStatsUseCase,
    private readonly getPeriodProjectionUseCase: GetPeriodProjectionUseCase,
    private readonly getCashflowForecastUseCase: GetCashflowForecastUseCase,
  ) {}

  @Get('periods/:periodId/reporting/stats')
  @ApiOperation({ summary: 'Get financial stats for a specific period' })
  @ApiResponse({ status: 200, type: PeriodStatsResponseDto })
  async getStats(
    @Param('accountId') accountId: string,
    @Param('periodId') periodId: string,
  ): Promise<PeriodStatsResponseDto> {
    return this.getPeriodStatsUseCase.execute(accountId, periodId);
  }

  @Get('periods/:periodId/reporting/projection')
  @ApiOperation({
    summary:
      'End-of-period balance projection: actual, projected and previous period curves',
  })
  @ApiResponse({ status: 200, type: PeriodProjectionResponseDto })
  async getPeriodProjection(
    @Param('accountId') accountId: string,
    @Param('periodId') periodId: string,
  ): Promise<PeriodProjectionResponse> {
    return this.getPeriodProjectionUseCase.execute(accountId, periodId);
  }

  @Get('reporting/cashflow')
  @ApiOperation({
    summary: 'Get cashflow forecast based on recurring transactions',
  })
  async getCashflow(
    @Param('accountId') accountId: string,
    @Query() query: CashflowQueryDto,
  ): Promise<CashflowForecastResponse> {
    return this.getCashflowForecastUseCase.execute(accountId, query.days);
  }
}
