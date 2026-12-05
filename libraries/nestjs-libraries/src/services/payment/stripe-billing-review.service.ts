import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { BillingReview } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { StripeService, repairableDifferences, type BillingObservation } from '../stripe.service';

const hidden = ['matched', 'protected', 'pending', 'archived'];
const available = (now: Date) => ({ OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }] });
const unreadable: BillingObservation = { status: 'unavailable', localPlan: null, merchantPlan: null, subscriptionId: null };

@Injectable()
export class StripeBillingReviewService {
  constructor(private db: PrismaService, private stripe: StripeService) {}

  async scanDue() {
    const stripe = await this.stripe.forOperation();
    const scope = stripe.billingReviewScope();
    if (!scope) return;
    const due = await this.db.$queryRaw<{ id: string; paymentId: string; retired: boolean }[]>`
      WITH eligible AS (
        SELECT o.id, COALESCE(o."paymentId", '') AS customer FROM "Organization" o
        LEFT JOIN "Subscription" s ON s."organizationId" = o.id
        WHERE o."deletedAt" IS NULL AND (starts_with(o."paymentId", 'cus_') OR
          (s.provider = 'stripe' AND s."isLifetime" = false AND s."deletedAt" IS NULL))
      ), prior AS (
        SELECT * FROM "BillingReview" WHERE environment = ${scope.environment} AND "merchantId" = ${scope.merchantId}
      )
      SELECT COALESCE(o.id,r."organizationId") AS id, COALESCE(o.customer,r."customerId") AS "paymentId",
             o.id IS NULL AS retired FROM eligible o FULL JOIN prior r ON r."organizationId" = o.id
      WHERE (r."leaseUntil" IS NULL OR r."leaseUntil" <= NOW()) AND (
        (o.id IS NULL AND r.status <> 'archived') OR (o.id IS NOT NULL AND
          (r."nextCheckAt" IS NULL OR r."nextCheckAt" <= NOW() OR r."customerId" <> o.customer OR r.status = 'archived')))
      ORDER BY r."nextCheckAt" ASC NULLS FIRST, COALESCE(o.id,r."organizationId") LIMIT 20`;
    for (const org of due) {
      const key = { ...scope, organizationId: org.id };
      await this.db.billingReview.createMany({data: [{ ...key, customerId: org.paymentId }], skipDuplicates: true});
      const row = await this.db.billingReview.findUniqueOrThrow({where: {environment_merchantId_organizationId: key}});
      const now = new Date();
      const claim = await this.db.billingReview.updateMany({where: {id: row.id, revision: row.revision,
        AND: [available(now), org.retired ? {status:{not:'archived'}} :
          {OR: [{nextCheckAt: {lte: now}}, {customerId: {not: org.paymentId}}, {status:'archived'}]}]},
        data: {customerId: org.paymentId, revision: {increment: 1}, leaseUntil: new Date(now.getTime() + 300_000)}});
      if (!claim.count) continue;
      let result: BillingObservation;
      if (org.retired) result = { ...unreadable, status: 'archived' };
      else if (!org.paymentId.startsWith('cus_')) result = { ...unreadable, status: 'missing_customer' };
      else result = await this.inspect(stripe, org.id, org.paymentId);
      await this.finish(row, result);
    }
  }

  private async inspect(stripe: StripeService, org: string, customer: string) {
    try { return await stripe.inspectBillingDifference(org, customer); }
    catch { return unreadable; }
  }

  private async finish(row: BillingReview, observation: BillingObservation, actionId?: string, outcome?: string) {
    const now = new Date();
    const delay = observation.status === 'unavailable' ? 300_000 : 3_600_000;
    await this.db.$transaction(async tx => {
      const result = await tx.billingReview.updateMany({where: {id: row.id, revision: row.revision + 1},
        data: {...observation, revision: {increment: 1}, checkedAt: now, leaseUntil: null, nextCheckAt: new Date(now.getTime()+delay)}});
      if (!result.count) throw new ConflictException('Review changed during processing');
      // An interrupted admin action stays auditable when another worker takes over.
      await tx.billingReviewAction.updateMany({where: {reviewId: row.id, revision: {lt: row.revision+1}, result: 'started'},
        data: {result: 'interrupted', finishedAt: now}});
      if (actionId) await tx.billingReviewAction.update({where: {id: actionId}, data: {result: outcome, finishedAt: now}});
    });
  }

  async list(after?: string) {
    const stripe = await this.stripe.forOperation();
    const scope = stripe.billingReviewScope();
    if (after !== undefined && (typeof after !== 'string' || after.length > 128)) throw new BadRequestException('Invalid review cursor');
    if (!scope) return {configured:false, rows:[], actions:[], checked:0, next:null};
    const [rows, actions, checked] = await this.db.$transaction([
      this.db.billingReview.findMany({where: {...scope, status:{notIn:hidden}, ...(after ? {id:{gt:after}} : {})},
        orderBy:{id:'asc'},take:26,select:{id:true,organizationId:true,customerId:true,subscriptionId:true,
          status:true,localPlan:true,merchantPlan:true,checkedAt:true,revision:true}}),
      this.db.billingReviewAction.findMany({where:{review:scope},orderBy:[{createdAt:'desc'},{id:'desc'}],take:20,
        select:{id:true, actorId:true, before:true, result:true, createdAt:true, review:{select:{organizationId:true}}}}),
      this.db.billingReview.count({where:{...scope, checkedAt:{not:null},status:{not:'archived'}}}),
    ]);
    return {configured:true,environment:scope.environment, rows:rows.slice(0,25).map(row => ({...row, canRepair:repairableDifferences.includes(row.status)})), actions, checked,
      next:rows.length>25 ? rows[24].id : null};
  }

  async repair(id: string, actorId: string, body: Record<string,unknown>) {
    if (!body || Object.keys(body).length !== 1 || !Number.isSafeInteger(body.revision)) {
      throw new BadRequestException('Review revision required');
    }
    const stripe = await this.stripe.forOperation();
    const scope = stripe.billingReviewScope();
    if (!scope) throw new ServiceUnavailableException('Merchant is unavailable');
    const row = await this.db.billingReview.findFirst({where:{id,...scope}});
    if (!row) throw new NotFoundException('Review not found');
    if (row.revision !== body.revision || !repairableDifferences.includes(row.status)) {
      throw new ConflictException('Reload the current billing difference');
    }
    const action = await this.db.$transaction(async tx => {
      const claim = await tx.billingReview.updateMany({where:{id,revision:row.revision,...available(new Date())},
        data:{revision:{increment:1},leaseUntil:new Date(Date.now()+300_000),nextCheckAt:new Date()}});
      if (!claim.count) throw new ConflictException('Billing review already in progress');
      return tx.billingReviewAction.create({data:{reviewId:id,revision:row.revision+1,actorId,before:row.status}});
    });
    let applied = false;
    try { await stripe.repairBillingDifference(row.organizationId, row.customerId, row); applied = true; }
    catch { /* Persist the new observation and the failed attempt before returning. */ }
    const observation = await this.inspect(stripe, row.organizationId, row.customerId);
    const verified = applied && observation.status === 'matched';
    await this.finish(row, observation, action.id, verified ? 'verified' : 'unconfirmed');
    if (!verified) throw new ConflictException('Subscription sync could not be verified');
    return {status:'verified',actionId:action.id};
  }
}
