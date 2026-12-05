export type PublicSalesEnvironment = 'test' | 'live' | null;
export type PublicAvailability = {
  channels: string[];
  acceptingCustomers: boolean;
  reason: 'available' | 'no_channels' | 'paused' | 'unavailable';
};

const providerNames: Record<string, string> = {
  x: 'X',
  facebook: 'Facebook',
  instagram: 'Instagram',
  'instagram-standalone': 'Instagram',
  linkedin: 'LinkedIn',
  'linkedin-page': 'LinkedIn Page',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  'tiktok-business': 'TikTok Business',
  threads: 'Threads',
  pinterest: 'Pinterest',
  reddit: 'Reddit',
  discord: 'Discord',
  slack: 'Slack',
  mastodon: 'Mastodon',
  twitch: 'Twitch',
  kick: 'Kick',
  tumblr: 'Tumblr',
  gmb: 'Google Business',
};

export function parsePublicAvailability(value: unknown, expected: PublicSalesEnvironment, setupClosed: boolean): PublicAvailability {
  if (!value || typeof value !== 'object' || !('environment' in value) || value.environment !== expected ||
      !('channels' in value) || !Array.isArray(value.channels) || !('acceptingCustomers' in value) ||
      typeof value.acceptingCustomers !== 'boolean' ||
      !value.channels.every(id => typeof id === 'string' && Object.prototype.hasOwnProperty.call(providerNames, id))) {
    return {channels: [], acceptingCustomers: false, reason: 'unavailable'};
  }
  const channels = [...new Set<string>(value.channels.map(id => providerNames[id]))];
  const acceptingCustomers = !setupClosed && channels.length > 0 && value.acceptingCustomers;
  return {channels, acceptingCustomers, reason: acceptingCustomers ? 'available' : !channels.length ? 'no_channels' : 'paused'};
}
