// A tiny RESP2 test client uses Node's standard library, so the real Redis Lua
// tests do not depend on installing the app's full frontend/AI dependency tree.
import { createConnection } from 'node:net';

function parse(buffer, start = 0) {
  const end = buffer.indexOf('\r\n', start);
  if (end < 0) return null;
  const marker = String.fromCharCode(buffer[start]);
  const text = buffer.toString('utf8', start + 1, end);
  let offset = end + 2;
  if (marker === '+') return { value: text, offset };
  if (marker === '-') return { value: new Error(text), offset };
  if (marker === ':') return { value: Number(text), offset };
  if (marker === '$') {
    const length = Number(text);
    if (length === -1) return { value: null, offset };
    if (buffer.length < offset + length + 2) return null;
    return {
      value: buffer.toString('utf8', offset, offset + length),
      offset: offset + length + 2,
    };
  }
  if (marker === '*') {
    if (Number(text) === -1) return { value: null, offset };
    const value = [];
    for (let i = 0; i < Number(text); i += 1) {
      const item = parse(buffer, offset);
      if (!item) return null;
      value.push(item.value);
      offset = item.offset;
    }
    return { value, offset };
  }
  throw new Error('Unsupported Redis test response');
}

export async function connectTestRedis(rawUrl) {
  const url = new URL(rawUrl);
  if (
    url.protocol !== 'redis:' ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/(?:\d+)?$/.test(url.pathname || '/')
  ) {
    throw new Error(
      'SUPDANCE_TEST_REDIS_URL must name a credential-free loopback test Redis'
    );
  }
  const socket = createConnection({
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port || 6379),
  });
  socket.setTimeout(5000, () =>
    socket.destroy(new Error('Test Redis connection timed out'))
  );
  let buffered = Buffer.alloc(0);
  const waiting = [];
  socket.on('data', (chunk) => {
    buffered = Buffer.concat([buffered, chunk]);
    for (;;) {
      const result = parse(buffered);
      if (!result) break;
      buffered = buffered.subarray(result.offset);
      const next = waiting.shift();
      if (!next) continue;
      if (result.value instanceof Error) next.reject(result.value);
      else next.resolve(result.value);
    }
  });
  socket.on('error', (error) => {
    for (const pending of waiting.splice(0)) pending.reject(error);
  });
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });
  const command = (...args) =>
    new Promise((resolve, reject) => {
      const parts = args.map((arg) => Buffer.from(String(arg)));
      const encoded = Buffer.concat([
        Buffer.from(`*${parts.length}\r\n`),
        ...parts.flatMap((part) => [
          Buffer.from(`$${part.length}\r\n`),
          part,
          Buffer.from('\r\n'),
        ]),
      ]);
      waiting.push({ resolve, reject });
      socket.write(encoded);
    });
  if (url.pathname.length > 1) await command('SELECT', url.pathname.slice(1));
  return {
    command,
    set: (...args) => command('SET', ...args),
    get: (key) => command('GET', key),
    getdel: (key) => command('GETDEL', key),
    del: (key) => command('DEL', key),
    eval: (...args) => command('EVAL', ...args),
    close: () => socket.end(),
  };
}
