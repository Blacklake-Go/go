import {
  getSupdanceConnectableProviders,
  getSupdanceSaasConfigurationIssues,
  isSupdanceSaasEnabled,
} from '@gitroom/helpers/configuration/supdance-saas.configuration';

const providerNames: Record<string, string> = {
  x: 'X',
  facebook: 'Facebook',
  instagram: 'Instagram',
  'instagram-standalone': 'Instagram',
  linkedin: 'LinkedIn',
  'linkedin-page': 'LinkedIn Page',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  threads: 'Threads',
  pinterest: 'Pinterest',
  reddit: 'Reddit',
  discord: 'Discord',
  slack: 'Slack',
  mastodon: 'Mastodon',
  twitch: 'Twitch',
  kick: 'Kick',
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

export function getSupdancePublicConfig() {
  const channels = isSupdanceSaasEnabled()
    ? getSupdanceConnectableProviders()
    : [];
  const supportEmail = process.env.SUPDANCE_SUPPORT_EMAIL;
  return {
    channels: [...new Set(channels.map((id) => providerNames[id] || id))],
    acceptingCustomers:
      channels.length > 0 && getSupdanceSaasConfigurationIssues().length === 0,
    termsUrl: publicHttpsUrl(process.env.SUPDANCE_TERMS_URL),
    privacyUrl: publicHttpsUrl(process.env.SUPDANCE_PRIVACY_URL),
    sourceUrl:
      publicHttpsUrl(process.env.SUPDANCE_SOURCE_URL) ||
      'https://github.com/Blacklake-Go/go',
    supportEmail:
      supportEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)
        ? supportEmail
        : undefined,
  };
}
