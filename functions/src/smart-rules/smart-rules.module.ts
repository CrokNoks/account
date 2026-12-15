import { Module } from '@nestjs/common';
import { SupabaseModule } from '../supabase/supabase.module';
import { SupabaseSmartRuleRepository } from './infrastructure/supabase-smart-rule.repository';
import { SmartRuleRepository } from './domain/smart-rule.repository.interface';
import { MatchSmartRulesUseCase } from './application/match-smart-rules.use-case';
import { AccountReferencesModule } from '../account-references/account-references.module';
import { ListSmartRulesUseCase } from './application/list-smart-rules.use-case';
import { CreateSmartRuleUseCase } from './application/create-smart-rule.use-case';
import { UpdateSmartRuleUseCase } from './application/update-smart-rule.use-case';
import { DeleteSmartRuleUseCase } from './application/delete-smart-rule.use-case';
import { SmartRulesController } from './infrastructure/smart-rules.controller';

@Module({
  imports: [SupabaseModule, AccountReferencesModule],
  controllers: [SmartRulesController],
  providers: [
    {
      provide: SmartRuleRepository,
      useClass: SupabaseSmartRuleRepository,
    },
    MatchSmartRulesUseCase,
    ListSmartRulesUseCase,
    CreateSmartRuleUseCase,
    UpdateSmartRuleUseCase,
    DeleteSmartRuleUseCase,
  ],
  exports: [SmartRuleRepository, MatchSmartRulesUseCase],
})
export class SmartRulesModule {}
