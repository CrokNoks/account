import { Module, forwardRef } from '@nestjs/common';
import { SupabaseModule } from '../supabase/supabase.module';
import { TransactionRepository } from './domain/transaction.repository.interface';
import { SupabaseTransactionRepository } from './infrastructure/supabase-transaction.repository';
import { GetTransactionsByAccountUseCase } from './application/get-transactions-by-account.use-case';
import { CreateTransactionUseCase } from './application/create-transaction.use-case';
import { UpdateTransactionUseCase } from './application/update-transaction.use-case';
import { PredictCategoryUseCase } from './application/predict-category.use-case';
import { AnalyzeSpokenExpenseUseCase } from './application/analyze-spoken-expense.use-case';
import { BulkCreateTransactionsUseCase } from './application/bulk-create-transactions.use-case';
import { BulkUpdateTransactionsUseCase } from './application/bulk-update-transactions.use-case';
import { BulkDeleteTransactionsUseCase } from './application/bulk-delete-transactions.use-case';
import { CreateTransferUseCase } from './application/create-transfer.use-case';
import { UpdateTransferUseCase } from './application/update-transfer.use-case';
import { TransferWriteAccessService } from './application/transfer-write-access.service';
import { RecurringAttachmentService } from './application/recurring-attachment.service';
import { RecurringModule } from '../recurring/recurring.module';
import { TransactionsController } from './infrastructure/transactions.controller';
import { AccountReferencesModule } from '../account-references/account-references.module';
import { CategoriesModule } from '../categories/categories.module';
import { AccountsModule } from '../accounts/accounts.module';
import { PeriodsModule } from '../periods/periods.module';
import { SmartRulesModule } from '../smart-rules/smart-rules.module';

@Module({
  imports: [
    SupabaseModule,
    forwardRef(() => PeriodsModule),
    SmartRulesModule,
    AccountsModule,
    CategoriesModule,
    AccountReferencesModule,
    RecurringModule,
  ],
  controllers: [TransactionsController],
  providers: [
    {
      provide: TransactionRepository,
      useClass: SupabaseTransactionRepository,
    },
    GetTransactionsByAccountUseCase,
    CreateTransactionUseCase,
    UpdateTransactionUseCase,
    PredictCategoryUseCase,
    AnalyzeSpokenExpenseUseCase,
    BulkCreateTransactionsUseCase,
    BulkUpdateTransactionsUseCase,
    BulkDeleteTransactionsUseCase,
    CreateTransferUseCase,
    UpdateTransferUseCase,
    TransferWriteAccessService,
    RecurringAttachmentService,
  ],
  exports: [
    TransactionRepository,
    GetTransactionsByAccountUseCase,
    CreateTransactionUseCase,
    PredictCategoryUseCase,
    BulkCreateTransactionsUseCase,
    BulkUpdateTransactionsUseCase,
    BulkDeleteTransactionsUseCase,
    CreateTransferUseCase,
  ],
})
export class TransactionsModule {}
