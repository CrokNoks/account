import { Inject, Injectable } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import {
  PushSubscriptionKeys,
  PushSubscriptionRepository,
} from '../domain/push-subscription.repository.interface';
import { toDomainError } from '../../shared/infrastructure/supabase-error';

@Injectable()
export class SupabasePushSubscriptionRepository implements PushSubscriptionRepository {
  constructor(
    @Inject('SUPABASE_CLIENT')
    private readonly supabase: SupabaseClient,
  ) {}

  async subscribe(s: PushSubscriptionKeys): Promise<void> {
    const { error } = await this.supabase.rpc('subscribe_push', {
      p_endpoint: s.endpoint,
      p_p256dh: s.p256dh,
      p_auth: s.auth,
    });
    if (error) throw toDomainError(error);
  }

  async unsubscribe(endpoint: string): Promise<void> {
    const { error } = await this.supabase
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', endpoint);
    if (error) throw toDomainError(error);
  }
}
