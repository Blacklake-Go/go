import { continueAsNew, log, proxyActivities, sleep } from '@temporalio/workflow';
import { PostActivity } from '@gitroom/orchestrator/activities/post.activity';

const { dispatchScheduledPosts } = proxyActivities<PostActivity>({
  startToCloseTimeout: '3 minutes',
  retry: { maximumAttempts: 2 },
});

export async function postDispatchWorkflow() {
  for (let cycle = 0; cycle < 120; cycle++) {
    try {
      await dispatchScheduledPosts();
    } catch {
      log.warn('Scheduled post handoff check failed; it will run again');
    }
    await sleep('30 seconds');
  }
  await continueAsNew<typeof postDispatchWorkflow>();
}
