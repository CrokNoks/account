import {
  Controller,
  Get,
  Param,
  UseGuards,
  Query,
  Post,
  Body,
  Request,
  HttpCode,
  Logger,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiProperty,
} from '@nestjs/swagger';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import {
  GetPeriodStatsUseCase,
  PeriodStatsResponse,
} from '../application/get-period-stats.use-case';
import {
  GetBudgetBreakdownUseCase,
  BudgetBreakdownResponse,
  BudgetCategoryBreakdown,
} from '../application/get-budget-breakdown.use-case';
import {
  GetEvolutionUseCase,
  EvolutionDataPoint,
} from '../application/get-evolution.use-case';
import {
  GetPeriodComparisonUseCase,
  PeriodComparisonResponse,
} from '../application/get-period-comparison.use-case';
import {
  GetCashflowForecastUseCase,
  CashflowForecastResponse,
} from '../application/get-cashflow-forecast.use-case';
import {
  GetTagDetailsUseCase,
  TagSummary,
  TagDetails,
  TagCategoryBreakdown,
} from '../application/get-tag-details.use-case';
import {
  GetCalendarDataUseCase,
  CalendarEvent,
} from '../application/get-calendar-data.use-case';
import {
  GetAnomaliesUseCase,
  Anomaly,
} from '../application/get-anomalies.use-case';
import { IgnoreAnomalyUseCase } from '../application/ignore-anomaly.use-case';
import {
  GetUndeclaredSubscriptionsUseCase,
  UndeclaredSubscription,
} from '../application/get-undeclared-subscriptions.use-case';
import { IgnoreSubscriptionUseCase } from '../application/ignore-subscription.use-case';
import {
  GetOverrunsByPeriodUseCase,
  OverrunsByPeriodResponse,
} from '../application/get-overruns-by-period.use-case';
import {
  GetCategoryOverrunsChartUseCase,
  CategoryOverrunsChartResponse,
} from '../application/get-category-overruns-chart.use-case';
import {
  GetSpendingPaceUseCase,
  SpendingPacePoint,
  SpendingPaceResponse,
} from '../application/get-spending-pace.use-case';
import {
  GetPeriodProjectionUseCase,
  PeriodProjectionPoint,
  PeriodProjectionResponse,
} from '../application/get-period-projection.use-case';
import {
  SimulatePeriodForecastUseCase,
  PeriodForecastSimulationResponse,
} from '../application/simulate-period-forecast.use-case';
import {
  SimulateWhatIfCurveUseCase,
  WhatIfCurveResponse,
} from '../application/simulate-what-if-curve.use-case';
import { BudgetInitDto } from '../../periods/infrastructure/periods.controller';
import { parseCents } from '../../shared/domain/cents';
import {
  SimulateWhatIfNextPeriodUseCase,
  WhatIfNextResponse,
} from '../application/simulate-what-if-next-period.use-case';
import {
  IsArray,
  ValidateNested,
  ArrayMaxSize,
  IsString,
  IsIn,
  IsInt,
  IsOptional,
  Max,
  Min,
  IsUUID,
  MaxLength,
  Matches,
} from 'class-validator';
import { IsCents } from '../../shared/infrastructure/is-cents.decorator';
import { Type } from 'class-transformer';

export class PeriodQueryDto {
  @IsOptional()
  @IsUUID()
  @ApiProperty({ required: false, format: 'uuid' })
  periodId?: string;
}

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

export class CalendarQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1900)
  @Max(2100)
  @ApiProperty({ minimum: 1900, maximum: 2100 })
  year: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  @ApiProperty({ minimum: 1, maximum: 12 })
  month: number;
}

export class CompareWithQueryDto {
  @IsUUID()
  @ApiProperty({ format: 'uuid' })
  compareWith: string;
}

export class OverrunsChartQueryDto {
  @IsUUID()
  @ApiProperty({ format: 'uuid' })
  categoryId: string;

  @IsUUID()
  @ApiProperty({ format: 'uuid' })
  startPeriodId: string;

  @IsUUID()
  @ApiProperty({ format: 'uuid' })
  endPeriodId: string;
}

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

export class IgnoreAnomalyDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID(undefined, { each: true })
  @ApiProperty({ maxItems: 100 })
  transactionIds: string[];

  @IsString()
  @IsIn(['duplicate', 'outlier'])
  @ApiProperty({ enum: ['duplicate', 'outlier'] })
  type: 'duplicate' | 'outlier';
}

export class IgnoreSubscriptionDto {
  @IsString()
  @MaxLength(255)
  @Matches(/\S/, { message: 'Label is required' })
  @ApiProperty()
  normalizedLabel: string;

  @IsCents()
  @ApiProperty({ description: 'Amount in cents (sign ignored)' })
  amount: string;
}

class UndeclaredSubscriptionDto implements UndeclaredSubscription {
  @ApiProperty() normalizedLabel: string;
  @ApiProperty() label: string;
  @ApiProperty({ description: 'Amount in cents, sign of the last occurrence' })
  amount: string;
  @ApiProperty({ nullable: true }) categoryId: string | null;
  @ApiProperty() dayOfMonth: number;
  @ApiProperty() occurrences: number;
}

class AnomalyDto implements Anomaly {
  @ApiProperty() id: string;
  @ApiProperty({ enum: ['duplicate', 'outlier'] }) type:
    | 'duplicate'
    | 'outlier';
  @ApiProperty() title: string;
  @ApiProperty() description: string;
  @ApiProperty({ enum: ['medium', 'high'] }) severity: 'medium' | 'high';
  @ApiProperty() transactionIds: string[];
}

class CalendarEventDto implements CalendarEvent {
  @ApiProperty() id: string;
  @ApiProperty() date: string;
  @ApiProperty() description: string;
  @ApiProperty() amount: string;
  @ApiProperty({ enum: ['actual', 'recurring'] }) type: 'actual' | 'recurring';
  @ApiProperty({ nullable: true }) categoryId: string | null;
  @ApiProperty() pending: boolean;
}

class TagSummaryDto implements TagSummary {
  @ApiProperty() tagId: string;
  @ApiProperty() name: string;
  @ApiProperty() color: string;
  @ApiProperty() totalAmount: string;
  @ApiProperty() transactionCount: number;
}

class TagCategoryBreakdownDto implements TagCategoryBreakdown {
  @ApiProperty({ nullable: true }) categoryId: string | null;
  @ApiProperty() name: string;
  @ApiProperty() amount: string;
  @ApiProperty() percentage: number;
}

class TagRecentTransactionDto {
  @ApiProperty() id: string;
  @ApiProperty() description: string;
  @ApiProperty() date: string;
  @ApiProperty() amount: string;
}

class TagDetailsDto implements TagDetails {
  @ApiProperty({ type: TagSummaryDto })
  summary: TagSummaryDto;
  @ApiProperty({ type: [TagCategoryBreakdownDto] })
  categoryBreakdown: TagCategoryBreakdownDto[];
  @ApiProperty({ type: [TagRecentTransactionDto] })
  recentTransactions: TagRecentTransactionDto[];
}

class BudgetCategoryBreakdownDto implements BudgetCategoryBreakdown {
  @ApiProperty() categoryId: string;
  @ApiProperty() name: string;
  @ApiProperty() real: string;
  @ApiProperty() budget: string;
  @ApiProperty() remaining: string;
  @ApiProperty() percentage: number;
  @ApiProperty({ enum: ['outgoing', 'incoming'], required: false })
  direction?: 'outgoing' | 'incoming';
}

class BudgetBreakdownResponseDto implements BudgetBreakdownResponse {
  @ApiProperty({ type: [BudgetCategoryBreakdownDto] })
  income: BudgetCategoryBreakdownDto[];
  @ApiProperty({ type: [BudgetCategoryBreakdownDto] })
  expenses: BudgetCategoryBreakdownDto[];
  @ApiProperty({ type: [BudgetCategoryBreakdownDto] })
  savings: BudgetCategoryBreakdownDto[];
  @ApiProperty({ type: [BudgetCategoryBreakdownDto] })
  transfers: BudgetCategoryBreakdownDto[];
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

class SpendingPacePointDto implements SpendingPacePoint {
  @ApiProperty() day: number;
  @ApiProperty() date: string;
  @ApiProperty() cumulative: string;
  @ApiProperty({ type: String, nullable: true })
  previousCumulative: string | null;
}

class SpendingPaceResponseDto implements SpendingPaceResponse {
  @ApiProperty({ type: [SpendingPacePointDto] })
  points: SpendingPacePointDto[];
  @ApiProperty({ type: String, nullable: true })
  previousPeriodId: string | null;
  @ApiProperty({ type: String, nullable: true })
  gap: string | null;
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

class EvolutionDataPointDto implements EvolutionDataPoint {
  @ApiProperty() periodId: string;
  @ApiProperty() startDate: string;
  @ApiProperty() endDate: string;
  @ApiProperty() isActive: boolean;
  @ApiProperty() realIncome: string;
  @ApiProperty() realExpenses: string;
  @ApiProperty() forecastBalance: string;
  @ApiProperty() realBankBalance: string;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  categories: Record<string, string>;
}

@ApiTags('reporting')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller(':accountId')
export class ReportingController {
  private readonly logger = new Logger(ReportingController.name);

  constructor(
    private readonly getPeriodStatsUseCase: GetPeriodStatsUseCase,
    private readonly getBudgetBreakdownUseCase: GetBudgetBreakdownUseCase,
    private readonly getEvolutionUseCase: GetEvolutionUseCase,
    private readonly getPeriodComparisonUseCase: GetPeriodComparisonUseCase,
    private readonly getCashflowForecastUseCase: GetCashflowForecastUseCase,
    private readonly getTagDetailsUseCase: GetTagDetailsUseCase,
    private readonly getCalendarDataUseCase: GetCalendarDataUseCase,
    private readonly getAnomaliesUseCase: GetAnomaliesUseCase,
    private readonly ignoreAnomalyUseCase: IgnoreAnomalyUseCase,
    private readonly getUndeclaredSubscriptionsUseCase: GetUndeclaredSubscriptionsUseCase,
    private readonly ignoreSubscriptionUseCase: IgnoreSubscriptionUseCase,
    private readonly getOverrunsByPeriodUseCase: GetOverrunsByPeriodUseCase,
    private readonly getCategoryOverrunsChartUseCase: GetCategoryOverrunsChartUseCase,
    private readonly getSpendingPaceUseCase: GetSpendingPaceUseCase,
    private readonly getPeriodProjectionUseCase: GetPeriodProjectionUseCase,
    private readonly simulatePeriodForecastUseCase: SimulatePeriodForecastUseCase,
    private readonly simulateWhatIfCurveUseCase: SimulateWhatIfCurveUseCase,
    private readonly simulateWhatIfNextPeriodUseCase: SimulateWhatIfNextPeriodUseCase,
  ) {}

  @Get('reporting/overruns')
  @ApiOperation({
    summary: 'Category overruns for each closed period (latest first)',
  })
  async getOverruns(
    @Param('accountId') accountId: string,
  ): Promise<OverrunsByPeriodResponse> {
    return this.getOverrunsByPeriodUseCase.execute(accountId);
  }

  @Get('reporting/overruns-chart')
  @ApiOperation({
    summary: 'Budget and overrun of one category over closed periods P1..P2',
  })
  async getOverrunsChart(
    @Param('accountId') accountId: string,
    @Query() { categoryId, startPeriodId, endPeriodId }: OverrunsChartQueryDto,
  ): Promise<CategoryOverrunsChartResponse> {
    return this.getCategoryOverrunsChartUseCase.execute(
      accountId,
      categoryId,
      startPeriodId,
      endPeriodId,
    );
  }

  @Post('reporting/anomalies/ignore')
  @ApiOperation({ summary: 'Ignore specific anomalies for given transactions' })
  @ApiResponse({ status: 201 })
  async ignoreAnomaly(
    @Param('accountId') accountId: string,
    @Body() dto: IgnoreAnomalyDto,
  ): Promise<{ success: boolean }> {
    await this.ignoreAnomalyUseCase.execute(
      accountId,
      dto.transactionIds,
      dto.type,
    );
    return { success: true };
  }

  @Get('reporting/subscriptions')
  @ApiOperation({
    summary:
      'Series of expenses repeating monthly and not declared as recurring',
  })
  @ApiResponse({ status: 200, type: [UndeclaredSubscriptionDto] })
  async getSubscriptions(
    @Param('accountId') accountId: string,
  ): Promise<UndeclaredSubscriptionDto[]> {
    return this.getUndeclaredSubscriptionsUseCase.execute(accountId);
  }

  @Post('reporting/subscriptions/ignore')
  @ApiOperation({
    summary: 'Ignore a series of undeclared subscription for good',
  })
  @ApiResponse({ status: 201 })
  async ignoreSubscription(
    @Param('accountId') accountId: string,
    @Body() dto: IgnoreSubscriptionDto,
  ): Promise<{ success: boolean }> {
    await this.ignoreSubscriptionUseCase.execute(
      accountId,
      dto.normalizedLabel,
      parseCents(dto.amount),
    );
    return { success: true };
  }

  @Get('periods/:periodId/reporting/stats')
  @ApiOperation({ summary: 'Get financial stats for a specific period' })
  @ApiResponse({ status: 200, type: PeriodStatsResponseDto })
  async getStats(
    @Param('accountId') accountId: string,
    @Param('periodId') periodId: string,
  ): Promise<PeriodStatsResponseDto> {
    return this.getPeriodStatsUseCase.execute(accountId, periodId);
  }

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

  @Get('periods/:periodId/reporting/spending-pace')
  @ApiOperation({
    summary: 'Cumulative outflows per day, compared with the previous period',
  })
  @ApiResponse({ status: 200, type: SpendingPaceResponseDto })
  async getSpendingPace(
    @Param('accountId') accountId: string,
    @Param('periodId') periodId: string,
  ): Promise<SpendingPaceResponseDto> {
    return this.getSpendingPaceUseCase.execute(accountId, periodId);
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

  @Get('periods/:periodId/reporting/budget-breakdown')
  @ApiOperation({
    summary: 'Get budget consumption breakdown by category type',
  })
  @ApiResponse({ status: 200, type: BudgetBreakdownResponseDto })
  async getBudgetBreakdown(
    @Param('accountId') accountId: string,
    @Param('periodId') periodId: string,
  ): Promise<BudgetBreakdownResponseDto> {
    return this.getBudgetBreakdownUseCase.execute(accountId, periodId);
  }

  @Get('reporting/evolution')
  @ApiOperation({ summary: 'Get account balance evolution over periods' })
  @ApiResponse({ status: 200, type: [EvolutionDataPointDto] })
  async getEvolution(
    @Param('accountId') accountId: string,
  ): Promise<EvolutionDataPointDto[]> {
    const data = await this.getEvolutionUseCase.execute(accountId);
    this.logger.log(
      `[ReportingController] Evolution data points: ${data.length}`,
    );
    if (data.length > 0) {
      this.logger.log(
        `[ReportingController] Sample point categories keys: ${Object.keys(data[0].categories).join(', ')}`,
      );
    }
    return data;
  }

  @Get('periods/:periodId/reporting/comparison')
  @ApiOperation({ summary: 'Compare current period with another' })
  async getComparison(
    @Param('accountId') accountId: string,
    @Param('periodId') periodId: string,
    @Query() { compareWith: compareWithId }: CompareWithQueryDto,
  ): Promise<PeriodComparisonResponse> {
    return this.getPeriodComparisonUseCase.execute(
      accountId,
      compareWithId,
      periodId,
    );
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

  @Get('reporting/tags/:tagId')
  @ApiOperation({ summary: 'Get detailed stats for a specific tag' })
  @ApiResponse({ status: 200, type: TagDetailsDto })
  async getTagDetails(
    @Param('accountId') accountId: string,
    @Param('tagId') tagId: string,
    @Query() { periodId }: PeriodQueryDto,
  ): Promise<TagDetailsDto> {
    return this.getTagDetailsUseCase.execute(accountId, tagId, periodId);
  }

  @Get('reporting/calendar')
  @ApiOperation({ summary: 'Get financial calendar data for a specific month' })
  @ApiResponse({ status: 200, type: [CalendarEventDto] })
  async getCalendar(
    @Param('accountId') accountId: string,
    @Query() { year, month }: CalendarQueryDto,
  ): Promise<CalendarEventDto[]> {
    return this.getCalendarDataUseCase.execute(accountId, year, month);
  }

  @Get('reporting/anomalies')
  @ApiOperation({ summary: 'Detect transaction anomalies for a given period' })
  @ApiResponse({ status: 200, type: [AnomalyDto] })
  async getAnomalies(
    @Param('accountId') accountId: string,
    @Query() { periodId }: PeriodQueryDto,
  ): Promise<AnomalyDto[]> {
    return this.getAnomaliesUseCase.execute(accountId, periodId);
  }
}
