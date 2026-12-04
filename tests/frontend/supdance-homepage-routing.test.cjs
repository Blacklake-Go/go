const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const test = require('node:test');
const ts = require('typescript');

require('next/dist/server/node-environment');
const { NextRequest } = require('next/server');
const {
  isRewrite,
  getRewrittenUrl,
  unstable_doesMiddlewareMatch,
} = require('next/experimental/testing/server');

const root = path.resolve(__dirname, '../..');
const aliases = {
  '@gitroom/helpers/': 'libraries/helpers/src/',
  '@gitroom/react/': 'libraries/react-shared-libraries/src/',
};
const loaded = new Map();

// Execute the actual TypeScript modules with the repo's path aliases. Next's
// request/response implementation is real; only RSC's import marker and the
// authenticated network dependency are replaced outside the Next runtime.
function loadSource(filename) {
  if (loaded.has(filename)) return loaded.get(filename).exports;
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  loaded.set(filename, module);
  const localRequire = (id) => {
    if (id === 'server-only') return {};
    if (id === '@gitroom/helpers/utils/internal.fetch') {
      return {
        internalFetch: async () => {
          throw new Error('Routing checks must not call the application API');
        },
      };
    }
    const alias = Object.keys(aliases).find((prefix) => id.startsWith(prefix));
    if (alias) {
      return loadSource(
        path.join(root, aliases[alias], `${id.slice(alias.length)}.ts`)
      );
    }
    return createRequire(filename)(id);
  };
  const run = vm.runInThisContext(
    `(function(require,module,exports,__dirname,__filename){${code}\n})`,
    { filename }
  );
  run(localRequire, module, module.exports, path.dirname(filename), filename);
  return module.exports;
}

const { proxy, config } = loadSource(
  path.join(root, 'apps/frontend/src/proxy.ts')
);
const { getSupdancePublicConfig, getWorkspaceStripeKey } = loadSource(
  path.join(root, 'apps/frontend/src/server/supdance-public-config.ts')
);
const { assertSupdanceSaasConfiguration, isSupdanceSaasEnabled } = loadSource(
  path.join(
    root,
    'libraries/helpers/src/configuration/supdance-saas.configuration.ts'
  )
);
const origin = 'https://go.example.test';
const request = (url, headers) => new NextRequest(origin + url, { headers });
const envKeys = [
  'SUPDANCE_SAAS_MODE',
  'SUPDANCE_PUBLIC_SITE',
  'FRONTEND_URL',
  'IS_GENERAL',
];

async function withEnvironment(values, run) {
  const saved = Object.fromEntries(
    envKeys.map((key) => [key, process.env[key]])
  );
  const env = { FRONTEND_URL: origin, IS_GENERAL: 'true', ...values };
  for (const key of envKeys) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
  try {
    await run();
  } finally {
    for (const key of envKeys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

test('self-hosted root keeps login navigation unless homepage is explicitly enabled', async () => {
  for (const flag of [undefined, 'false', 'TRUE', '1']) {
    await withEnvironment({ SUPDANCE_PUBLIC_SITE: flag }, async () => {
      const response = await proxy(request('/'));
      assert.equal(isRewrite(response), false);
      assert.equal(new URL(response.headers.get('location')).pathname, '/auth');
    });
  }
});

test('homepage-only mode renders the anonymous root without requiring SaaS credentials', async () => {
  const env = {
    SUPDANCE_SAAS_MODE: 'false',
    SUPDANCE_PUBLIC_SITE: 'true',
  };
  assert.doesNotThrow(() => assertSupdanceSaasConfiguration(env));
  assert.equal(isSupdanceSaasEnabled(env), false);
  assert.equal((await getSupdancePublicConfig(env)).acceptingCustomers, false);
  assert.deepEqual((await getSupdancePublicConfig(env)).channels, []);
  await withEnvironment(env, async () => {
    const req = request('/?utm_source=campaign', { 'Accept-Language': 'fr' });
    const response = await proxy(req);
    assert.equal(isRewrite(response), true);
    assert.equal(
      getRewrittenUrl(response),
      origin + '/home?utm_source=campaign'
    );
    assert.equal(response.headers.get('location'), null);
    assert.equal(req.nextUrl.pathname, '/');
    assert.equal(
      response.headers.get('x-middleware-request-x-i18next-current-language'),
      'fr'
    );
    assert.equal(response.headers.get('i18next'), 'fr');
  });
});

test('SaaS retains its homepage even when the independent flag is disabled', async () => {
  for (const flag of [undefined, 'false', 'true']) {
    await withEnvironment(
      { SUPDANCE_SAAS_MODE: 'true', SUPDANCE_PUBLIC_SITE: flag },
      async () => {
        const response = await proxy(request('/'));
        assert.equal(getRewrittenUrl(response), origin + '/home');
      }
    );
  }
});

test('root invitation, provider and login-return parameters keep their auth flow', async () => {
  for (const mode of ['false', 'true']) {
    await withEnvironment(
      { SUPDANCE_SAAS_MODE: mode, SUPDANCE_PUBLIC_SITE: 'true' },
      async () => {
        for (const [key, value] of [
          ['org', 'synthetic-org'],
          ['provider', 'google'],
          ['returnUrl', origin + '/billing'],
        ]) {
          for (const parameterValue of [value, '']) {
            const query = new URLSearchParams({
              [key]: parameterValue,
              utm_source: 'invitation',
            });
            const response = await proxy(request('/?' + query));
            assert.equal(isRewrite(response), false, key);
            const login = new URL(response.headers.get('location'));
            assert.equal(login.pathname, '/auth', key);
            assert.equal(login.searchParams.get(key), parameterValue, key);
            assert.equal(login.searchParams.get('utm_source'), 'invitation');
          }
        }
      }
    );
  }
});

test('authenticated root keeps the existing workspace for every accepted auth transport', async () => {
  for (const saas of ['false', 'true']) {
    await withEnvironment(
      { SUPDANCE_SAAS_MODE: saas, SUPDANCE_PUBLIC_SITE: 'true' },
      async () => {
        for (const [url, headers] of [
          ['/', { cookie: 'auth=synthetic' }],
          ['/', { auth: 'synthetic' }],
          ['/?loggedAuth=synthetic', undefined],
        ]) {
          const response = await proxy(request(url, headers));
          assert.equal(isRewrite(response), false);
          assert.equal(
            new URL(response.headers.get('location')).pathname,
            '/launches'
          );
        }
        delete process.env.IS_GENERAL;
        const response = await proxy(
          request('/', { cookie: 'auth=synthetic' })
        );
        assert.equal(
          new URL(response.headers.get('location')).pathname,
          '/analytics'
        );
      }
    );
  }
});

test('public marketing paths stay exact and protected paths still require login', async () => {
  for (const env of [
    {},
    { SUPDANCE_PUBLIC_SITE: 'true' },
    { SUPDANCE_SAAS_MODE: 'true' },
  ]) {
    await withEnvironment(env, async () => {
      for (const url of ['/home', '/pricing?period=YEARLY']) {
        const response = await proxy(request(url));
        assert.equal(response.headers.get('x-middleware-next'), '1', url);
        assert.equal(response.headers.get('location'), null, url);
      }
      for (const url of [
        '/home/private',
        '/pricing/private',
        '/homepage',
        '/pricing-extra',
        '/launches',
        '/settings',
      ]) {
        const response = await proxy(request(url));
        assert.equal(isRewrite(response), false, url);
        assert.equal(
          new URL(response.headers.get('location')).pathname,
          '/auth',
          url
        );
      }
    });
  }
});

test('homepage-only mode does not enable SaaS billing return handling', async () => {
  for (const mode of [undefined, 'false']) {
    await withEnvironment(
      { SUPDANCE_SAAS_MODE: mode, SUPDANCE_PUBLIC_SITE: 'true' },
      async () => {
        const response = await proxy(
          request('/billing?plan=TEAM&period=YEARLY')
        );
        const login = new URL(response.headers.get('location'));
        assert.equal(login.pathname, '/auth');
        assert.equal(login.searchParams.has('returnUrl'), false);
        assert.equal(isRewrite(response), false);
      }
    );
  }
});

test('SaaS billing still validates selection and pins the login return origin', async () => {
  await withEnvironment(
    { SUPDANCE_SAAS_MODE: 'true', SUPDANCE_PUBLIC_SITE: 'false' },
    async () => {
      for (const [query, expected] of [
        ['plan=TEAM&period=YEARLY', '/billing?plan=TEAM&period=YEARLY'],
        ['plan=FREE&period=INVALID', '/billing'],
        ['view=history', '/billing?view=history'],
        ['cancel=true&plan=TEAM&period=YEARLY', '/billing?cancel=true&plan=TEAM&period=YEARLY'],
      ]) {
        const response = await proxy(
          request(`/billing?${query}&returnUrl=https://evil.example`)
        );
        const login = new URL(response.headers.get('location'));
        assert.equal(login.pathname, '/auth');
        assert.equal(login.searchParams.get('returnUrl'), origin + expected);
      }
    }
  );
});

test('the existing matcher includes page boundaries and excludes API and static files', () => {
  for (const url of ['/', '/home', '/pricing', '/home/private', '/billing']) {
    assert.equal(
      unstable_doesMiddlewareMatch({ config, nextConfig: {}, url }),
      true,
      url
    );
  }
  for (const url of [
    '/api/user/self',
    '/_next/static/app.js',
    '/supdance-go.svg',
  ]) {
    assert.equal(
      unstable_doesMiddlewareMatch({ config, nextConfig: {}, url }),
      false,
      url
    );
  }
});

test('stored channels come from the matching API environment and close on outage', async (t) => {
  const env = { SUPDANCE_SAAS_MODE: 'true', SUPDANCE_CONFIG_ENVIRONMENT: 'test',
    BACKEND_INTERNAL_URL: 'http://127.0.0.1:3000' };
  let state = { environment: 'test', channels: ['youtube'], acceptingCustomers: true };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.href, 'http://127.0.0.1:3000/public/channel-availability');
    assert.equal(options.cache, 'no-store');
    if (!state) throw new Error('fixture outage');
    return Response.json(state);
  });
  const result = await getSupdancePublicConfig(env);
  assert.deepEqual(result.channels, ['YouTube']);
  assert.equal(result.acceptingCustomers, true);
  assert.equal((await getSupdancePublicConfig({ ...env, SUPDANCE_CONFIG_SETUP: 'true' })).acceptingCustomers, false);
  for (const unavailable of [{ ...state, environment: 'live' }, { ...state, channels: ['constructor'] }, null]) {
    state = unavailable;
    const closed = await getSupdancePublicConfig(env);
    assert.equal(closed.acceptingCustomers, false);
    assert.deepEqual(closed.channels, []);
  }
});

test('workspace uses the active publishable key from its own stored environment', async t => {
  const env = { SUPDANCE_SAAS_MODE: 'true', SUPDANCE_CONFIG_ENVIRONMENT: 'test',
    STRIPE_PUBLISHABLE_KEY: 'pk_test_retired', BACKEND_INTERNAL_URL: 'http://127.0.0.1:3000' };
  let result = { environment: 'test', publishableKey: 'pk_test_active' };
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url.href, 'http://127.0.0.1:3000/public/payment-config');
    return Response.json(result);
  });
  assert.equal(await getWorkspaceStripeKey(env), 'pk_test_active');
  for (const bad of [{ environment:'live', publishableKey:'pk_live_wrong' },
    { environment:'test', publishableKey:'sk_test_shouldNeverReachBrowser' }, { environment:'test', publishableKey:null }]) {
    result = bad;
    assert.equal(await getWorkspaceStripeKey(env), '');
  }
});

test('expired checkout session resumes its read-only reference after login', async () => {
  await withEnvironment({SUPDANCE_SAAS_MODE:'true'}, async () => {
    const response = await proxy(request('/launches?check=fixture_8&trialStart=true&onboarding=true&ignored=1'));
    const login = new URL(response.headers.get('location'));
    assert.equal(login.pathname,'/auth');
    assert.equal(login.searchParams.get('returnUrl'),origin+'/launches?check=fixture_8&trialStart=true&onboarding=true');
  });
});

test('versioned public HTML starts closed even when the current merchant is open',async t=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return Response.json({environment:'test',channels:['youtube'],acceptingCustomers:true})});
  const result=await getSupdancePublicConfig({SUPDANCE_SAAS_MODE:'true',SUPDANCE_CONFIG_ENVIRONMENT:'test',SUPDANCE_PUBLIC_ASSET_PREFIX:'/go-public/r1'});
  assert.deepEqual(result.salesPolicy,{environment:'test',setupClosed:false});
  assert.equal(result.acceptingCustomers,false);
  assert.deepEqual(result.channels,[]);
  assert.equal(calls,0);
});
