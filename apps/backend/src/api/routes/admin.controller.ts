import { StripeBillingReviewService } from '@gitroom/nestjs-libraries/services/payment/stripe-billing-review.service';
import { StripeMerchantConfigService } from '@gitroom/nestjs-libraries/services/payment/stripe-merchant-config.service';
import { StripeService } from '@gitroom/nestjs-libraries/services/stripe.service';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { Request } from 'express';
import { signedInPlatformAdmin } from '@gitroom/backend/services/auth/auth.middleware';
import { ChannelConfigService } from '@gitroom/nestjs-libraries/services/channel-config.service';
import {
  Body,
  Controller,
  ForbiddenException,
  Header,
  Param,
  Post,
  Req,
  Get,
  HttpException,
  Query,
} from '@nestjs/common';
import { GetUserFromRequest } from '@gitroom/nestjs-libraries/user/user.from.request';
import { User } from '@prisma/client';
import { ApiTags } from '@nestjs/swagger';
import { ErrorsService } from '@gitroom/nestjs-libraries/database/prisma/errors/errors.service';
import { AdminStatsService } from '@gitroom/nestjs-libraries/database/prisma/admin-stats/admin-stats.service';
import dayjs from 'dayjs';

@ApiTags('Admin')
@Controller('/admin')
export class AdminController {
  constructor(
    private stripe: StripeService,
    private billingReview: StripeBillingReviewService,
    private merchant: StripeMerchantConfigService,
    private integrations: IntegrationManager,
    private channelConfig: ChannelConfigService,
    private _errorsService: ErrorsService,
    private _adminStatsService: AdminStatsService
  ) {}

  private configActor(req: Request & { [signedInPlatformAdmin]?: string }, write = false) {
    const actor = req[signedInPlatformAdmin];
    if (!actor || (write && req.headers.origin !== new URL(process.env.FRONTEND_URL!).origin)) {
      throw new ForbiddenException();
    }
    return actor;
  }

  @Get('/payments/stripe/prices')
  @Header('Cache-Control', 'no-store')
  async stripePrices(@Req() req: Request) {
    this.configActor(req);
    return (await this.stripe.forOperation()).inspectHostedPrices();
  }

  @Get('/payments/stripe/reviews')
  @Header('Cache-Control', 'no-store')
  billingDifferences(@Req() req: Request, @Query('after') after?: string) {
    this.configActor(req);
    return this.billingReview.list(after);
  }

  @Post('/payments/stripe/reviews/:id/sync')
  @Header('Cache-Control', 'no-store')
  repairBillingDifference(@Req() req: Request, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.billingReview.repair(id, this.configActor(req, true), body);
  }

  @Get('/payments/stripe/config')
  @Header('Cache-Control', 'no-store')
  merchantConfig(@Req() req: Request) {
    this.configActor(req);
    return this.merchant.describe();
  }

  @Post('/payments/stripe/config/:action')
  @Header('Cache-Control', 'no-store')
  changeMerchant(@Req() req: Request, @Param('action') action: string, @Body() body: Record<string, unknown>) {
    return this.merchant.change(action, this.configActor(req, true), body);
  }

  @Get('/channels')
  @Header('Cache-Control', 'no-store')
  listChannels(@Req() req: Request) {
    this.configActor(req);
    return this.integrations.getHostedChannelCatalog();
  }

  @Get('/channels/:channel/config')
  @Header('Cache-Control', 'no-store')
  readChannel(@Req() req: Request, @Param('channel') channel: string) {
    this.configActor(req);
    return this.channelConfig.describe(channel);
  }

  @Post('/channels/:channel/config/:action')
  @Header('Cache-Control', 'no-store')
  changeChannel(@Req() req: Request, @Param('channel') channel: string, @Param('action') action: string, @Body() body: Record<string, unknown>) {
    return this.channelConfig.change(channel, action, this.configActor(req, true), body);
  }

  private assertSuperAdmin(user: User) {
    if (!user?.isSuperAdmin) {
      throw new HttpException('Unauthorized', 400);
    }
  }

  @Get('/errors')
  async listErrors(
    @GetUserFromRequest() user: User,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('platform') platform?: string,
    @Query('email') email?: string,
    @Query('unknownFirst') unknownFirst?: string
  ) {
    this.assertSuperAdmin(user);
    return this._errorsService.listErrors({
      page: page ? parseInt(page, 10) : 0,
      limit: limit ? parseInt(limit, 10) : 20,
      platform: platform || undefined,
      email: email || undefined,
      unknownFirst: unknownFirst === 'true' || unknownFirst === '1',
    });
  }

  @Get('/errors/platforms')
  async listPlatforms(@GetUserFromRequest() user: User) {
    this.assertSuperAdmin(user);
    return this._errorsService.listPlatforms();
  }

  @Get('/stats')
  async getStats(
    @GetUserFromRequest() user: User,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('unknownOnly') unknownOnly?: string
  ) {
    this.assertSuperAdmin(user);

    const fromDate = from ? dayjs(from) : dayjs().subtract(30, 'day');
    const toDate = to ? dayjs(to) : dayjs();

    return this._adminStatsService.getStats({
      from: fromDate.startOf('day').toDate(),
      to: toDate.endOf('day').toDate(),
      unknownOnly: unknownOnly === 'true' || unknownOnly === '1',
    });
  }
}
