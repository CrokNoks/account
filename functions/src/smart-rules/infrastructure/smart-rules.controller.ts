import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  UseGuards,
  Delete,
  HttpCode,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiProperty,
  ApiResponse,
} from '@nestjs/swagger';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { ListSmartRulesUseCase } from '../application/list-smart-rules.use-case';
import { CreateSmartRuleUseCase } from '../application/create-smart-rule.use-case';
import { UpdateSmartRuleUseCase } from '../application/update-smart-rule.use-case';
import { DeleteSmartRuleUseCase } from '../application/delete-smart-rule.use-case';
import { SmartRule } from '../domain/smart-rule.entity';
import {
  IsString,
  IsOptional,
  IsArray,
  IsNumber,
  IsUUID,
  MaxLength,
  Matches,
} from 'class-validator';
import { IsOptionalNotNull } from '../../shared/infrastructure/is-optional-not-null.decorator';

class CreateSmartRuleDto {
  @IsString()
  @MaxLength(255)
  @Matches(/\S/, { message: 'pattern must not be blank' })
  @ApiProperty()
  pattern: string;

  @IsOptional()
  @IsUUID()
  @ApiProperty({ required: false, nullable: true })
  categoryId: string | null;

  @IsOptionalNotNull()
  @IsArray()
  @IsUUID(undefined, { each: true })
  @ApiProperty({ required: false, type: [String] })
  tagIds?: string[];

  @IsOptionalNotNull()
  @IsNumber()
  @ApiProperty({ required: false })
  priority?: number;
}

class UpdateSmartRuleDto {
  @IsOptionalNotNull()
  @IsString()
  @MaxLength(255)
  @Matches(/\S/, { message: 'pattern must not be blank' })
  @ApiProperty({ required: false })
  pattern?: string;

  @IsOptional()
  @IsUUID()
  @ApiProperty({ required: false, nullable: true })
  categoryId?: string | null;

  @IsOptionalNotNull()
  @IsArray()
  @IsUUID(undefined, { each: true })
  @ApiProperty({ required: false, type: [String] })
  tagIds?: string[];

  @IsOptionalNotNull()
  @IsNumber()
  @ApiProperty({ required: false })
  priority?: number;
}

@ApiTags('smart-rules')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller(':accountId/smart-rules')
export class SmartRulesController {
  constructor(
    private readonly listSmartRulesUseCase: ListSmartRulesUseCase,
    private readonly createSmartRuleUseCase: CreateSmartRuleUseCase,
    private readonly updateSmartRuleUseCase: UpdateSmartRuleUseCase,
    private readonly deleteSmartRuleUseCase: DeleteSmartRuleUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get all smart rules' })
  async findAll(@Param('accountId') accountId: string) {
    const rules = await this.listSmartRulesUseCase.execute({ accountId });
    return rules.map((r) => this.mapToResponse(r));
  }

  @Post()
  @ApiOperation({ summary: 'Create a smart rule' })
  async create(
    @Param('accountId') accountId: string,
    @Body() dto: CreateSmartRuleDto,
  ) {
    const rule = await this.createSmartRuleUseCase.execute({
      accountId,
      pattern: dto.pattern,
      categoryId: dto.categoryId,
      tagIds: dto.tagIds,
      priority: dto.priority,
    });
    return this.mapToResponse(rule);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a smart rule' })
  async update(
    @Param('accountId') accountId: string,
    @Param('id') id: string,
    @Body() dto: UpdateSmartRuleDto,
  ) {
    const rule = await this.updateSmartRuleUseCase.execute({
      accountId,
      ruleId: id,
      changes: {
        pattern: dto.pattern,
        categoryId: dto.categoryId,
        tagIds: dto.tagIds,
        priority: dto.priority,
      },
    });
    return this.mapToResponse(rule);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a smart rule' })
  @ApiResponse({ status: 204 })
  async remove(@Param('accountId') accountId: string, @Param('id') id: string) {
    await this.deleteSmartRuleUseCase.execute({ accountId, ruleId: id });
  }

  private mapToResponse(r: SmartRule) {
    return {
      id: r.id,
      accountId: r.accountId,
      pattern: r.pattern,
      categoryId: r.categoryId,
      tagIds: r.tagIds,
      priority: r.priority,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }
}
