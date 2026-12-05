const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { PrismaClient } = require('@prisma/client');
const { Client, Connection } = require('@temporalio/client');
const { NativeConnection, Worker } = require('@temporalio/worker');

const dbUrl = new URL(process.env.DATABASE_URL);
assert.equal(dbUrl.hostname, '127.0.0.1');
assert.equal(dbUrl.pathname, '/supdance_dispatch_fixture');
assert.match(process.env.TEMPORAL_ADDRESS, /^127\.0\.0\.1:\d+$/);
assert.equal(process.env.SUPDANCE_DURABLE_SCHEDULING, 'true');

const { PostsRepository } = require('../dist/libraries/nestjs-libraries/src/database/prisma/posts/posts.repository');
const { PostsService } = require('../dist/libraries/nestjs-libraries/src/database/prisma/posts/posts.service');
const { ioRedis } = require('../dist/libraries/nestjs-libraries/src/redis/redis.service');
const db = new PrismaClient();
const model = { model: db };
const repo = new PostsRepository(model, model, model, model, model, model, null, model);
const service = Object.assign(Object.create(PostsService.prototype), {
  _postRepository: repo,
  logger: { warn() {} },
});
const address = process.env.TEMPORAL_ADDRESS;

async function run() {
  const connection = await Connection.connect({ address });
  const native = await NativeConnection.connect({ address });
  try {
    const client = new Client({ connection });
    const { customAttributes } = await connection.operatorService.listSearchAttributes({ namespace: 'default' });
    const missing = ['postId', 'organizationId'].filter((key) => !customAttributes[key]);
    if (missing.length) {
      await connection.operatorService.addSearchAttributes({
        namespace: 'default',
        searchAttributes: Object.fromEntries(missing.map((key) => [key, 1])),
      });
    }

    const org = await db.organization.create({ data: { name: 'Dispatch fixture' } });
    const channel = await db.integration.create({ data: {
      organizationId: org.id, internalId: randomUUID(), providerIdentifier: 'tiktok',
      name: 'Fixture channel', type: 'social', token: 'isolated-provider-fixture',
    } });
    const enqueue = async (date, interval) => {
      const { posts } = await repo.createOrUpdatePost('schedule', org.id, date.toISOString(), {
        integration: { id: channel.id }, settings: { __type: 'tiktok' },
        value: [{ id: randomUUID(), content: 'Scheduled fixture', image: [] }],
      }, [], 'WEB', interval);
      return posts[0];
    };
    const post = await enqueue(new Date(Date.now() - 1000), 1);
    assert.ok(post.dispatchRevision);
    service._temporalService = { client: { getRawClient: () => ({
      workflow: { start: async () => { throw new Error('fixture disconnect before handoff'); } },
    }) } };
    await assert.rejects(service.startWorkflow('tiktok', post.id, org.id, 'QUEUE'), /disconnect/);
    assert.equal((await repo.findDispatch(post.id, org.id)).dispatchStartedAt, null);

    service._temporalService = { client: { getRawClient: () => client } };
    const handle = client.workflow.getHandle(`post_${post.id}_${post.dispatchRevision}`);
    const recordStart = repo.recordDispatchStart.bind(repo);
    repo.recordDispatchStart = async () => { throw new Error('fixture start acknowledgement lost'); };
    await assert.rejects(
      service.startWorkflow('tiktok', post.id, org.id, 'QUEUE'),
      /acknowledgement lost/
    );
    const startedRun = (await handle.describe()).runId;
    repo.recordDispatchStart = recordStart;
    await Promise.all([service.dispatchScheduledPosts(), service.dispatchScheduledPosts()]);
    assert.equal((await handle.describe()).runId, startedRun);

    const canceled = await enqueue(new Date(Date.now() + 60_000));
    await assert.rejects(repo.changeScheduleState('another-org', canceled.id, 'DRAFT'), /Post not found/);
    const rescheduled = await repo.changeDate(org.id, canceled.id, new Date(Date.now() + 120_000).toISOString());
    assert.notEqual(rescheduled.dispatchRevision, canceled.dispatchRevision);
    await repo.changeScheduleState(org.id, canceled.id, 'DRAFT');
    assert.equal(await repo.findDispatch(canceled.id, org.id), null);

    let publications = 0;
    const worker = await Worker.create({
      connection: native,
      taskQueue: 'main',
      workflowsPath: resolve(__dirname, '../../orchestrator/dist/apps/orchestrator/src/workflows/post-workflows/post.workflow.v1.1.5.js'),
      activities: {
        claimScheduledPost: (orgId, claim) => repo.claimDispatch(claim.postId, orgId, claim.revision, claim.runId),
        finishScheduledPost: (orgId, claim, repeatAt) => repo.finishDispatch(
          claim.postId, orgId, claim.revision, claim.runId, repeatAt === undefined ? undefined : new Date(repeatAt)
        ),
        getPost: (organizationId, id) => db.post.findUnique({ where: { id, organizationId } }),
        getPostsList: async (organizationId, id) => [
          await db.post.findUnique({ where: { id, organizationId }, include: { integration: true } }),
        ],
        updatePost: (...args) => repo.updatePost(...args),
        inAppNotification: async () => {},
        sendWebhooks: async () => {},
      },
    });
    const providerWorker = await Worker.create({
      connection: native,
      taskQueue: 'tiktok',
      activities: {
        postSocialPending: async (_integration, [root], claim) => {
          assert.equal(await repo.canPublishDispatch(claim), true);
          await assert.rejects(repo.changeScheduleState(org.id, root.id, 'DRAFT'), /being published/);
          publications++;
          return [{ id: root.id, postId: 'receipt-from-fixture', releaseURL: 'https://example.test/post' }];
        },
        internalPlugs: async () => [],
        globalPlugs: async () => [],
      },
    });
    await providerWorker.runUntil(() => worker.runUntil(() => Promise.race([
      handle.result(),
      delay(20_000, null, { ref: false }).then(() => assert.fail('scheduled workflow did not finish')),
    ])));
    assert.equal(publications, 1);
    const repeat = await repo.findDispatch(post.id, org.id);
    assert.equal(repeat.state, 'PUBLISHED');
    assert.notEqual(repeat.dispatchRevision, post.dispatchRevision);
    assert.ok(+repeat.dispatchDueAt > Date.now());
    assert.equal(await repo.claimDispatch(post.id, org.id, post.dispatchRevision, 'stale-run'), false);

    const unknown = await enqueue(new Date(Date.now() - 1000));
    await service.startWorkflow('tiktok', unknown.id, org.id, 'QUEUE');
    assert.equal(await repo.claimDispatch(unknown.id, org.id, unknown.dispatchRevision, 'closed-run'), true);
    await client.workflow.getHandle(`post_${unknown.id}_${unknown.dispatchRevision}`).terminate();
    await db.post.update({
      where: { id: unknown.id },
      data: { dispatchStartedAt: new Date(Date.now() - 180_000) },
    });
    await service.dispatchScheduledPosts();
    assert.equal((await repo.getPostState(unknown.id)).state, 'ERROR');
    assert.equal(await repo.findDispatch(unknown.id, org.id), null);
    console.log('Database handoff, lost acknowledgement, single publication, repeat and cancellation verified');
  } finally {
    await native.close();
    await connection.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  ioRedis.disconnect?.();
  await db.$disconnect();
});
