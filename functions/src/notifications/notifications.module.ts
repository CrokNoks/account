import { Module } from '@nestjs/common';
import { SupabaseModule } from '../supabase/supabase.module';
import { PushSubscriptionRepository } from './domain/push-subscription.repository.interface';
import { NotificationsController } from './infrastructure/notifications.controller';
import { SupabasePushSubscriptionRepository } from './infrastructure/supabase-push-subscription.repository';

@Module({
  imports: [SupabaseModule],
  controllers: [NotificationsController],
  providers: [
    {
      provide: PushSubscriptionRepository,
      useClass: SupabasePushSubscriptionRepository,
    },
  ],
})
export class NotificationsModule {}
