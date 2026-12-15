import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { CategoriesModule } from '../categories/categories.module';
import { PeriodsModule } from '../periods/periods.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { BudgetsModule } from '../budgets/budgets.module';
import { RecurringModule } from '../recurring/recurring.module';
import { TagsModule } from '../tags/tags.module';
import { GetPeriodStatsUseCase } from './application/get-period-stats.use-case';
import { GetBudgetBreakdownUseCase } from './application/get-budget-breakdown.use-case';
import { GetEvolutionUseCase } from './application/get-evolution.use-case';
import { GetPeriodComparisonUseCase } from './application/get-period-comparison.use-case';
import { GetCashflowForecastUseCase } from './application/get-cashflow-forecast.use-case';
import { GetTagDetailsUseCase } from './application/get-tag-details.use-case';
import { GetCalendarDataUseCase } from './application/get-calendar-data.use-case';
import { GetAnomaliesUseCase } from './application/get-anomalies.use-case';
import { IgnoreAnomalyUseCase } from './application/ignore-anomaly.use-case';
import { GetUndeclaredSubscriptionsUseCase } from './application/get-undeclared-subscriptions.use-case';
import { IgnoreSubscriptionUseCase } from './application/ignore-subscription.use-case';
import { GetOverrunsByPeriodUseCase } from './application/get-overruns-by-period.use-case';
import { GetCategoryOverrunsChartUseCase } from './application/get-category-overruns-chart.use-case';
import { GetSpendingPaceUseCase } from './application/get-spending-pace.use-case';
import { GetPeriodProjectionUseCase } from './application/get-period-projection.use-case';
import { SimulatePeriodForecastUseCase } from './application/simulate-period-forecast.use-case';
import { SimulateWhatIfCurveUseCase } from './application/simulate-what-if-curve.use-case';
import { SimulateWhatIfNextPeriodUseCase } from './application/simulate-what-if-next-period.use-case';
import { AccountReferencesModule } from '../account-references/account-references.module';
import { IgnoredAnomalyRepository } from './domain/ignored-anomaly.repository.interface';
import { SupabaseIgnoredAnomalyRepository } from './infrastructure/supabase-ignored-anomaly.repository';
import { SupabaseModule } from '../supabase/supabase.module';
import { ReportingForecastController } from './infrastructure/forecast.controller';
import { ReportingWhatIfController } from './infrastructure/what-if.controller';
import { ReportingAlertsController } from './infrastructure/alerts.controller';
import { ReportingChartsController } from './infrastructure/charts.controller';

@Module({
  imports: [
    AccountsModule,
    CategoriesModule,
    PeriodsModule,
    TransactionsModule,
    BudgetsModule,
    RecurringModule,
    TagsModule,
    AccountReferencesModule,
    SupabaseModule,
  ],
  controllers: [
    ReportingForecastController,
    ReportingWhatIfController,
    ReportingAlertsController,
    ReportingChartsController,
  ],
  providers: [
    {
      provide: IgnoredAnomalyRepository,
      useClass: SupabaseIgnoredAnomalyRepository,
    },
    GetPeriodStatsUseCase,
    GetBudgetBreakdownUseCase,
    GetEvolutionUseCase,
    GetPeriodComparisonUseCase,
    GetCashflowForecastUseCase,
    GetTagDetailsUseCase,
    GetCalendarDataUseCase,
    GetAnomaliesUseCase,
    IgnoreAnomalyUseCase,
    GetUndeclaredSubscriptionsUseCase,
    IgnoreSubscriptionUseCase,
    GetOverrunsByPeriodUseCase,
    GetCategoryOverrunsChartUseCase,
    GetSpendingPaceUseCase,
    GetPeriodProjectionUseCase,
    SimulatePeriodForecastUseCase,
    SimulateWhatIfCurveUseCase,
    SimulateWhatIfNextPeriodUseCase,
  ],
})
export class ReportingModule {}
