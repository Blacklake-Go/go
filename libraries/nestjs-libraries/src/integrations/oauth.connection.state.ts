interface OAuthRedis {
  set(
    key: string,
    value: string,
    unit: 'EX',
    seconds: number,
    condition: 'NX'
  ): Promise<'OK' | null>;
  set(key: string, value: string, unit: 'EX', seconds: number): Promise<'OK'>;
  get(key: string): Promise<string | null>;
  getdel(key: string): Promise<string | null>;
  eval(script: string, keys: number, ...args: string[]): Promise<unknown>;
  del(key: string): Promise<number>;
}

const connectionTtl = 3600;

type ConnectionState = {
  organizationId: string;
  codeVerifier: string;
  details?: string;
  refresh?: string;
  onboarding?: boolean;
  returnURL?: string;
  webhookUrl?: string;
  hostedConsentId?: string;
};

type PageSelection = {
  organizationId: string;
  integrationId: string;
};

export async function registerOAuthState(
  redis: OAuthRedis,
  provider: string,
  state: string,
  connection: ConnectionState
) {
  if (
    !state ||
    !provider ||
    !connection.organizationId ||
    !connection.codeVerifier
  ) {
    throw new Error('Missing authorization context');
  }
  const saved = await redis.set(
    `oauthState:${provider}:${state}`,
    JSON.stringify(connection),
    'EX',
    connectionTtl,
    'NX'
  );
  if (!saved) {
    throw new Error('Authorization state already exists');
  }
}

export async function consumeOAuthState(
  redis: OAuthRedis,
  provider: string,
  state: string
): Promise<ConnectionState | null> {
  if (!state) {
    return null;
  }
  const record = await redis.getdel(`oauthState:${provider}:${state}`);
  return record ? JSON.parse(record) : null;
}

export async function registerPageSelection(
  redis: OAuthRedis,
  state: string,
  selection: PageSelection
) {
  await redis.set(
    `oauthPage:${state}`,
    JSON.stringify(selection),
    'EX',
    connectionTtl
  );
}

export async function loadPageSelection(
  redis: OAuthRedis,
  state: string,
  integrationId: string
): Promise<PageSelection | null> {
  if (typeof state !== 'string' || !state) {
    return null;
  }
  const record = await redis.get(`oauthPage:${state}`);
  const selection: PageSelection | null = record ? JSON.parse(record) : null;
  return selection?.integrationId === integrationId ? selection : null;
}

const claimPageSelection = `
  local record = redis.call('GET', KEYS[1])
  if not record or cjson.decode(record).integrationId ~= ARGV[1] then
    return nil
  end
  redis.call('DEL', KEYS[1])
  return record
`;

export async function consumePageSelection(
  redis: OAuthRedis,
  state: string,
  integrationId: string
): Promise<PageSelection | null> {
  if (typeof state !== 'string' || !state) {
    return null;
  }
  const record = await redis.eval(
    claimPageSelection,
    1,
    `oauthPage:${state}`,
    integrationId
  );
  return typeof record === 'string' ? JSON.parse(record) : null;
}

export async function clearPageSelection(redis: OAuthRedis, state: string) {
  await redis.del(`oauthPage:${state}`);
}
