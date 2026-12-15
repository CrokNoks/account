import {
  Body,
  Controller,
  Get,
  Param,
  Post,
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
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { IsCents } from '../../shared/infrastructure/is-cents.decorator';
import { parseCents } from '../../shared/domain/cents';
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
import { PeriodQueryDto } from './period-query.dto';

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

@ApiTags('reporting')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller(':accountId')
export class ReportingAlertsController {
  constructor(
    private readonly getAnomaliesUseCase: GetAnomaliesUseCase,
    private readonly ignoreAnomalyUseCase: IgnoreAnomalyUseCase,
    private readonly getUndeclaredSubscriptionsUseCase: GetUndeclaredSubscriptionsUseCase,
    private readonly ignoreSubscriptionUseCase: IgnoreSubscriptionUseCase,
    private readonly getOverrunsByPeriodUseCase: GetOverrunsByPeriodUseCase,
    private readonly getCategoryOverrunsChartUseCase: GetCategoryOverrunsChartUseCase,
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
