import { parseDateOnly } from '../../shared/domain/date-only';
import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  UseGuards,
  Patch,
  Delete,
  Put,
  HttpCode,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiProperty,
  OmitType,
} from '@nestjs/swagger';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import {
  GetPeriodDraftUseCase,
  PeriodDraft,
} from '../application/get-period-draft.use-case';
import { CreatePeriodWithBudgetsUseCase } from '../application/create-period-with-budgets.use-case';
import { UpdatePeriodBudgetsUseCase } from '../application/update-period-budgets.use-case';
import { DeletePeriodUseCase } from '../application/delete-period.use-case';
import { ListPeriodsUseCase } from '../application/list-periods.use-case';
import { GetPeriodUseCase } from '../application/get-period.use-case';
import { GetPeriodBudgetsUseCase } from '../application/get-period-budgets.use-case';
import { UpdatePeriodUseCase } from '../application/update-period.use-case';
import { IsString, IsArray, ValidateNested, IsBoolean } from 'class-validator';
import { IsOptionalNotNull } from '../../shared/infrastructure/is-optional-not-null.decorator';
import { Type } from 'class-transformer';
import { parseCents } from '../../shared/domain/cents';
import { BudgetInitDto } from '../../shared/infrastructure/dto/budget-init.dto';
import { IsCalendarDate } from '../../shared/infrastructure/is-calendar-date.decorator';

export class CreatePeriodDto {
  @IsString()
  @ApiProperty()
  accountId: string;

  @IsCalendarDate()
  @ApiProperty()
  startDate: string;

  @IsCalendarDate()
  @ApiProperty()
  endDate: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BudgetInitDto)
  @ApiProperty({ type: [BudgetInitDto] })
  budgets: BudgetInitDto[];

  @IsOptionalNotNull()
  @IsBoolean()
  @ApiProperty({ required: false })
  injectRecurring?: boolean;
}

// accountId vient de l'URL, jamais du body.
export class CreatePeriodBodyDto extends OmitType(CreatePeriodDto, [
  'accountId',
] as const) {}

export class UpdatePeriodDto {
  @IsOptionalNotNull()
  @IsCalendarDate()
  @ApiProperty({ required: false })
  startDate?: string;
  @IsOptionalNotNull()
  @IsCalendarDate()
  @ApiProperty({ required: false })
  endDate?: string;
  @IsOptionalNotNull()
  @IsBoolean()
  @ApiProperty({ required: false })
  isActive?: boolean;
}

export class UpdateBudgetsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BudgetInitDto)
  @ApiProperty({ type: [BudgetInitDto] })
  budgets: BudgetInitDto[];

  @IsOptionalNotNull()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BudgetInitDto)
  @ApiProperty({
    type: [BudgetInitDto],
    required: false,
    description:
      'Budgets tels que lus par le client : refus 409 (code BUDGETS_CHANGED) si la base a changé depuis. Absent = pas de contrôle.',
  })
  expectedBudgets?: BudgetInitDto[];
}

@ApiTags('periods')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller(':accountId/periods')
export class PeriodsController {
  constructor(
    private readonly getPeriodDraftUseCase: GetPeriodDraftUseCase,
    private readonly createPeriodWithBudgetsUseCase: CreatePeriodWithBudgetsUseCase,
    private readonly updatePeriodBudgetsUseCase: UpdatePeriodBudgetsUseCase,
    private readonly deletePeriodUseCase: DeletePeriodUseCase,
    private readonly listPeriodsUseCase: ListPeriodsUseCase,
    private readonly getPeriodUseCase: GetPeriodUseCase,
    private readonly getPeriodBudgetsUseCase: GetPeriodBudgetsUseCase,
    private readonly updatePeriodUseCase: UpdatePeriodUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get all periods for this account' })
  @ApiResponse({ status: 200 })
  async findAll(@Param('accountId') accountId: string) {
    return this.listPeriodsUseCase.execute({ accountId });
  }

  @Get('draft-init')
  @ApiOperation({
    summary: 'Get suggested dates and historical stats for a new period',
  })
  @ApiResponse({ status: 200 })
  async getDraft(@Param('accountId') accountId: string): Promise<PeriodDraft> {
    return this.getPeriodDraftUseCase.execute(accountId);
  }

  @Get(':id/budgets')
  @ApiOperation({ summary: 'Get budgets for a period' })
  @ApiResponse({ status: 200 })
  async getBudgets(
    @Param('accountId') accountId: string,
    @Param('id') id: string,
  ) {
    const budgets = await this.getPeriodBudgetsUseCase.execute({
      accountId,
      periodId: id,
    });
    return budgets.map((b) => ({
      id: b.id,
      categoryId: b.categoryId,
      amountAllocated: b.amountAllocated.toString(),
    }));
  }

  @Put(':id/budgets')
  @ApiOperation({ summary: 'Update budgets for a period' })
  @ApiResponse({ status: 200 })
  async updateBudgets(
    @Param('accountId') accountId: string,
    @Param('id') id: string,
    @Body() dto: UpdateBudgetsDto,
  ) {
    const result = await this.updatePeriodBudgetsUseCase.execute({
      accountId,
      periodId: id,
      budgets: dto.budgets.map((b) => ({
        categoryId: b.categoryId,
        amountAllocated: parseCents(b.amountAllocated),
      })),
      expectedBudgets: dto.expectedBudgets?.map((b) => ({
        categoryId: b.categoryId,
        amountAllocated: parseCents(b.amountAllocated),
      })),
    });

    return result.map((b) => ({
      id: b.id,
      categoryId: b.categoryId,
      amountAllocated: b.amountAllocated.toString(),
    }));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single period' })
  @ApiResponse({ status: 200 })
  async findOne(
    @Param('accountId') accountId: string,
    @Param('id') id: string,
  ) {
    return this.getPeriodUseCase.execute({ accountId, periodId: id });
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a period' })
  @ApiResponse({ status: 200 })
  async update(
    @Param('accountId') accountId: string,
    @Param('id') id: string,
    @Body() dto: UpdatePeriodDto,
  ) {
    const updated = await this.updatePeriodUseCase.execute({
      accountId,
      periodId: id,
      changes: {
        startDate: dto.startDate ? parseDateOnly(dto.startDate) : undefined,
        endDate: dto.endDate ? parseDateOnly(dto.endDate) : undefined,
        isActive: dto.isActive,
      },
    });
    return {
      id: updated.id,
      startDate: updated.startDate.toISOString(),
      endDate: updated.endDate?.toISOString() || null,
      isActive: updated.isActive,
    };
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a period' })
  @ApiResponse({ status: 204 })
  async remove(
    @Param('accountId') accountId: string,
    @Param('id') id: string,
  ): Promise<void> {
    await this.deletePeriodUseCase.execute({ accountId, periodId: id });
  }

  @Get(':id/deletion-preview')
  @ApiOperation({
    summary:
      'What deleting this period would do (pending removed, transactions kept, period reopened): read only',
  })
  @ApiResponse({ status: 200 })
  async deletionPreview(
    @Param('accountId') accountId: string,
    @Param('id') id: string,
  ) {
    return this.deletePeriodUseCase.preview({ accountId, periodId: id });
  }

  @Post()
  @ApiOperation({
    summary: 'Create a new period with initial budgets for this account',
  })
  @ApiResponse({ status: 201 })
  async create(
    @Param('accountId') accountId: string,
    @Body() dto: CreatePeriodBodyDto,
  ) {
    const result = await this.createPeriodWithBudgetsUseCase.execute({
      accountId,
      startDate: parseDateOnly(dto.startDate),
      endDate: parseDateOnly(dto.endDate),
      budgets: dto.budgets.map((b) => ({
        categoryId: b.categoryId,
        amountAllocated: parseCents(b.amountAllocated),
      })),
      injectRecurring: dto.injectRecurring,
    });

    return {
      id: result.period.id,
      startDate: result.period.startDate.toISOString(),
      endDate: result.period.endDate?.toISOString() || null,
      budgetsCreated: result.budgets.length,
    };
  }
}
