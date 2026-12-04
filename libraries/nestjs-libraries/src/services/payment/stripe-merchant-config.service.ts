import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import Stripe from 'stripe';
import { usesStoredChannelConfig } from '@gitroom/helpers/configuration/supdance-saas.configuration';
import { PrismaService } from '../../database/prisma/prisma.service';
import { EncryptionService } from '../encryption.service';
import { inspectStripeCatalog } from './supdance-stripe-catalog';

const fields = ['STRIPE_ACCOUNT_ID', 'STRIPE_PUBLISHABLE_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_SIGNING_KEY'] as const;
const effectiveActions = ['activate', 'rollback', 'disable'];
const metadata = { version: true, action: true, actorId: true, fields: true, createdAt: true, sourceVersion: true } as const;
type MerchantFields = Partial<Record<typeof fields[number], string>>;
type Payload = { values: MerchantFields; previousSigner?: { key: string; until: number }; priceIds?: string[] };
export type StripeMerchantSnapshot = Payload & { version: number; environment: string; accepting: boolean };

export function stripeClient(secret?: string) {
  return new Stripe(secret || 'sk_nothing', { apiVersion: '2026-02-25.clover' });
}

@Injectable()
export class StripeMerchantConfigService {
  constructor(private db: PrismaService, private encryption: EncryptionService) {}

  private scope() {
    if (!usesStoredChannelConfig()) throw new ServiceUnavailableException('Hosted payment configuration is unavailable');
    return { environment: process.env.SUPDANCE_CONFIG_ENVIRONMENT!, channel: 'payment:stripe' };
  }

  private fallback(): Payload {
    return { values: Object.fromEntries(fields.filter(key => !!process.env[key]).map(key => [key, process.env[key]])) };
  }

  private async unpack(ciphertext: string): Promise<Payload> {
    try {
      if (!this.encryption.isEncrypted(ciphertext)) throw new Error();
      const payload = JSON.parse(await this.encryption.decrypt(ciphertext));
      if (!payload?.values || Array.isArray(payload.values) || typeof payload.values !== 'object' ||
          Object.entries(payload.values).some(([key, value]) => !fields.some(k => k === key) || typeof value !== 'string')) throw new Error();
      const signer = payload.previousSigner;
      if (signer !== undefined && (!signer || !/^whsec_[A-Za-z0-9]+$/.test(signer.key) ||
          !Number.isSafeInteger(signer.until) || signer.until <= 0)) throw new Error();
      if (payload.priceIds !== undefined && (!Array.isArray(payload.priceIds) || payload.priceIds.length !== 8 ||
          payload.priceIds.some((id: unknown) => typeof id !== 'string' || !id.startsWith('price_')))) throw new Error();
      return payload;
    } catch {
      throw new ServiceUnavailableException('Stored payment credentials cannot be read');
    }
  }

  async current(): Promise<StripeMerchantSnapshot> {
    const scope = this.scope();
    const row = await this.db.channelConfigRevision.findFirst({ where: { ...scope, action: { in: effectiveActions } }, orderBy: { version: 'desc' } });
    return { ...(row ? await this.unpack(row.ciphertext) : this.fallback()), version: row?.version || 0,
      accepting: row?.action !== 'disable', environment: scope.environment };
  }

  async describe() {
    const scope = this.scope();
    const [history, active] = await this.db.$transaction([
      this.db.channelConfigRevision.findMany({ where: scope, select: metadata, orderBy: { version: 'desc' }, take: 20 }),
      this.db.channelConfigRevision.findFirst({ where: { ...scope, action: { in: effectiveActions } }, select: metadata, orderBy: { version: 'desc' } }),
    ]);
    return { environment: scope.environment, version: history[0]?.version || 0, effective: active, history, setupClosed: process.env.SUPDANCE_CONFIG_SETUP === 'true',
      source: active ? 'database' : 'environment', editableFields: fields, environmentFields: Object.keys(this.fallback().values),
      webhookUrl: process.env.NEXT_PUBLIC_BACKEND_URL ? process.env.NEXT_PUBLIC_BACKEND_URL.replace(/\/$/, '') + '/stripe' : null };
  }

  async check(values: MerchantFields, environment: string) {
    if (!/^whsec_[A-Za-z0-9]+$/.test(values.STRIPE_SIGNING_KEY || '')) throw new BadRequestException('Webhook signing key is incomplete');
    const result = await inspectStripeCatalog(stripeClient(values.STRIPE_SECRET_KEY), { ...values, SUPDANCE_CONFIG_ENVIRONMENT: environment });
    if (!result.ready) throw new BadRequestException('Merchant validation failed: ' + result.status);
    return result.rows.map(row => row.priceId);
  }

  async change(action: string, actorId: string, body: Record<string, unknown>) {
    const scope = this.scope();
    if (!['draft', 'validate', ...effectiveActions].includes(action) || !body || Array.isArray(body) ||
      !Number.isSafeInteger(body.expectedVersion) || Number(body.expectedVersion) < 0) throw new BadRequestException('Invalid payment revision');
    const allowed = ['expectedVersion', ...(action === 'draft' ? ['values'] : action === 'rollback' ? ['sourceVersion'] : [])];
    if (action === 'activate' || action === 'rollback') allowed.push('revokePreviousSigner');
    if ('revokePreviousSigner' in body && typeof body.revokePreviousSigner !== 'boolean') throw new BadRequestException('Invalid signer rotation');
    if (Object.keys(body).some(k => !allowed.includes(k))) throw new BadRequestException('Unexpected payment field');
    if (!this.encryption.canEncrypt()) throw new ServiceUnavailableException('Encrypted writes are unavailable');
    const table = this.db.channelConfigRevision;
    const previous = await table.findFirst({ where: scope, orderBy: { version: 'desc' } });
    if ((previous?.version || 0) !== body.expectedVersion) throw new ConflictException('Payment configuration changed');
    if ((action === 'validate' && previous?.action !== 'draft') || (action === 'activate' && previous?.action !== 'validate')) {
      throw new ConflictException('Validate the current payment draft before activation');
    }
    const current = await this.current();
    let source = previous;
    if (action === 'rollback') {
      if (!Number.isSafeInteger(body.sourceVersion) || Number(body.sourceVersion) < 1) throw new BadRequestException('Select an applied revision');
      source = await table.findFirst({ where: { ...scope, version: Number(body.sourceVersion), action: { in: ['activate', 'rollback'] } } });
      if (!source) throw new BadRequestException('Select an applied revision');
    }
    const payload: Payload = action === 'disable' ? { values: current.values, previousSigner: current.previousSigner, priceIds: current.priceIds } :
      source ? await this.unpack(source.ciphertext) : this.fallback();
    if (action === 'draft') {
      if (!body.values || typeof body.values !== 'object' || Array.isArray(body.values)) throw new BadRequestException('Invalid merchant fields');
      delete payload.priceIds;
      delete payload.previousSigner;
      for (const [key, val] of Object.entries(body.values)) {
        const field = fields.find(f => f === key);
        if (!field || (val !== null && (typeof val !== 'string' || !val.trim() || val.length > 4096))) throw new BadRequestException('Invalid merchant field');
        if (val === null) delete payload.values[field];
        else payload.values[field] = val.trim();
      }
    } else if (action !== 'disable') {
      if (current.values.STRIPE_ACCOUNT_ID && current.values.STRIPE_ACCOUNT_ID !== payload.values.STRIPE_ACCOUNT_ID) {
        throw new ConflictException('Changing merchant accounts requires a subscription migration');
      }
      // An existing env-only installation may predate the account-ID setting.
      if (!current.values.STRIPE_ACCOUNT_ID && current.values.STRIPE_SECRET_KEY &&
        current.values.STRIPE_SECRET_KEY !== payload.values.STRIPE_SECRET_KEY) {
        throw new ConflictException('Bind the existing merchant before rotating its API key');
      }
      const prices = await this.check(payload.values, scope.environment);
      if (action !== 'validate' && payload.priceIds && prices.some((id, i) => id !== payload.priceIds![i])) {
        throw new ConflictException('Prices changed since validation; validate a new draft');
      }
      payload.priceIds = prices;
      if (action !== 'validate') {
        const old = current.values.STRIPE_SIGNING_KEY;
        if (body.revokePreviousSigner === true) delete payload.previousSigner;
        else if (old && old !== payload.values.STRIPE_SIGNING_KEY) payload.previousSigner = { key: old, until: Date.now() + 24 * 60 * 60_000 };
        else payload.previousSigner = current.previousSigner;
      }
    }
    let ciphertext: string;
    try {
      ciphertext = await this.encryption.encrypt(JSON.stringify(payload));
      await this.unpack(ciphertext);
    } catch { throw new ServiceUnavailableException('Cannot persist encrypted payment credentials'); }
    try {
      return await table.create({ data: { ...scope, version: Number(body.expectedVersion) + 1, actorId, action, ciphertext,
        fields: Object.keys(payload.values), sourceVersion: (action === 'disable' ? current.version : source?.version) || null }, select: metadata });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Payment configuration changed');
      throw e;
    }
  }
}
