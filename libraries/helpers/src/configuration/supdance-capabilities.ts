/** Public booleans only. Never serialize the environment or credentials. */
export interface SupdanceCapabilities {
  ai: boolean;
  images: boolean;
  videos: boolean;
  clipping: boolean;
  editor: boolean;
}

export function getSupdanceCapabilities(
  env: Record<string, string | undefined> = process.env
): SupdanceCapabilities {
  const ai = !!env.OPENAI_API_KEY;
  const processor =
    env.STORAGE_PROVIDER === 'cloudflare' &&
    !!env.RUNPOD_API_KEY &&
    !!env.RUNPOD_ENDPOINT_ID;
  return {
    ai,
    images: ai,
    videos:
      !!env.EVOLINK_API_KEY ||
      (!!env.ELEVENSLABS_API_KEY && processor && ai && !!env.FAL_KEY),
    // Mirrors UploadFactory.clippingEnabled; normalization alone is not clipping.
    clipping:
      env.STORAGE_PROVIDER === 'cloudflare' &&
      !!env.RUNPOD_API_KEY &&
      !!env.RUNPOD_INGEST_ENDPOINT_ID &&
      !!env.RUNPOD_CLIPPER_ENDPOINT_ID &&
      !!env.DEEPGRAM_API_KEY &&
      ai,
    editor: !!env.NEXT_PUBLIC_POLOTNO,
  };
}
