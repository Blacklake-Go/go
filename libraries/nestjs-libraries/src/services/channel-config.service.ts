import { BadRequestException, ConflictException, Injectable, OnModuleInit, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma/prisma.service';
import { EncryptionService } from './encryption.service';

import { channelCredentialGroup, editableChannelFields, getSupdanceManagedProviders, hasCredentialSet,
  setHostedChannelsReady, supdanceManagedProviderCredentials, usesStoredChannelConfig } from '@gitroom/helpers/configuration/supdance-saas.configuration';
import { bindChannelReader, ChannelCredentialSnapshot, replaceChannelSnapshots } from './hosted-channel-credentials';

const channels = Object.keys(supdanceManagedProviderCredentials);
const applied = ['activate', 'rollback', 'disable'];
const metadata = { version: true, action: true, fields: true, actorId: true, createdAt: true, sourceVersion: true } as const;
type Credentials = Record<string, string>;

@Injectable()
export class ChannelConfigService implements OnModuleInit, OnModuleDestroy {
  private refresh?: ReturnType<typeof setInterval>;
  private refreshQueue = Promise.resolve();
  constructor(private db: PrismaService, private encryption: EncryptionService) {}

  async onModuleInit() {
    if (!usesStoredChannelConfig()) return;
    bindChannelReader((channel, connecting) => this.readCredentials(channel, connecting));
    await this.refreshReadiness();
    this.refresh = setInterval(() => void this.refreshReadiness(), 10_000);
    this.refresh.unref();
  }

  onModuleDestroy() {
    if (this.refresh) {
      clearInterval(this.refresh);
      bindChannelReader();
      setHostedChannelsReady([]);
    }
  }

  private refreshReadiness() {
    // Serialize refreshes so an older read cannot replace a newer activation.
    this.refreshQueue = this.refreshQueue.then(async () => {
      const rows = await this.db.channelConfigRevision.findMany({
        where: { environment: this.scope('youtube').environment, channel: { in: channels.map(channelCredentialGroup) }, action: { in: applied } },
        distinct: ['channel'], orderBy: [{ channel: 'asc' }, { version: 'desc' }],
        select: { channel: true, version: true, action: true, ciphertext: true },
      });
      const groups = new Map<string, ChannelCredentialSnapshot>();
      const unreadable = new Set<string>();
      for (const group of new Set(channels.map(channelCredentialGroup))) {
        const row = rows.find(item => item.channel === group);
        let values: Credentials = {};
        try {
          values = row ? await this.decrypt(row.ciphertext, group) : this.environmentValues(group);
        } catch {
          // Isolate corrupt configuration to its owning app; never fall back to env.
          unreadable.add(group);
          groups.set(group, { values: {}, version: row?.version || 0, configured: false, accepting: false });
          continue;
        }
        groups.set(group, { values, version: row?.version || 0, configured: hasCredentialSet(group, values),
          accepting: row?.action !== 'disable' });
      }
      const gmb = groups.get('gmb')!;
      if (!Object.keys(gmb.values).length && !unreadable.has('gmb')) {
        const google = groups.get('youtube')!;
        groups.set('gmb', { ...google, accepting: gmb.accepting && google.accepting, version: gmb.version });
      }
      const snapshots = new Map(channels.map(channel => [channel, groups.get(channelCredentialGroup(channel))!] as const));
      replaceChannelSnapshots(snapshots);
      setHostedChannelsReady(channels.filter(channel => snapshots.get(channel)!.configured && snapshots.get(channel)!.accepting));
    }).catch(() => {
      replaceChannelSnapshots(new Map());
      setHostedChannelsReady([]);
    });
    return this.refreshQueue;
  }

  private environmentValues(channel: string): Credentials {
    return Object.fromEntries(editableChannelFields(channel)
      .filter(key => process.env[key]?.trim()).map(key => [key, process.env[key]!]));
  }

  private scope(channel: string) {
    if (!channels.includes(channel)) throw new BadRequestException('Unsupported channel');
    const environment = process.env.SUPDANCE_CONFIG_ENVIRONMENT;
    if (process.env.SUPDANCE_SAAS_MODE !== 'true' || !['test', 'live'].includes(environment || '')) {
      throw new ServiceUnavailableException('Hosted channel configuration is not enabled');
    }
    return { environment: environment!, channel: channelCredentialGroup(channel) };
  }

  async describe(channel: string) {
    const scope = this.scope(channel);
    const [history, effective] = await this.db.$transaction([
      this.db.channelConfigRevision.findMany({ where: scope, select: metadata, orderBy: { version: 'desc' }, take: 20 }),
      this.db.channelConfigRevision.findFirst({ where: { ...scope, action: { in: applied } }, select: metadata, orderBy: { version: 'desc' } }),
    ]);
    return { ...scope, identifier: channel, editableFields: editableChannelFields(channel),
      sharedWith: channels.filter(id => id !== channel && channelCredentialGroup(id) === scope.channel), version: history[0]?.version || 0, source: effective ? 'database' : 'environment',
      environmentFields: editableChannelFields(channel).filter(key => !!process.env[key]?.trim()), effective, history };
  }

  private async decrypt(ciphertext: string, channel: string): Promise<Credentials> {
    try {
      if (!this.encryption.isEncrypted(ciphertext)) throw new Error();
      const data = JSON.parse(await this.encryption.decrypt(ciphertext));
      if (!data || Array.isArray(data) || typeof data !== 'object' ||
        Object.entries(data).some(([k, v]) => !editableChannelFields(channel).includes(k) || typeof v !== 'string')) throw new Error();
      return data;
    } catch {
      throw new ServiceUnavailableException('Stored channel credentials cannot be read');
    }
  }

  private async seal(values: Credentials, channel: string) {
    if (!this.encryption.canEncrypt()) throw new ServiceUnavailableException('Encrypted writes are unavailable');
    try {
      const ciphertext = await this.encryption.encrypt(JSON.stringify(values));
      await this.decrypt(ciphertext, channel);
      return ciphertext;
    } catch {
      throw new ServiceUnavailableException('Cannot persist encrypted credentials');
    }
  }

  async change(channel: string, action: string, actorId: string, body: Record<string, unknown>) {
    const scope = this.scope(channel);
    if (!['draft', 'validate', ...applied].includes(action) || !body || typeof body !== 'object' ||
      !Number.isSafeInteger(body.expectedVersion) || Number(body.expectedVersion) < 0) {
      throw new BadRequestException('Invalid revision request');
    }
    const allowed = ['expectedVersion', ...(action === 'draft' ? ['values'] : action === 'rollback' ? ['sourceVersion'] : [])];
    if (Object.keys(body).some(k => !allowed.includes(k))) throw new BadRequestException('Unexpected request field');
    const table = this.db.channelConfigRevision;
    const previous = await table.findFirst({ where: scope, orderBy: { version: 'desc' } });
    const version = previous?.version || 0;
    if (body.expectedVersion !== version) throw new ConflictException('Channel configuration changed');
    let source = previous;
    if (action === 'rollback' || action === 'disable') {
      if (action === 'rollback' && (!Number.isSafeInteger(body.sourceVersion) || Number(body.sourceVersion) < 1)) {
        throw new BadRequestException('Choose an applied revision');
      }
      source = await table.findFirst({ where: { ...scope,
        ...(action === 'rollback' ? { version: Number(body.sourceVersion) } : {}), action: { in: applied } },
        orderBy: { version: 'desc' } });
      if (action === 'rollback' && (!source || source.action === 'disable')) throw new BadRequestException('Select a previously active revision');
    }
    if ((action === 'validate' && previous?.action !== 'draft') ||
      (action === 'activate' && previous?.action !== 'validate')) throw new ConflictException('Validate the current draft before activation');

    const fields = editableChannelFields(channel);
    const values = source ? await this.decrypt(source.ciphertext, channel) : this.environmentValues(channel);
    if (action === 'draft') {
      const patch = body.values;
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new BadRequestException('Supply credential fields');
      for (const [key, val] of Object.entries(patch)) {
        if (!fields.some(k => k === key) || (val !== null && (typeof val !== 'string' || !val.trim() || val.length > 4096))) {
          throw new BadRequestException('Invalid credential field');
        }
        if (val === null) delete values[key];
        else values[key] = val.trim();
      }
    } else if (action !== 'disable' && !hasCredentialSet(channel, values)) {
      throw new BadRequestException('A complete credential set is required');
    }
    if (action === 'activate' || action === 'rollback') {
      const effective = await table.findFirst({ where: { ...scope, action: { in: applied } }, orderBy: { version: 'desc' } });
      let old = effective ? await this.decrypt(effective.ciphertext, channel) : this.environmentValues(channel);
      if (channel === 'gmb' && !Object.keys(old).length) {
        const google = await table.findFirst({ where: { ...this.scope('youtube'), action: { in: applied } }, orderBy: { version: 'desc' } });
        const inherited = google ? await this.decrypt(google.ciphertext, 'youtube') : this.environmentValues('youtube');
        old = { GOOGLE_GMB_CLIENT_ID: inherited.YOUTUBE_CLIENT_ID || '' };
      }
      const keys = supdanceManagedProviderCredentials[channel].map(set => set[0]);
      if (keys.some(key => old[key] && old[key] !== values[key]) ||
        (channel === 'x' && old.X_API_KEY && !old.X_OAUTH2_CLIENT_ID && values.X_OAUTH2_CLIENT_ID)) {
        throw new ConflictException('Changing the OAuth app requires a channel migration');
      }
    }
    const ciphertext = await this.seal(values, channel);
    try {
      // The compound primary key gives one winner even across API processes.
      const revision = await table.create({ data: { ...scope, version: version + 1, action, actorId, ciphertext,
        fields: Object.keys(values), sourceVersion: source?.version }, select: metadata });
      await this.refreshReadiness();
      return revision;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Channel configuration changed');
      throw error;
    }
  }

  // Existing grants keep their app credentials when onboarding is disabled.
  private async readCredentials(channel: string, connecting: boolean): Promise<Credentials> {
    const row = await this.db.channelConfigRevision.findFirst({ where: {
      ...this.scope(channel), action: { in: applied } }, orderBy: { version: 'desc' } });
    if (connecting && (row?.action === 'disable' || !getSupdanceManagedProviders().includes(channel) ||
        (process.env.HIDDEN_PROVIDERS || '').split(',').some(id => id.trim() === channel))) {
      throw new ServiceUnavailableException('New channel connections are paused');
    }
    const values = row ? await this.decrypt(row.ciphertext, channel) : this.environmentValues(channel);
    if (channel === 'gmb' && !Object.keys(values).length) {
      const google = await this.db.channelConfigRevision.findFirst({ where: { ...this.scope('youtube'), action: { in: applied } },
        orderBy: { version: 'desc' } });
      if (connecting && google?.action === 'disable') throw new ServiceUnavailableException('Shared Google application is paused');
      const inherited = google ? await this.decrypt(google.ciphertext, 'youtube') : this.environmentValues('youtube');
      if (hasCredentialSet('gmb', inherited)) return inherited;
    }
    if (!hasCredentialSet(channel, values)) throw new ServiceUnavailableException('Channel credentials are incomplete');
    return values;
  }
}
