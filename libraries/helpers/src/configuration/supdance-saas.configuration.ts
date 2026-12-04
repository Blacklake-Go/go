/**
 * SupDance's opt-in deployment policy. Keep this separate from the upstream
 * self-hosted defaults: a missing Stripe key must never turn a hosted service
 * into the unrestricted self-hosted edition.
 *
 * This checks configuration, not platform approval or live credential validity.
 * Operators add a provider to the allowlist only after their app is ready for
 * public use. No secret values are returned in diagnostics.
 */
export type SupdanceSaasEnvironment = Record<string, string | undefined>;

// Each inner array is one complete credential set. GMB can intentionally reuse
// the Google/YouTube application, as supported by its upstream adapter.
export const supdanceManagedProviderCredentials: Record<
  string,
  readonly (readonly string[])[]
> = {
  x: [
    ['X_OAUTH2_CLIENT_ID', 'X_OAUTH2_CLIENT_SECRET'],
    ['X_API_KEY', 'X_API_SECRET'],
  ],
  facebook: [['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET']],
  instagram: [['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET']],
  'instagram-standalone': [['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET']],
  threads: [['THREADS_APP_ID', 'THREADS_APP_SECRET']],
  youtube: [['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET']],
  gmb: [
    ['GOOGLE_GMB_CLIENT_ID', 'GOOGLE_GMB_CLIENT_SECRET'],
    ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET'],
  ],
  linkedin: [['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET']],
  'linkedin-page': [['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET']],
  tiktok: [['TIKTOK_CLIENT_ID', 'TIKTOK_CLIENT_SECRET']],
  'tiktok-business': [
    ['TIKTOK_BUSINESS_CLIENT_ID', 'TIKTOK_BUSINESS_CLIENT_SECRET'],
  ],
  pinterest: [['PINTEREST_CLIENT_ID', 'PINTEREST_CLIENT_SECRET']],
  reddit: [['REDDIT_CLIENT_ID', 'REDDIT_CLIENT_SECRET']],
  discord: [
    ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_BOT_TOKEN_ID'],
  ],
  slack: [['SLACK_ID', 'SLACK_SECRET']],
  mastodon: [['MASTODON_CLIENT_ID', 'MASTODON_CLIENT_SECRET']],
  kick: [['KICK_CLIENT_ID', 'KICK_SECRET']],
  twitch: [['TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET']],
  tumblr: [['TUMBLR_CLIENT_ID', 'TUMBLR_CLIENT_SECRET']],
};

export function isSupdanceSaasEnabled(
  env: SupdanceSaasEnvironment = process.env
): boolean {
  return env.SUPDANCE_SAAS_MODE === 'true';
}

export function getSupdanceManagedProviders(
  env: SupdanceSaasEnvironment = process.env
): string[] {
  return Array.from(
    new Set(
      (env.SUPDANCE_MANAGED_PROVIDERS || '')
        .split(',')
        .map((provider) => provider.trim())
        .filter(Boolean)
    )
  );
}

function hasCredentialSet(
  provider: string,
  env: SupdanceSaasEnvironment
): boolean {
  if (provider === 'x' && (env.X_OAUTH2_CLIENT_ID || env.X_OAUTH2_CLIENT_SECRET)) {
    return !!env.X_OAUTH2_CLIENT_ID?.trim() && !!env.X_OAUTH2_CLIENT_SECRET?.trim();
  }

  // The upstream GMB adapter chooses ID and secret independently. A partial
  // override would mix credentials from two different Google applications.
  if (
    provider === 'gmb' &&
    !!env.GOOGLE_GMB_CLIENT_ID?.trim() !==
      !!env.GOOGLE_GMB_CLIENT_SECRET?.trim()
  ) {
    return false;
  }
  // Own-property lookup also rejects names such as "constructor"/"toString".
  return (
    Object.prototype.hasOwnProperty.call(
      supdanceManagedProviderCredentials,
      provider
    ) &&
    supdanceManagedProviderCredentials[provider].some((keys) =>
      keys.every((key) => !!env[key]?.trim())
    )
  );
}

export function isSupdanceManagedProvider(
  identifier: string,
  env: SupdanceSaasEnvironment = process.env
): boolean {
  if (!isSupdanceSaasEnabled(env)) {
    return true;
  }

  return (
    getSupdanceManagedProviders(env).includes(identifier) &&
    hasCredentialSet(identifier, env)
  );
}

export function getSupdanceConnectableProviders(
  env: SupdanceSaasEnvironment = process.env
): string[] {
  const hidden = (env.HIDDEN_PROVIDERS || '')
    .split(',')
    .map((provider) => provider.trim());
  return getSupdanceManagedProviders(env).filter(
    (provider) =>
      isSupdanceManagedProvider(provider, env) && !hidden.includes(provider)
  );
}

export function hasSupdanceManagedProviders(
  env: SupdanceSaasEnvironment = process.env
): boolean {
  return getSupdanceConnectableProviders(env).length > 0;
}

export function getSupdanceSaasConfigurationIssues(
  env: SupdanceSaasEnvironment = process.env
): string[] {
  const flag = env.SUPDANCE_SAAS_MODE;
  if (flag && flag !== 'true' && flag !== 'false') {
    return ['SUPDANCE_SAAS_MODE must be exactly true or false'];
  }
  if (!isSupdanceSaasEnabled(env)) {
    return [];
  }

  const issues: string[] = [];
  const requireValue = (key: string) => {
    if (!env[key]?.trim()) {
      issues.push(`${key} is required in SupDance SaaS mode`);
    }
  };

  const publishableMode = env.STRIPE_PUBLISHABLE_KEY?.match(
    /^pk_(test|live)_[A-Za-z0-9]+$/
  )?.[1];
  const secretMode = env.STRIPE_SECRET_KEY?.match(
    /^(?:sk|rk)_(test|live)_[A-Za-z0-9]+$/
  )?.[1];
  if (!publishableMode) {
    issues.push(
      'STRIPE_PUBLISHABLE_KEY must be a valid publishable-key format'
    );
  }
  if (!secretMode) {
    issues.push('STRIPE_SECRET_KEY must be a valid secret-key format');
  }
  if (publishableMode && secretMode && publishableMode !== secretMode) {
    issues.push('Stripe publishable and secret keys must use the same mode');
  }
  if (!/^whsec_[A-Za-z0-9]+$/.test(env.STRIPE_SIGNING_KEY || '')) {
    issues.push('STRIPE_SIGNING_KEY must be a valid webhook-secret format');
  }

  if ((env.JWT_SECRET || '').trim().length < 32) {
    issues.push('JWT_SECRET must contain at least 32 characters');
  }

  for (const [key, protocols] of [
    ['DATABASE_URL', ['postgres:', 'postgresql:']],
    ['REDIS_URL', ['redis:', 'rediss:']],
  ] as const) {
    try {
      if (
        !(protocols as readonly string[]).includes(
          new URL(env[key] || '').protocol
        )
      ) {
        throw new Error('Invalid service URL');
      }
    } catch {
      issues.push(`${key} must configure the required persistent service`);
    }
  }

  for (const key of [
    'FRONTEND_URL',
    'NEXT_PUBLIC_BACKEND_URL',
    'SUPDANCE_TERMS_URL',
    'SUPDANCE_PRIVACY_URL',
    'SUPDANCE_SOURCE_URL',
    ...(env.MAIN_URL ? ['MAIN_URL'] : []),
  ]) {
    try {
      const url = new URL(env[key] || '');
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        env[key]?.endsWith('/')
      ) {
        throw new Error('Invalid public URL');
      }
    } catch {
      issues.push(
        `${key} must be an HTTPS URL without credentials, query, fragment or trailing slash`
      );
    }
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.SUPDANCE_SUPPORT_EMAIL || '')) {
    issues.push('SUPDANCE_SUPPORT_EMAIL must configure a valid email address');
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.EMAIL_FROM_ADDRESS || '')) {
    issues.push('EMAIL_FROM_ADDRESS must configure a valid sender address');
  }
  requireValue('EMAIL_FROM_NAME');
  switch (env.EMAIL_PROVIDER) {
    case 'resend':
      requireValue('RESEND_API_KEY');
      break;
    case 'nodemailer': {
      for (const key of ['EMAIL_HOST', 'EMAIL_USER', 'EMAIL_PASS']) {
        requireValue(key);
      }
      const port = Number(env.EMAIL_PORT);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        issues.push('EMAIL_PORT must be a valid SMTP port');
      }
      if (env.EMAIL_SECURE !== 'true' && env.EMAIL_SECURE !== 'false') {
        issues.push('EMAIL_SECURE must be exactly true or false');
      }
      break;
    }
    case 'ses':
      requireValue('SES_REGION');
      if (!!env.SES_ACCESS_KEY?.trim() !== !!env.SES_SECRET_ACCESS_KEY?.trim()) {
        issues.push('Explicit SES access credentials must be supplied as a pair');
      }
      break;
    default:
      issues.push('EMAIL_PROVIDER must be resend, nodemailer or ses in SupDance SaaS mode');
  }

  // Upstream treats any non-empty NOT_SECURED value (including "false") as
  // opting out of its secure-cookie behavior.
  if (env.NOT_SECURED) {
    issues.push('NOT_SECURED must be unset in SupDance SaaS mode');
  }

  if (env.ENCRYPTION_READ_ONLY === 'true') {
    issues.push(
      'ENCRYPTION_READ_ONLY must be disabled before enabling SaaS mode'
    );
  }
  if (env.ENCRYPTION_PROVIDER === 'local') {
    const key = env.ENCRYPTION_KEY || '';
    const decoded = Buffer.from(key, 'base64');
    if (decoded.length !== 32 || decoded.toString('base64') !== key) {
      issues.push(
        'ENCRYPTION_KEY must be a canonical base64-encoded 32-byte key'
      );
    }
  } else if (env.ENCRYPTION_PROVIDER === 'aws-kms') {
    requireValue('ENCRYPTION_KMS_REGION');
    requireValue('ENCRYPTION_KMS_DATA_KEY');
    if (
      !!env.ENCRYPTION_KMS_ACCESS_KEY !== !!env.ENCRYPTION_KMS_SECRET_ACCESS_KEY
    ) {
      issues.push('Explicit KMS access credentials must be supplied as a pair');
    }
  } else {
    issues.push('ENCRYPTION_PROVIDER must be local or aws-kms in SaaS mode');
  }

  for (const provider of getSupdanceManagedProviders(env)) {
    if (
      !Object.prototype.hasOwnProperty.call(
        supdanceManagedProviderCredentials,
        provider
      )
    ) {
      issues.push(
        'SUPDANCE_MANAGED_PROVIDERS contains an unsupported provider identifier'
      );
    } else if (!hasCredentialSet(provider, env)) {
      const alternatives = supdanceManagedProviderCredentials[provider]
        .map((keys) => keys.join(' + '))
        .join(' or ');
      issues.push(`${provider} requires ${alternatives}`);
    }
  }

  return issues;
}

export function assertSupdanceSaasConfiguration(
  env: SupdanceSaasEnvironment = process.env
): void {
  const issues = getSupdanceSaasConfigurationIssues(env);
  if (issues.length) {
    throw new Error(
      `SupDance SaaS configuration is incomplete:\n- ${issues.join('\n- ')}`
    );
  }
}
