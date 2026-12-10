import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  InternalServerErrorException,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsObject,
  IsString,
  IsUrl,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { SupabaseAuthGuard } from '../../auth/supabase-auth.guard';
import { PushSubscriptionRepository } from '../domain/push-subscription.repository.interface';

export class PushKeysDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  @ApiProperty()
  p256dh: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @ApiProperty()
  auth: string;
}

/** Même forme que `PushSubscription.toJSON()` du navigateur. */
export class SubscribePushDto {
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(2000)
  @ApiProperty()
  endpoint: string;

  @IsObject()
  @ValidateNested()
  @Type(() => PushKeysDto)
  @ApiProperty({ type: PushKeysDto })
  keys: PushKeysDto;
}

export class UnsubscribePushDto {
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(2000)
  @ApiProperty()
  endpoint: string;
}

@ApiTags('notifications')
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly subscriptions: PushSubscriptionRepository) {}

  @Get('public-key')
  getPublicKey(): { publicKey: string } {
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    if (!publicKey) throw new InternalServerErrorException();
    return { publicKey };
  }

  @Post('subscription')
  @HttpCode(204)
  async subscribe(@Body() dto: SubscribePushDto): Promise<void> {
    await this.subscriptions.subscribe({
      endpoint: dto.endpoint,
      p256dh: dto.keys.p256dh,
      auth: dto.keys.auth,
    });
  }

  @Delete('subscription')
  @HttpCode(204)
  async unsubscribe(@Body() dto: UnsubscribePushDto): Promise<void> {
    await this.subscriptions.unsubscribe(dto.endpoint);
  }
}
