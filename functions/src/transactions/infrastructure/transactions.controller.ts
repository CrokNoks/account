import { parseDateOnly } from '../../shared/domain/date-only';
import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  UseGuards,
  Delete,
  HttpCode,
  Query,
  Patch,
  Request,
  Inject,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import type { AuthenticatedRequest } from '../../auth/authenticated-request.interface';
import { ensureBelongsToAccount } from '../../shared/domain/account-ownership';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { GetTransactionsByAccountUseCase } from '../application/get-transactions-by-account.use-case';
import { CreateTransactionUseCase } from '../application/create-transaction.use-case';
import { UpdateTransactionUseCase } from '../application/update-transaction.use-case';
import { PredictCategoryUseCase } from '../application/predict-category.use-case';
import { BulkCreateTransactionsUseCase } from '../application/bulk-create-transactions.use-case';
import { BulkUpdateTransactionsUseCase } from '../application/bulk-update-transactions.use-case';
import { BulkDeleteTransactionsUseCase } from '../application/bulk-delete-transactions.use-case';
import { CreateTransferUseCase } from '../application/create-transfer.use-case';
import { rejectNullFields } from '../../shared/infrastructure/reject-null-fields';
import { PeriodRepository } from '../../periods/domain/period.repository.interface';
import { CategoryRepository } from '../../categories/domain/category.repository.interface';
import {
  toWindowPeriod,
  WindowPeriod,
} from '../../reporting/domain/period-window';
import { parseCents } from '../../shared/domain/cents';
import {
  UpdateTransactionDto,
  CreateTransactionBodyDto,
} from './dto/transaction.dto';
import { CreateTransferDto } from './dto/transfer.dto';
import {
  BulkCreateTransactionsDto,
  BulkUpdateTransactionsDto,
  BulkDeleteTransactionsDto,
  BulkUpdateResponseDto,
} from './dto/bulk-transactions.dto';
import {
  TransactionResponseDto,
  PaginatedTransactionsResponseDto,
} from './dto/transaction-response.dto';
import {
  PredictCategoriesDto,
  PredictCategoriesResponseDto,
  PredictionResponseDto,
} from './dto/predict-category.dto';
import { FindTransactionsQueryDto } from './dto/find-transactions-query.dto';
import { toTransactionResponse } from './transaction-response.mapper';

@ApiTags('transactions')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller(':accountId/transactions')
export class TransactionsController {
  constructor(
    private readonly getTransactionsByAccountUseCase: GetTransactionsByAccountUseCase,
    private readonly createTransactionUseCase: CreateTransactionUseCase,
    private readonly updateTransactionUseCase: UpdateTransactionUseCase,
    private readonly bulkCreateTransactionsUseCase: BulkCreateTransactionsUseCase,
    private readonly bulkUpdateTransactionsUseCase: BulkUpdateTransactionsUseCase,
    private readonly bulkDeleteTransactionsUseCase: BulkDeleteTransactionsUseCase,
    private readonly createTransferUseCase: CreateTransferUseCase,
    private readonly predictCategoryUseCase: PredictCategoryUseCase,
    @Inject(PeriodRepository)
    private readonly periodRepository: PeriodRepository,
    @Inject(CategoryRepository)
    private readonly categoryRepository: CategoryRepository,
  ) {}

  @Get('predict-category')
  @ApiOperation({
    summary: 'Predict category based on transaction description',
  })
  @ApiResponse({ status: 200, type: PredictionResponseDto })
  async predictCategory(
    @Param('accountId') accountId: string,
    @Query('description') description: string,
  ): Promise<PredictionResponseDto> {
    return this.predictCategoryUseCase.execute(accountId, description);
  }

  @Post('predict-categories')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Predict categories for several descriptions (same result as predict-category, history read once)',
  })
  @ApiResponse({ status: 200, type: PredictCategoriesResponseDto })
  async predictCategories(
    @Param('accountId') accountId: string,
    @Body() dto: PredictCategoriesDto,
  ): Promise<PredictCategoriesResponseDto> {
    return {
      predictions: await this.predictCategoryUseCase.executeMany(
        accountId,
        dto.descriptions,
      ),
    };
  }

  @Get()
  @ApiOperation({
    summary:
      'Get all transactions for this account, optionally filtered by period',
  })
  @ApiResponse({ status: 200, type: PaginatedTransactionsResponseDto })
  async findAll(
    @Param('accountId') accountId: string,
    @Query() query: FindTransactionsQueryDto,
  ): Promise<PaginatedTransactionsResponseDto> {
    const startDate = query.startDate
      ? parseDateOnly(query.startDate)
      : undefined;
    const endDate = query.endDate ? parseDateOnly(query.endDate) : undefined;
    let periodWindow: WindowPeriod | undefined;

    if (query.periodId) {
      const period = ensureBelongsToAccount(
        await this.periodRepository.findById(query.periodId),
        accountId,
        'Period',
      );
      // startDate/endDate saisis restreignent la fenêtre de la période (ET,
      // jamais un élargissement) ; sa fenêtre (la même que le prévu, prochaine
      // paie exclue) est appliquée par le dépôt, pas une borne de fin.
      periodWindow = toWindowPeriod(
        period,
        await this.categoryRepository.findAllByAccount(accountId),
      );
    }

    const result = await this.getTransactionsByAccountUseCase.execute(
      accountId,
      {
        startDate,
        endDate,
        periodWindow,
        search: query.search,
        categoryId: query.categoryId,
        tagIds: query.tagIds,
        ids: query.ids,
        minAmount: query.minAmount ? parseCents(query.minAmount) : undefined,
        maxAmount: query.maxAmount ? parseCents(query.maxAmount) : undefined,
        reconciled: query.reconciled,
        pending: query.pending,
        page: query.page,
        limit: query.limit,
      },
    );
    return {
      data: result.data.map((t) => toTransactionResponse(t)),
      meta: result.meta,
    };
  }

  // Les routes statiques `bulk` doivent rester déclarées AVANT `:id`, sinon
  // Express les fait correspondre à `:id` avec id = "bulk".
  @Patch('bulk')
  @ApiOperation({ summary: 'Update multiple transactions at once' })
  @ApiResponse({ status: 200, type: BulkUpdateResponseDto })
  async updateBulk(
    @Param('accountId') accountId: string,
    @Body() dto: BulkUpdateTransactionsDto,
  ): Promise<BulkUpdateResponseDto> {
    const { periodSwitch } = await this.bulkUpdateTransactionsUseCase.execute({
      accountId,
      ids: dto.ids,
      data: dto.data,
    });
    return periodSwitch ? { periodSwitch } : {};
  }

  @Delete('bulk')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete multiple transactions at once' })
  @ApiResponse({ status: 204 })
  async deleteBulk(
    @Param('accountId') accountId: string,
    @Body() dto: BulkDeleteTransactionsDto,
    @Request() req: AuthenticatedRequest,
  ): Promise<void> {
    await this.bulkDeleteTransactionsUseCase.execute({
      userId: req.user.id,
      accountId,
      ids: dto.ids,
    });
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a transaction partialy' })
  @ApiResponse({ status: 200, type: TransactionResponseDto })
  async update(
    @Param('accountId') accountId: string,
    @Param('id') id: string,
    @Body() dto: UpdateTransactionDto,
    @Request() req: AuthenticatedRequest,
  ): Promise<TransactionResponseDto> {
    // `null` n'a de sens que pour catégorie, période, moyen de paiement et notes.
    rejectNullFields(dto, [
      'date',
      'amount',
      'description',
      'reconciled',
      'pending',
      'metadata',
      'tagIds',
    ]);

    const { transaction, periodSwitch } =
      await this.updateTransactionUseCase.execute({
        ...dto,
        accountId,
        id,
        userId: req.user.id,
        date: dto.date !== undefined ? parseDateOnly(dto.date) : undefined,
        amount: dto.amount !== undefined ? parseCents(dto.amount) : undefined,
      });
    return toTransactionResponse(transaction, periodSwitch);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a transaction' })
  @ApiResponse({ status: 204 })
  async delete(
    @Param('accountId') accountId: string,
    @Param('id') id: string,
    @Request() req: AuthenticatedRequest,
  ): Promise<void> {
    // Même règle que la suppression en lot : l'autre côté d'un virement suit.
    await this.bulkDeleteTransactionsUseCase.deleteOne({
      userId: req.user.id,
      accountId,
      id,
    });
  }

  @Post('bulk')
  @ApiOperation({ summary: 'Create multiple transactions at once' })
  @ApiResponse({ status: 201, type: [TransactionResponseDto] })
  async createBulk(
    @Param('accountId') accountId: string,
    @Body() dto: BulkCreateTransactionsDto,
  ): Promise<TransactionResponseDto[]> {
    const { transactions, periodSwitch } =
      await this.bulkCreateTransactionsUseCase.execute({
        accountId,
        transactions: dto.transactions.map((t) => ({
          ...t,
          date: parseDateOnly(t.date),
          amount: parseCents(t.amount),
        })),
        importStats: dto.importStats,
      });
    // Le tableau reste celui d'avant ; la bascule éventuelle est portée par chaque élément.
    return transactions.map((t) => toTransactionResponse(t, periodSwitch));
  }

  @Post('transfer')
  @ApiOperation({ summary: 'Create a transfer between two accounts' })
  @ApiResponse({ status: 201, type: [TransactionResponseDto] })
  async createTransfer(
    @Param('accountId') accountId: string,
    @Body() dto: CreateTransferDto,
    @Request() req: AuthenticatedRequest,
  ): Promise<TransactionResponseDto[]> {
    const [sourceTx, destTx] = await this.createTransferUseCase.execute({
      userId: req.user.id,
      sourceAccountId: accountId,
      destinationAccountId: dto.destinationAccountId,
      amount: parseCents(dto.amount),
      date: parseDateOnly(dto.date),
      description: dto.description,
    });
    return [toTransactionResponse(sourceTx), toTransactionResponse(destTx)];
  }

  @Post()
  @ApiOperation({ summary: 'Create a new transaction for this account' })
  @ApiResponse({ status: 201, type: TransactionResponseDto })
  async create(
    @Param('accountId') accountId: string,
    @Body() dto: CreateTransactionBodyDto,
  ): Promise<TransactionResponseDto> {
    const { transaction, periodSwitch } =
      await this.createTransactionUseCase.execute({
        ...dto,
        accountId,
        date: parseDateOnly(dto.date),
        amount: parseCents(dto.amount),
      });
    return toTransactionResponse(transaction, periodSwitch);
  }
}
