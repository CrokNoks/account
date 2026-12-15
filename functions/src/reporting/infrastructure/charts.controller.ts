import {
  Controller,
  Get,
  Logger,
  Param,
  Query,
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
import { IsInt, IsUUID, Max, Min } from 'class-validator';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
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
  GetSpendingPaceUseCase,
  SpendingPacePoint,
  SpendingPaceResponse,
} from '../application/get-spending-pace.use-case';
import { PeriodQueryDto } from './period-query.dto';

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
export class ReportingChartsController {
  private readonly logger = new Logger(ReportingChartsController.name);

  constructor(
    private readonly getBudgetBreakdownUseCase: GetBudgetBreakdownUseCase,
    private readonly getSpendingPaceUseCase: GetSpendingPaceUseCase,
    private readonly getPeriodComparisonUseCase: GetPeriodComparisonUseCase,
    private readonly getEvolutionUseCase: GetEvolutionUseCase,
    private readonly getTagDetailsUseCase: GetTagDetailsUseCase,
    private readonly getCalendarDataUseCase: GetCalendarDataUseCase,
  ) {}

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
}
