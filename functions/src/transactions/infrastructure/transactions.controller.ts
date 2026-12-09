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
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import type { AuthenticatedRequest } from '../../auth/authenticated-request.interface';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { GetTransactionsByAccountUseCase } from '../application/get-transactions-by-account.use-case';
import { CreateTransactionUseCase } from '../application/create-transaction.use-case';
import { UpdateTransactionUseCase } from '../application/update-transaction.use-case';
import { AnalyzeSpokenExpenseUseCase } from '../application/analyze-spoken-expense.use-case';
import { PredictCategoryUseCase } from '../application/predict-category.use-case';
import { BulkCreateTransactionsUseCase } from '../application/bulk-create-transactions.use-case';
import { BulkUpdateTransactionsUseCase } from '../application/bulk-update-transactions.use-case';
import { BulkDeleteTransactionsUseCase } from '../application/bulk-delete-transactions.use-case';
import { CreateTransferUseCase } from '../application/create-transfer.use-case';
import { rejectNullFields } from '../../shared/infrastructure/reject-null-fields';
import { parseCents } from '../../shared/domain/cents';
import {
  UpdateTransactionDto,
  NON_NULLABLE_UPDATE_FIELDS,
  CreateTransactionBodyDto,
  CreateTransferDto,
  BulkCreateTransactionsDto,
  BulkUpdateTransactionsDto,
  BulkDeleteTransactionsDto,
  BulkUpdateResponseDto,
  TransactionResponseDto,
  PaginatedTransactionsResponseDto,
  PredictCategoriesDto,
  AnalyzeSpokenDto,
  AnalyzeSpokenResponseDto,
  PredictCategoriesResponseDto,
  PredictionResponseDto,
  FindTransactionsQueryDto,
} from './dto';
import {
  toTransactionResponse,
  toPaginatedResponse,
} from './transaction-response.mapper';
import { toListOptions } from './transactions-list-options';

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
    private readonly analyzeSpokenExpenseUseCase: AnalyzeSpokenExpenseUseCase,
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

  // Déclarée avant `:id` comme les autres routes statiques.
  @Post('analyze-spoken')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Analyze a spoken or typed expense phrase (writes nothing)',
  })
  @ApiResponse({ status: 200, type: AnalyzeSpokenResponseDto })
  async analyzeSpoken(
    @Param('accountId') accountId: string,
    @Body() dto: AnalyzeSpokenDto,
  ): Promise<AnalyzeSpokenResponseDto> {
    return this.analyzeSpokenExpenseUseCase.execute(accountId, dto.phrase);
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
    const result = await this.getTransactionsByAccountUseCase.execute(
      accountId,
      toListOptions(query),
    );
    return toPaginatedResponse(result);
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
    rejectNullFields(dto, NON_NULLABLE_UPDATE_FIELDS);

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
    @Request() req: AuthenticatedRequest,
  ): Promise<TransactionResponseDto> {
    const { transaction, periodSwitch } =
      await this.createTransactionUseCase.execute({
        ...dto,
        userId: req.user.id,
        accountId,
        date: parseDateOnly(dto.date),
        amount: parseCents(dto.amount),
      });
    return toTransactionResponse(transaction, periodSwitch);
  }
}
