const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const directory = path.join(
  __dirname,
  '../../../libraries/nestjs-libraries/src/database/prisma/posts'
);
const methods = { metrics: { count() {} } };

function load(filename) {
  const source = fs.readFileSync(path.join(directory, filename), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const exports = {};
  vm.runInThisContext('(function(exports, require) {\n' + compiled + '\n})')(
    exports,
    (name) => {
      if (name === '@sentry/nestjs') return methods;
      if (name.startsWith('@gitroom/')) return {};
      return require(name);
    }
  );
  return exports;
}

const { PostsRepository } = load('posts.repository.ts');
const { PostsService } = load('posts.service.ts');

function fixture() {
  const rows = new Map();
  const locks = new Map();
  const starts = [];
  let sequence = 0;
  let failComment = false;

  const repository = Object.create(PostsRepository.prototype);
  repository.countPostsOfOtherOrganizations = async () => 0;
  repository._transaction = {
    model: {
      async $transaction(fn) {
        const changes = new Map();
        const completions = [];
        const view = () => new Map([...rows, ...changes]);
        const db = {
          async $queryRaw(strings, key, selection) {
            if (strings.join('').includes('FOR UPDATE')) {
              const [group, id] = selection.values;
              return [...view().values()].filter((row) =>
                row.organizationId === key && !row.deletedAt &&
                (row.group === group || row.id === id)
              );
            }
            assert.match(strings.join(''), /pg_advisory_xact_lock/);
            const previous = locks.get(key);
            let release;
            const pending = new Promise((resolve) => { release = resolve; });
            locks.set(key, pending);
            completions.push(() => {
              release();
              if (locks.get(key) === pending) locks.delete(key);
            });
            await previous;
          },
          post: {
            async findUnique({ where: { id } }) {
              return view().get(id) ?? null;
            },
            async findFirst({ where }) {
              const allRows = [...view().values()].filter(
                (row) => row.organizationId === where.organizationId
              );
              if (where.group) {
                return allRows.find((row) => row.group === where.group) ?? null;
              }
              return null;
            },
            async upsert({ where, create, update }) {
              if (failComment && create.parentPost?.connect) {
                throw new Error('isolated persistence failure');
              }
              const existing = view().get(where.id);
              const values = existing ? update : create;
              const id = existing?.id || create.id || 'db-' + ++sequence;
              const row = {
                ...existing,
                ...values,
                id,
                organizationId: values.organization.connect.id,
                integrationId: values.integration.connect.id,
                deletedAt: null,
              };
              changes.set(id, row);
              return row;
            },
            async updateMany() {},
          },
          tagsPosts: { async deleteMany() {} },
        };
        try {
          const result = await fn(db);
          for (const [id, row] of changes) rows.set(id, row);
          return result;
        } finally {
          for (const complete of completions) complete();
        }
      },
    },
  };
  repository.findDispatch = async () => null;
  repository.getPostState = async () => null;

  const service = Object.assign(Object.create(PostsService.prototype), {
    _postRepository: repository,
    _integrationManager: { getSocialIntegration: () => undefined },
    detachStaleAnchors: async () => {},
    startWorkflow: async (_queue, id) => { starts.push(id); },
  });

  function submit({ org = 'org', integration = 'channel', id = 'client-root',
                    group = 'temporary-group', type = 'now', channels = [integration] } = {}) {
    return service.createPost(org, {
      type,
      shortLink: false,
      date: '2026-04-09T12:00:00Z',
      tags: [],
      posts: channels.map((channel) => ({
        group,
        integration: { id: channel },
        settings: { __type: 'tiktok' },
        value: [
          { id, content: 'private fixture', image: [] },
          { id: 'client-comment', content: 'fixture reply', image: [] },
        ],
      })),
    }, 'WEB');
  }

  return { rows, starts, submit, failComment: (fail) => { failComment = fail; } };
}

test('concurrent first submissions and a replay after receipt only schedule once', async () => {
  const { rows, starts, submit } = fixture();
  const [first, retried] = await Promise.all([submit(), submit()]);
  assert.deepEqual(retried, first);
  assert.equal(rows.size, 2, 'one root and one comment');
  const [{ postId }] = first;
  assert.deepEqual(starts, [postId]);
  rows.set(postId, { ...rows.get(postId), state: 'PUBLISHED', releaseId: 'receipt' });
  assert.deepEqual(await submit(), first);
  assert.equal(rows.get(postId).state, 'PUBLISHED');
  assert.equal(rows.get(postId).releaseId, 'receipt');
  assert.deepEqual(starts, [postId]);
});

test('a failed thread transaction can be retried without a partial row', async () => {
  const { rows, starts, submit, failComment } = fixture();
  failComment(true);
  await assert.rejects(submit(), /persistence failure/);
  assert.equal(rows.size, 0);
  assert.equal(starts.length, 0);
  failComment(false);
  await submit();
  assert.equal(rows.size, 2);
  assert.equal(starts.length, 1);
});

test('client IDs are scoped to organization and channel', async () => {
  const { rows, starts, submit } = fixture();
  const receipts = await Promise.all([
    submit(), submit({ integration: 'other-channel' }), submit({ org: 'other-org' }),
  ]);
  assert.equal(new Set(receipts.map(([receipt]) => receipt.postId)).size, 3);
  assert.equal(rows.size, 6);
  assert.equal(starts.length, 3);
});

test('a saved root ID can still be edited and rescheduled explicitly', async () => {
  const { rows, starts, submit } = fixture();
  const [{ postId }] = await submit();
  const root = rows.get(postId);
  const rescheduled = await submit({ id: postId, group: root.group, type: 'schedule' });
  assert.equal(rescheduled[0].postId, postId);
  assert.deepEqual(starts, [postId, postId]);
});

test('a retry cannot revive a deleted submission', async () => {
  const { rows, starts, submit } = fixture();
  const [{ postId }] = await submit();
  rows.set(postId, { ...rows.get(postId), deletedAt: new Date() });
  await assert.rejects(submit(), (error) => error.getStatus() === 409);
  assert.deepEqual(starts, [postId]);
});

test('a retry puts newly persisted channels in the first retained batch', async () => {
  const { rows, starts, submit } = fixture();
  const [{ postId }] = await submit();
  const [retained, added] = await submit({ channels: ['channel', 'other-channel'] });
  assert.equal(retained.postId, postId);
  assert.ok(rows.get(postId).batchId);
  assert.equal(rows.get(added.postId).batchId, rows.get(postId).batchId);
  assert.deepEqual(starts, [postId, added.postId]);
});
