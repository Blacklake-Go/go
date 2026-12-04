import { continueAsNew, log, proxyActivities, sleep } from '@temporalio/workflow';
import type { IntegrationsActivity } from '@gitroom/orchestrator/activities/integrations.activity';

const { auditHostedYouTubeAuthorizations } = proxyActivities<IntegrationsActivity>({
  startToCloseTimeout: '5 minutes',
  retry: { maximumAttempts: 2 },
});

export async function youtubeAuthorizationMaintenanceWorkflow(afterId?: string) {
  let nextId: string | undefined;
  try {
    const result = await auditHostedYouTubeAuthorizations(afterId);
    nextId = result.nextId;
    if (result.failed) {
      log.warn('YouTube authorizations could not be checked', { count: result.failed });
    }
  } catch {
    log.warn('YouTube authorization check failed; it will run again');
  }
  await sleep(nextId ? '1 minute' : '12 hours');
  await continueAsNew<typeof youtubeAuthorizationMaintenanceWorkflow>(nextId);
}
