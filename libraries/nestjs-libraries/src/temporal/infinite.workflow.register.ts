import { Global, Injectable, Logger, Module, OnModuleInit } from '@nestjs/common';
import { WorkflowExecutionAlreadyStartedError } from '@temporalio/client';
import { TemporalService } from 'nestjs-temporal-core';
import { canMaintainHostedYouTubeAuthorizations } from '@gitroom/helpers/configuration/supdance-saas.configuration';

@Injectable()
export class InfiniteWorkflowRegister implements OnModuleInit {
  private readonly logger = new Logger(InfiniteWorkflowRegister.name);
  constructor(private _temporalService: TemporalService) {}

  async onModuleInit(): Promise<void> {
    const durable = process.env.SUPDANCE_DURABLE_SCHEDULING === 'true';
    if (process.env.RUN_CRON || durable) {
      try {
        await this._temporalService.client.getRawClient().workflow.start(
          'postDispatchWorkflow',
          { workflowId: 'supdance-post-dispatch', taskQueue: 'main' }
        );
      } catch (error) {
        if (!(error instanceof WorkflowExecutionAlreadyStartedError)) {
          if (durable) throw error;
          this.logger.warn('Could not start the post dispatch workflow');
        }
      }
    }
    if (canMaintainHostedYouTubeAuthorizations()) {
      try {
        await this._temporalService.client.getRawClient().workflow.start(
          'youtubeAuthorizationMaintenanceWorkflow',
          { workflowId: 'supdance-youtube-authorization-maintenance', taskQueue: 'main' }
        );
      } catch (error) {
        if (!(error instanceof WorkflowExecutionAlreadyStartedError)) {
          this.logger.warn('Could not start the YouTube authorization maintenance workflow');
        }
      }
    }
    if (!!process.env.RUN_CRON) {
      try {
        await this._temporalService.client
          ?.getRawClient()
          ?.workflow?.start('missingPostWorkflow', {
            workflowId: 'missing-post-workflow',
            taskQueue: 'main',
          });
      } catch (err) {}

      try {
        await this._temporalService.client
          ?.getRawClient()
          ?.workflow?.start('automationCleanupWorkflow', {
            workflowId: 'automation-cleanup-workflow',
            taskQueue: 'main',
          });
      } catch (err) {}
    }
  }
}

@Global()
@Module({
  imports: [],
  controllers: [],
  providers: [InfiniteWorkflowRegister],
  get exports() {
    return this.providers;
  },
})
export class InfiniteWorkflowRegisterModule {}
