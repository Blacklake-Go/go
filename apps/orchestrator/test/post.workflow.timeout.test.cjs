const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

class ActivityFailure extends Error {
  constructor(cause) {
    super('activity failed');
    this.cause = cause;
  }
}
class ApplicationFailure extends Error {
  constructor(type) {
    super(type);
    this.type = type;
  }
}
class TimeoutFailure extends Error {
  timeoutType = 'heartbeat';
}
const heartbeatTimeout = () => new ActivityFailure(new TimeoutFailure());
const successfulPublication = { id: 'local-post', postId: 'remote-post', releaseURL: 'https://example.test/post' };
const pendingPublication = { id: 'local-post', status: 'pending', pendingData: { publishId: 'remote-pending' } };
const finalizedPublication = { ...successfulPublication, status: 'completed' };

const inboxReceiptSource = fs.readFileSync(path.join(__dirname, '../../../libraries/helpers/src/utils/tiktok.inbox.receipt.ts'), 'utf8');
const inboxReceiptExports = {};
const inboxReceiptCode = ts.transpileModule(inboxReceiptSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
vm.runInThisContext('(function (exports) {\n' + inboxReceiptCode + '\n})')(inboxReceiptExports);

function loadWorkflow(overrides) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'workflows', 'post-workflows', 'post.workflow.v1.1.5.ts'), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const post = {
    id: 'local-post', state: 'QUEUE', publishDate: new Date(), organizationId: 'org',
    integration: { id: 'integration', name: 'sandbox', providerIdentifier: 'tiktok' },
    settings: '{}',
  };
  const calls = { publish: 0, finalize: 0, check: 0, changed: [], updated: [], refreshed: 0, comments: 0, webhooks: 0, plugs: 0, notices: [] };
  const activities = {
    getPost: async () => post,
    getPostsList: async () => overrides.comment ? [post, { ...post, id: 'local-comment' }] : [post],
    inAppNotification: async (_org, title) => { calls.notices.push(title); },
    isCommentable: async () => true,
    postComment: async () => { calls.comments++; return [successfulPublication]; },
    changeState: async (_id, state, reason) => { calls.changed.push({ state, reason }); },
    updatePost: async (_id, remoteId) => { calls.updated.push(remoteId); },
    sendWebhooks: async () => { calls.webhooks++; },
    internalPlugs: async () => { calls.plugs++; return []; },
    globalPlugs: async () => { calls.plugs++; return []; },
    refreshTokenWithCause: async () => { calls.refreshed++; return { accessToken: 'local-fixture' }; },
    postSocialPending: async () => {
      calls.publish++;
      return overrides.publish ? overrides.publish(calls.publish) : [successfulPublication];
    },
    checkPostStatus: async () => {
      calls.check++;
      return overrides.check ? overrides.check(calls.check) : finalizedPublication;
    },
    finalizePost: async () => {
      calls.finalize++;
      return overrides.finalize ? overrides.finalize(calls.finalize) : finalizedPublication;
    },
  };
  const imports = {
    '@temporalio/workflow': {
      ActivityFailure, ApplicationFailure, proxyActivities: () => activities,
      sleep: async () => {}, defineSignal: () => 'poke', setHandler: () => {},
    },
    '@gitroom/helpers/utils/tiktok.inbox.receipt': inboxReceiptExports,
    '@temporalio/common': { TimeoutFailure, TimeoutType: { HEARTBEAT: 'heartbeat' } },
    '@gitroom/nestjs-libraries/services/make.is': { makeId: () => 'unused' },
    '@gitroom/nestjs-libraries/temporal/temporal.search.attribute': { postId: 'postId' },
  };
  const exports = {};
  vm.runInThisContext('(function (exports, require) {\n' + compiled + '\n})')(exports, (name) => imports[name] ?? require(name));
  return {
    calls,
    run: () => exports.postWorkflowV115({ taskQueue: 'tiktok', organizationId: 'org', postId: post.id }),
  };
}

test('started publish with no persisted heartbeat is never submitted twice', async () => {
  const { calls, run } = loadWorkflow({
    publish: (attempt) => {
      if (attempt === 1) throw heartbeatTimeout();
      return [successfulPublication];
    },
  });
  await run();
  assert.equal(calls.publish, 1);
  assert.deepEqual(calls.changed, [{ state: 'ERROR', reason: 'Could not confirm the post status' }]);
  assert.deepEqual(calls.updated, []);
});

test('an unclassified transport error is reconciled without a second publish', async () => {
  const { calls, run } = loadWorkflow({
    publish: (attempt) => {
      if (attempt === 1) throw new Error('fake provider disconnected after receipt');
      return [successfulPublication];
    },
  });
  await run();
  assert.equal(calls.publish, 1);
  assert.deepEqual(calls.changed, [{ state: 'ERROR', reason: 'Could not confirm the post status' }]);
  assert.deepEqual(calls.updated, []);
});

test('unknown finalize outcome polls its receipt and does not finalize again', async () => {
  const { calls, run } = loadWorkflow({
    publish: () => [pendingPublication],
    check: (attempt) => attempt <= 2
      ? { status: 'ready', pendingData: pendingPublication.pendingData }
      : finalizedPublication,
    finalize: () => { throw heartbeatTimeout(); },
  });
  await run();
  assert.equal(calls.publish, 1);
  assert.equal(calls.finalize, 1);
  assert.equal(calls.check, 3);
  assert.deepEqual(calls.updated, ['remote-post']);
  assert.deepEqual(calls.changed, []);
});

test('unknown finalize without a conclusive receipt does not republish', async () => {
  const { calls, run } = loadWorkflow({
    publish: () => [pendingPublication],
    check: () => ({ status: 'ready', pendingData: pendingPublication.pendingData }),
    finalize: () => { throw heartbeatTimeout(); },
  });
  await run();
  assert.equal(calls.publish, 1);
  assert.equal(calls.finalize, 1);
  assert.ok(calls.check > 1);
  assert.deepEqual(calls.updated, []);
  assert.deepEqual(calls.changed, [{ state: 'ERROR', reason: 'Could not confirm the post status' }]);
});

test('explicit token rejection still refreshes credentials and retries', async () => {
  const { calls, run } = loadWorkflow({
    publish: (attempt) => {
      if (attempt === 1) throw new ActivityFailure(new ApplicationFailure('refresh_token'));
      return [successfulPublication];
    },
  });
  await run();
  assert.equal(calls.publish, 2);
  assert.equal(calls.refreshed, 1);
  assert.deepEqual(calls.updated, ['remote-post']);
});


test('TikTok inbox records delivery without live-post comments, automation or notifications', async () => {
  const { calls, run } = loadWorkflow({
    comment: true,
    publish: () => [pendingPublication],
    check: () => ({
      status: 'completed',
      postId: 'missing',
      releaseURL: 'https://www.tiktok.com/messages?lang=en#fixture_inbox_1',
    }),
  });
  await run();
  assert.equal(calls.publish, 1);
  assert.equal(calls.comments, 0);
  assert.equal(calls.webhooks, 0);
  assert.equal(calls.plugs, 0);
  assert.deepEqual(calls.updated, ['missing']);
  assert.deepEqual(calls.notices, ['Your draft was sent to the TikTok inbox']);
});

test('a real publication still triggers live-post downstream actions', async () => {
  const { calls, run } = loadWorkflow({ comment: true });
  await run();
  assert.equal(calls.publish, 1);
  assert.equal(calls.comments, 1);
  assert.equal(calls.webhooks, 1);
  assert.equal(calls.plugs, 2);
  assert.deepEqual(calls.notices, ['Your post has been published on Tiktok']);
});
