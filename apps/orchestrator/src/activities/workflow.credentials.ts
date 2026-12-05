import { Integration } from '@prisma/client';
import {
  EncryptionService,
  integrationEncryptedFields,
} from '@gitroom/nestjs-libraries/services/encryption.service';
import { AuthTokenDetails } from '@gitroom/nestjs-libraries/integrations/social/social.integrations.interface';

function writesProtectedCredentials(encryption: EncryptionService) {
  return (
    process.env.TEMPORAL_CREDENTIALS_READ_ONLY !== 'true' &&
    encryption.canEncrypt()
  );
}

async function protectString(encryption: EncryptionService, value: string) {
  return writesProtectedCredentials(encryption) && value && !encryption.isEncrypted(value)
    ? encryption.encrypt(value)
    : value;
}

export async function protectWorkflowIntegration<T extends Integration | null>(
  encryption: EncryptionService,
  integration: T
): Promise<T> {
  if (!integration || !writesProtectedCredentials(encryption)) {
    return integration;
  }

  const protectedIntegration = { ...integration };
  for (const field of integrationEncryptedFields) {
    protectedIntegration[field] = await protectString(
      encryption,
      integration[field]
    );
  }
  return protectedIntegration;
}

export async function protectWorkflowRefresh(
  encryption: EncryptionService,
  refresh: AuthTokenDetails
): Promise<AuthTokenDetails> {
  const { refreshToken: _refreshToken, accessToken, ...metadata } = refresh;
  return {
    ...metadata,
    accessToken: await protectString(encryption, accessToken),
  };
}

export async function protectYoutubePending<
  T extends { status: string }
>(encryption: EncryptionService, provider: string, result: T): Promise<T> {
  if (provider !== 'youtube' || !('pendingData' in result)) {
    return result;
  }

  const data = result.pendingData;
  if (
    !data ||
    typeof data !== 'object' ||
    !('uploadUri' in data) ||
    typeof data.uploadUri !== 'string'
  ) {
    return result;
  }

  return {
    ...result,
    pendingData: { ...data, uploadUri: await protectString(encryption, data.uploadUri) },
  };
}

export async function readYoutubePending(
  encryption: EncryptionService,
  provider: string,
  data: any
) {
  if (provider !== 'youtube' || typeof data?.uploadUri !== 'string') {
    return data;
  }
  return { ...data, uploadUri: await encryption.decrypt(data.uploadUri) };
}
