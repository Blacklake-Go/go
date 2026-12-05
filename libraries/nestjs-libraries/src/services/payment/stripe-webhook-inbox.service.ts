import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { PaymentWebhookReceipt } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';

type Merchant = Pick<PaymentWebhookReceipt, 'provider' | 'environment' | 'merchantId'>;
type Notification = Pick<PaymentWebhookReceipt, 'eventId' | 'eventType' | 'objectId' | 'customerId' | 'occurredAt'>;
type Reconcile = (customerId: string) => Promise<{ active: boolean; organizationId?: string; subscriptionId?: string }>;

@Injectable()
export class StripeWebhookInbox {
  constructor(private db: PrismaService) {}

  async receive(merchant: Merchant, event: Notification, reconcile: Reconcile) {
    const key = { ...merchant, eventId: event.eventId };
    // A duplicate keeps the customer and event type from the first signed delivery.
    await this.db.paymentWebhookReceipt.createMany({ data: [{ ...merchant, ...event,
      status: event.customerId ? 'pending' : 'ignored', finishedAt: event.customerId ? null : new Date() }], skipDuplicates: true });
    const receipt = await this.db.paymentWebhookReceipt.findUniqueOrThrow({
      where: { environment_merchantId_provider_eventId: key },
    });
    await this.process(receipt, reconcile);
  }

  async retry(merchant: Merchant, reconcile: Reconcile) {
    const rows = await this.db.paymentWebhookReceipt.findMany({ where: { ...merchant,
      status: { in: ['pending', 'failed', 'processing'] }, nextAttemptAt: { lte: new Date() } },
      orderBy: [{ nextAttemptAt: 'asc' }, { id: 'asc' }], take: 20 });
    for (const row of rows) {
      try { await this.process(row, reconcile); }
      catch (error) { if (!(error instanceof ServiceUnavailableException)) throw error; }
    }
  }

  private async process(row: PaymentWebhookReceipt, reconcile: Reconcile) {
    if (!row.customerId || row.status === 'done' || row.status === 'ignored') return;
    const table = this.db.paymentWebhookReceipt;
    const claim = await table.updateMany({ where: { id: row.id, attempts: row.attempts, OR: [
      { status: { in: ['pending', 'failed'] } }, { status: 'processing', nextAttemptAt: { lte: new Date() } },
    ] }, data: { status: 'processing', attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + 120_000) } });
    if (!claim.count) return;
    const owner = { id: row.id, attempts: row.attempts + 1, status: 'processing' };
    try {
      const result = await reconcile(row.customerId);
      await table.updateMany({ where: owner, data: { status: result.organizationId ? 'done' : 'ignored', finishedAt: new Date(), failureCode: null,
        organizationId: result.organizationId, subscriptionId: result.subscriptionId } });
    } catch {
      const delay = Math.min(3600, 15 * 2 ** Math.min(row.attempts, 8));
      await table.updateMany({ where: owner, data: { status: 'failed', failureCode: 'reconciliation_failed',
        nextAttemptAt: new Date(Date.now() + delay * 1000) } });
      throw new ServiceUnavailableException('Payment notification queued for retry');
    }
  }
}
