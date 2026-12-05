import { ServiceUnavailableException } from '@nestjs/common';
import { usesStoredChannelConfig } from '@gitroom/helpers/configuration/supdance-saas.configuration';

export type ChannelCredentials = Readonly<Record<string, string | undefined>>;
export type ChannelCredentialSnapshot = {
  values: ChannelCredentials;
  accepting: boolean;
  version: number;
  configured: boolean;
};
type SnapshotReader = (channel: string, connecting: boolean) => Promise<ChannelCredentials>;

// Nest constructs the storage service; the registry also creates adapters outside Nest.
let reader: SnapshotReader | undefined;
let snapshots = new Map<string, ChannelCredentialSnapshot>();
let validUntil = 0;

export function bindChannelReader(next?: SnapshotReader) {
  reader = next;
  if (!next) replaceChannelSnapshots(new Map());
}
export function replaceChannelSnapshots(next: Map<string, ChannelCredentialSnapshot>) {
  snapshots = next;
  validUntil = Date.now() + 30_000;
}

export function channelCredentialEnvironment(channel: string): ChannelCredentials {
  if (!usesStoredChannelConfig()) return process.env;
  const snapshot = snapshots.get(channel);
  if (!snapshot?.configured || Date.now() >= validUntil) {
    throw new ServiceUnavailableException('Channel credentials are unavailable');
  }
  return snapshot.values;
}

export function supportsStoredXRefresh() {
  if (!usesStoredChannelConfig()) return !!(process.env.X_OAUTH2_CLIENT_ID && process.env.X_OAUTH2_CLIENT_SECRET);
  const snapshot = snapshots.get('x');
  return Date.now() < validUntil && !!(snapshot?.values.X_OAUTH2_CLIENT_ID && snapshot.values.X_OAUTH2_CLIENT_SECRET);
}

export async function readChannelCredentials(channel: string, connecting = false): Promise<ChannelCredentials> {
  if (!usesStoredChannelConfig()) return process.env;
  if (!reader) throw new ServiceUnavailableException('Hosted configuration is not ready');
  return reader(channel, connecting);
}
