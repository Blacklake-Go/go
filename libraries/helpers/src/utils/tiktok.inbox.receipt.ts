export function isTikTokInboxReceipt(
  provider: string | undefined,
  releaseId: string | null,
  releaseURL: string | null
): boolean {
  return (
    provider === 'tiktok' &&
    releaseId === 'missing' &&
    !!releaseURL?.startsWith('https://www.tiktok.com/messages?lang=en#')
  );
}
