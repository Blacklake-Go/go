/** SaaS-only state binding. Callers keep the upstream self-hosted flow intact. */
export interface SupdanceOAuthRedis {
  set(
    key: string,
    value: string,
    mode: 'EX',
    seconds: number
  ): Promise<unknown>;
  eval(script: string, keys: number, ...args: string[]): Promise<unknown>;
}

export async function bindSupdanceOAuthProvider(
  redis: SupdanceOAuthRedis,
  state: string,
  provider: string
): Promise<void> {
  await redis.set(`supdance:oauth:provider:${state}`, provider, 'EX', 3600);
}

const consumeOAuth = `
  if redis.call('GET', KEYS[2]) ~= ARGV[1] then return nil end
  local organization = redis.call('GET', KEYS[3])
  local verifier = redis.call('GET', KEYS[1])
  if not organization or not verifier then return nil end
  redis.call('DEL', KEYS[1])
  return {verifier, organization}
`;

/**
 * Equivalent to GETDEL, with provider and organization checked in the same
 * atomic operation. A wrong-provider attempt does not consume a valid state.
 */
export async function consumeSupdanceOAuthState(
  redis: SupdanceOAuthRedis,
  state: string,
  provider: string
): Promise<{ verifier: string; organization: string } | null> {
  const result = await redis.eval(
    consumeOAuth,
    3,
    `login:${state}`,
    `supdance:oauth:provider:${state}`,
    `organization:${state}`,
    provider
  );
  return Array.isArray(result) && result.length === 2
    ? { verifier: String(result[0]), organization: String(result[1]) }
    : null;
}

export async function bindSupdancePageSelection(
  redis: SupdanceOAuthRedis,
  state: string,
  integrationId: string
): Promise<void> {
  await redis.set(
    `supdance:oauth:selection:${state}`,
    integrationId,
    'EX',
    3600
  );
}

const consumeSelection = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return nil end
  local organization = redis.call('GET', KEYS[2])
  if not organization then return nil end
  redis.call('DEL', KEYS[1])
  return organization
`;

/** A public page picker can only finalize the integration created by this OAuth. */
export async function consumeSupdancePageSelection(
  redis: SupdanceOAuthRedis,
  state: string,
  integrationId: string
): Promise<string | null> {
  const result = await redis.eval(
    consumeSelection,
    2,
    `supdance:oauth:selection:${state}`,
    `organization:${state}`,
    integrationId
  );
  return typeof result === 'string' && result ? result : null;
}
