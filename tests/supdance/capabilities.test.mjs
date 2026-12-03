import assert from 'node:assert/strict';
import test from 'node:test';
import { getSupdanceCapabilities } from '../../libraries/helpers/src/configuration/supdance-capabilities.ts';

test('an unconfigured service advertises no optional AI or editor features', () => {
  assert.deepEqual(getSupdanceCapabilities({}), {
    ai: false,
    images: false,
    videos: false,
    clipping: false,
    editor: false,
  });
});

test('the text/image service alone does not imply video generation or clipping', () => {
  assert.deepEqual(getSupdanceCapabilities({ OPENAI_API_KEY: 'test-only' }), {
    ai: true,
    images: true,
    videos: false,
    clipping: false,
    editor: false,
  });
});

test('Evolink independently enables the available video provider', () => {
  const actual = getSupdanceCapabilities({ EVOLINK_API_KEY: 'test-only' });
  assert.equal(actual.videos, true);
  assert.equal(actual.clipping, false);
  assert.equal(actual.images, false);
});

test('the composite video service requires every processing dependency', () => {
  const configured = {
    STORAGE_PROVIDER: 'cloudflare',
    RUNPOD_API_KEY: 'test-only',
    RUNPOD_ENDPOINT_ID: 'test-endpoint',
    OPENAI_API_KEY: 'test-only',
    ELEVENSLABS_API_KEY: 'test-only',
    FAL_KEY: 'test-only',
  };
  assert.equal(getSupdanceCapabilities(configured).videos, true);
  for (const dependency of Object.keys(configured)) {
    assert.equal(
      getSupdanceCapabilities({ ...configured, [dependency]: '' }).videos,
      false,
      dependency
    );
  }
});

test('normalization configuration does not promise the separate clipping pipeline', () => {
  const normalization = {
    STORAGE_PROVIDER: 'cloudflare',
    RUNPOD_API_KEY: 'test-only',
    RUNPOD_ENDPOINT_ID: 'test-endpoint',
    OPENAI_API_KEY: 'test-only',
  };
  assert.equal(getSupdanceCapabilities(normalization).clipping, false);
  const configured = {
    ...normalization,
    RUNPOD_INGEST_ENDPOINT_ID: 'test-ingest',
    RUNPOD_CLIPPER_ENDPOINT_ID: 'test-clipper',
    DEEPGRAM_API_KEY: 'test-only',
  };
  assert.equal(getSupdanceCapabilities(configured).clipping, true);
  for (const dependency of [
    'STORAGE_PROVIDER',
    'RUNPOD_API_KEY',
    'RUNPOD_INGEST_ENDPOINT_ID',
    'RUNPOD_CLIPPER_ENDPOINT_ID',
    'DEEPGRAM_API_KEY',
    'OPENAI_API_KEY',
  ]) {
    assert.equal(
      getSupdanceCapabilities({ ...configured, [dependency]: '' }).clipping,
      false,
      dependency
    );
  }
});

test('public capability results expose booleans, never credentials', () => {
  const result = getSupdanceCapabilities({
    NEXT_PUBLIC_POLOTNO: 'test-editor-key',
    OPENAI_API_KEY: 'test-secret',
  });
  assert.equal(result.editor, true);
  assert.ok(Object.values(result).every((value) => typeof value === 'boolean'));
  assert.ok(!JSON.stringify(result).includes('test-secret'));
});
