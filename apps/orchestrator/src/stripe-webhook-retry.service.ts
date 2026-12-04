import { StripeBillingReviewService } from '@gitroom/nestjs-libraries/services/payment/stripe-billing-review.service';
import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { isSupdanceSaasEnabled } from '@gitroom/helpers/configuration/supdance-saas.configuration';
import { StripeService } from '@gitroom/nestjs-libraries/services/stripe.service';

@Injectable()
export class StripeWebhookRetryService implements OnApplicationBootstrap, OnModuleDestroy {
  constructor(private stripe: StripeService, private review: StripeBillingReviewService) {}
  private timer?: NodeJS.Timeout;
  private running = false;
  private scanning = false;

  onApplicationBootstrap() {
    if (!isSupdanceSaasEnabled()) return;
    this.timer = setInterval(() => { void this.retry(); void this.scan(); }, 30_000);
    this.timer.unref();
  }

  private async retry() {
    if (this.running) return;
    this.running = true;
    try { await this.stripe.retryHostedWebhooks(); }
    catch { Logger.warn('Payment webhook retry scan unavailable', 'StripeWebhookRetryService'); }
    finally { this.running = false; }
  }

  private async scan() {
    if (this.scanning) return;
    this.scanning = true;
    try { await this.review.scanDue(); }
    catch { Logger.warn('Subscription reconciliation scan unavailable', 'StripeWebhookRetryService'); }
    finally { this.scanning = false; }
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }
}
