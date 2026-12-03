import 'server-only';

import {
  getSupdanceCapabilities,
  type SupdanceCapabilities,
} from '@gitroom/helpers/configuration/supdance-capabilities';
import {
  getSupdanceConnectableProviders,
  getSupdanceSaasConfigurationIssues,
  isSupdanceSaasEnabled,
  type SupdanceSaasEnvironment,
} from '@gitroom/helpers/configuration/supdance-saas.configuration';

export interface SupdancePublicConfig {
  channels: string[];
  acceptingCustomers: boolean;
  termsUrl?: string;
  privacyUrl?: string;
  sourceUrl: string;
  supportEmail?: string;
  capabilities: SupdanceCapabilities;
}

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

function publicHttpsUrl(value?: string) {
  try {
    const url = new URL(value || '');
    return url.protocol === 'https:' && !url.username && !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

/** Only this explicit public projection may be passed to marketing components. */
export function getSupdancePublicConfig(
  env: SupdanceSaasEnvironment = process.env
): SupdancePublicConfig {
  const mode = isSupdanceSaasEnabled(env);
  const channels = mode ? getSupdanceConnectableProviders(env) : [];
  return {
    channels: [...new Set(channels.map((id) => providerNames[id] || id))],
    acceptingCustomers:
      mode &&
      channels.length > 0 &&
      getSupdanceSaasConfigurationIssues(env).length === 0,
    termsUrl: publicHttpsUrl(env.SUPDANCE_TERMS_URL),
    privacyUrl: publicHttpsUrl(env.SUPDANCE_PRIVACY_URL),
    sourceUrl:
      publicHttpsUrl(env.SUPDANCE_SOURCE_URL) ||
      'https://github.com/Blacklake-Go/go',
    supportEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
      env.SUPDANCE_SUPPORT_EMAIL || ''
    )
      ? env.SUPDANCE_SUPPORT_EMAIL
      : undefined,
    capabilities: getSupdanceCapabilities(env),
  };
}
