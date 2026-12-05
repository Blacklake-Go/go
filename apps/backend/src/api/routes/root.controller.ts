import { StripeMerchantConfigService } from '@gitroom/nestjs-libraries/services/payment/stripe-merchant-config.service';
import { StripeService } from '@gitroom/nestjs-libraries/services/stripe.service';
import { Controller, Get, Header } from '@nestjs/common';
import { getPublicChannelAvailability, usesStoredChannelConfig } from '@gitroom/helpers/configuration/supdance-saas.configuration';

@Controller('/')
export class RootController {
  constructor(private stripe: StripeService, private merchant: StripeMerchantConfigService) {}

  @Get('/public/channel-availability')
  @Header('Cache-Control', 'no-store')
  async channelAvailability() {
    const state = getPublicChannelAvailability();
    return { ...state, acceptingCustomers: state.acceptingCustomers && await this.stripe.hostedPricesAvailable() };
  }

  @Get('/public/payment-config')
  @Header('Cache-Control', 'no-store')
  async publicPaymentConfig() {
    const snapshot = usesStoredChannelConfig() ? await this.merchant.current() : undefined;
    const key = snapshot ? snapshot.values.STRIPE_PUBLISHABLE_KEY : process.env.STRIPE_PUBLISHABLE_KEY;
    const mode = /^pk_(test|live)_[a-zA-Z0-9]+$/.exec(key || '')?.[1];
    return { environment: snapshot?.environment || null,
      publishableKey: mode && (!snapshot || snapshot.environment === mode) ? key : null };
  }

  @Get('/')
  getRoot(): string {
    return 'App is running!';
  }
}
