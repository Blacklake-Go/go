import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { Integration } from '@prisma/client';
import { IntegrationManager } from '@gitroom/nestjs-libraries/integrations/integration.manager';
import { sameRefreshCredentials, type IntegrationRefreshSnapshot } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.repository';
import { IntegrationService } from '@gitroom/nestjs-libraries/database/prisma/integrations/integration.service';
import {
  AuthTokenDetails,
  SocialProvider,
} from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';
import { TemporalService } from 'nestjs-temporal-core';
import { timer } from '@gitroom/helpers/utils/timer';
import { canMaintainHostedYouTubeAuthorizations } from '@gitroom/helpers/configuration/supdance-saas.configuration';
import { YouTubeRefreshTokenUnusable } from '@gitroom/nestjs-libraries/integrations/social/youtube.provider';

@Injectable()
export class RefreshIntegrationService {
  constructor(
    private _integrationManager: IntegrationManager,
    @Inject(forwardRef(() => IntegrationService))
    private _integrationService: IntegrationService,
    private _temporalService: TemporalService
  ) {}
  async refresh(
    integration: Integration,
    cause = '',
    auditYouTubeAuthorization = false
  ): Promise<false | AuthTokenDetails> {
    const provider = this._integrationManager.getSocialIntegration(
      integration.providerIdentifier
    );
    if (!provider) {
      return false;
    }
    const sharedLogin =
      !!provider.oneTimeToken &&
      !provider.isPageId?.(integration.rootInternalId || '');
    const snapshot = await this._integrationService.readRefreshSnapshot(
      integration,
      sharedLogin,
      auditYouTubeAuthorization
    );

    if (!snapshot || snapshot.channel.inBetweenSteps !== integration.inBetweenSteps) {
      return false;
    }
    const channel = snapshot.channel;
    if (!sameRefreshCredentials(channel, integration)) {
      return this.usableCredentials(channel);
    }
    if (!channel.refreshToken) {
      return false;
    }

    let refreshed: AuthTokenDetails;
    try {
      refreshed = await provider.refreshToken(channel.refreshToken);
    } catch (error) {
      const purge = channel.providerIdentifier === 'youtube' &&
        canMaintainHostedYouTubeAuthorizations() && error instanceof YouTubeRefreshTokenUnusable;
      if (auditYouTubeAuthorization && !purge) throw error;
      return this.retryOrFlag(snapshot, provider, error, cause, purge);
    }
    if (!refreshed?.accessToken) {
      if (auditYouTubeAuthorization) throw new Error('Google returned no access token');
      return this.retryOrFlag(snapshot, provider, undefined, cause);
    }

    if (
      channel.providerIdentifier === 'tiktok' &&
      refreshed.id !== channel.internalId
    ) {
      await this.flagProblem(
        snapshot,
        'refreshNeeded',
        'TikTok returned a different account'
      );
      return false;
    }

    if (provider.reConnect && channel.rootInternalId !== channel.internalId) {
      try {
        const page = await provider.reConnect(
          channel.rootInternalId,
          channel.internalId,
          refreshed.accessToken
        );
        refreshed = { ...refreshed, ...page };
      } catch {
        await this.flagProblem(snapshot, 'inBetweenSteps', cause);
        return false;
      }
    }

    const saved = await this._integrationService.saveRefreshedCredentials(
      snapshot,
      refreshed.accessToken,
      refreshed.refreshToken,
      refreshed.expiresIn
    );
    if (!saved) {
      return this.findWinner(channel);
    }
    return {
      ...refreshed,
      refreshToken: refreshed.refreshToken || channel.refreshToken,
    };
  }

  public async setBetweenSteps(integration: Integration, cause = '') {
    const snapshot = await this._integrationService.readRefreshSnapshot(
      integration
    );
    if (snapshot && sameRefreshCredentials(snapshot.channel, integration)) {
      await this.flagProblem(snapshot, 'inBetweenSteps', cause);
    }
  }

  public async startRefreshWorkflow(orgId: string, id: string, integration: SocialProvider) {
    if (!integration.refreshCron) {
      return false;
    }

    return this._temporalService.client
      .getRawClient()
      ?.workflow.start(`refreshTokenWorkflow`, {
        workflowId: `refresh_${id}`,
        args: [{integrationId: id, organizationId: orgId}],
        taskQueue: 'main',
        workflowIdConflictPolicy: 'TERMINATE_EXISTING',
      });
  }

  private usableCredentials(channel: Integration): false | AuthTokenDetails {
    const expiresIn = Math.floor(
      ((channel.tokenExpiration?.getTime() || 0) - Date.now()) / 1000
    );
    if (channel.refreshNeeded || !channel.token || expiresIn <= 0) {
      return false;
    }
    return {
      id: channel.internalId,
      name: channel.name,
      username: channel.profile || '',
      picture: channel.picture || '',
      accessToken: channel.token,
      refreshToken: channel.refreshToken,
      expiresIn,
    };
  }

  private async findWinner(channel: Integration): Promise<false | AuthTokenDetails> {
    const latest = await this._integrationService.readRefreshSnapshot(channel);
    if (
      !latest ||
      latest.channel.inBetweenSteps !== channel.inBetweenSteps ||
      sameRefreshCredentials(latest.channel, channel)
    ) {
      return false;
    }
    return this.usableCredentials(latest.channel);
  }

  private async retryOrFlag(
    snapshot: IntegrationRefreshSnapshot,
    provider: SocialProvider,
    error: unknown,
    cause: string,
    purge = false
  ): Promise<false | AuthTokenDetails> {
    // A provider can rotate the token before our other request has saved it.
    for (let attempt = 0; attempt < 3; attempt++) {
      const winner = await this.findWinner(snapshot.channel);
      if (winner) {
        return winner;
      }
      if (attempt < 2) {
        await timer(1000 * (attempt + 1));
      }
    }

    if (purge) {
      if (await this._integrationService.purgeInvalidHostedYouTubeAuthorization(snapshot)) {
        return false;
      }
      return this.findWinner(snapshot.channel);
    }

    if (await this.flagProblem(
      snapshot,
      'refreshNeeded',
      provider.refreshErrorMessage?.(error) || cause
    )) {
      return false;
    }
    return this.findWinner(snapshot.channel);
  }

  private async flagProblem(
    snapshot: IntegrationRefreshSnapshot,
    kind: 'refreshNeeded' | 'inBetweenSteps',
    cause: string
  ) {
    const flagged = await this._integrationService.markRefreshProblem(snapshot, kind);
    if (flagged) {
      const channel = snapshot.channel;
      await this._integrationService.informAboutRefreshError(
        channel.organizationId,
        channel,
        cause
      );
    }
    return flagged;
  }
}
