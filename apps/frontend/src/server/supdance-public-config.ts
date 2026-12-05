import 'server-only';
import { parsePublicAvailability, type PublicAvailability, type PublicSalesEnvironment } from '@gitroom/helpers/supdance/public-availability';

import {
  getSupdanceCapabilities,
  type SupdanceCapabilities,
} from '@gitroom/helpers/configuration/supdance-capabilities';
import {
  getPublicChannelAvailability,
  isSupdanceSaasEnabled,
  usesStoredChannelConfig,
  type SupdanceSaasEnvironment,
} from '@gitroom/helpers/configuration/supdance-saas.configuration';

export interface SupdancePublicConfig {
  channels: string[];
  acceptingCustomers: boolean;
  reason: PublicAvailability['reason'];
  salesPolicy?: { environment: PublicSalesEnvironment; setupClosed: boolean };
  termsUrl?: string;
  privacyUrl?: string;
  sourceUrl: string;
  supportEmail?: string;
  capabilities: SupdanceCapabilities;
}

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
export async function getSupdancePublicConfig(
  env: SupdanceSaasEnvironment = process.env
): Promise<SupdancePublicConfig> {
  const salesPolicy = isSupdanceSaasEnabled(env) ? {
    environment: (usesStoredChannelConfig(env) ? env.SUPDANCE_CONFIG_ENVIRONMENT : null) as PublicSalesEnvironment,
    setupClosed: env.SUPDANCE_CONFIG_SETUP === 'true',
  } : undefined;
  let availability = parsePublicAvailability(null, null, true);
  if (!salesPolicy) {
    availability = parsePublicAvailability(getPublicChannelAvailability(env), null, true);
  } else if (!env.SUPDANCE_PUBLIC_ASSET_PREFIX) {
    try {
      const response = await fetch(new URL('public/channel-availability', (env.BACKEND_INTERNAL_URL || '').replace(/\/?$/, '/')), {
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3000),
      });
      if (response.ok) availability = parsePublicAvailability(await response.json(), salesPolicy.environment, salesPolicy.setupClosed);
    } catch { /* The public page stays closed when the API cannot be reached. */ }
  }
  return {
    ...availability, salesPolicy,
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

export async function getWorkspaceStripeKey(env: SupdanceSaasEnvironment = process.env): Promise<string> {
  if (!usesStoredChannelConfig(env)) return env.STRIPE_PUBLISHABLE_KEY || '';
  try {
    const response = await fetch(new URL('public/payment-config', (env.BACKEND_INTERNAL_URL || '').replace(/\/?$/, '/')), {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3000),
    });
    if (response.ok) {
      const result = await response.json();
      if (result.environment === env.SUPDANCE_CONFIG_ENVIRONMENT && typeof result.publishableKey === 'string' &&
        /^pk_(test|live)_[a-zA-Z0-9]+$/.exec(result.publishableKey)?.[1] === result.environment) return result.publishableKey;
    }
  } catch { /* No usable browser key while the payment configuration is unavailable. */ }
  return '';
}
