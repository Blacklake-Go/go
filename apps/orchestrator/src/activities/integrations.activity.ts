import { Injectable } from '@nestjs/common';
import { Activity, ActivityMethod } from 'nestjs-temporal-core';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import { Integration } from '@prisma/client';
import { RefreshIntegrationService } from '@gitroom/nestjs-libraries/integrations/refresh.integration.service';

import { EncryptionService } from '@gitroom/nestjs-libraries/services/encryption.service';
import { protectWorkflowIntegration } from './workflow.credentials';

@Injectable()
@Activity()
export class IntegrationsActivity {
  constructor(
    private _integrationService: IntegrationService,
    private _refreshIntegrationService: RefreshIntegrationService,
    private _encryptionService: EncryptionService
  ) {}

  @ActivityMethod()
  async getIntegrationsById(id: string, orgId: string) {
    return protectWorkflowIntegration(
      this._encryptionService,
      await this._integrationService.getIntegrationById(orgId, id)
    );
  }

  async refreshToken(integration: Integration) {
    return this._refreshIntegrationService.refresh(
      await this._integrationService.decryptTokens(integration)
    );
  }

  @ActivityMethod()
  async encryptStoredTokens(afterId?: string) {
    return this._integrationService.encryptStoredTokens(afterId);
  }

  @ActivityMethod()
  auditHostedYouTubeAuthorizations(afterId?: string) {
    return this._integrationService.auditHostedYouTubeAuthorizations(afterId);
  }
}
