import { Redis } from 'ioredis';

// Create a mock Redis implementation for testing environments
class MockRedis {
  private data = new Map<string, any>();
  private expirations = new Map<string, number>();

  private read(key: string) {
    const deadline = this.expirations.get(key);
    if (deadline !== undefined && Date.now() >= deadline) {
      this.data.delete(key);
      this.expirations.delete(key);
    }
    return this.data.get(key);
  }

  async get(key: string) {
    return this.read(key);
  }

  async getdel(key: string) {
    const value = this.read(key);
    this.data.delete(key);
    this.expirations.delete(key);
    return value;
  }

  async set(
    key: string,
    value: any,
    unit?: 'EX' | 'PX',
    ttl?: number,
    condition?: 'NX'
  ) {
    if (condition === 'NX' && this.read(key) !== undefined) {
      return null;
    }
    this.data.set(key, value);
    if (unit && ttl !== undefined) {
      this.expirations.set(key, Date.now() + ttl * (unit === 'EX' ? 1000 : 1));
    } else {
      this.expirations.delete(key);
    }
    return 'OK';
  }

  async del(key: string) {
    this.expirations.delete(key);
    return Number(this.data.delete(key));
  }

  async rpush(key: string, value: any) {
    this.data.set(key, [...(this.data.get(key) || []), value]);
    return this.data.get(key).length;
  }

  async lrange(key: string, start: number, end: number) {
    const list = this.data.get(key) || [];
    return list.slice(start, end === -1 ? undefined : end + 1);
  }

  async expire() {
    return 1;
  }

  // Add other Redis methods as needed for your tests
}

// Use real Redis if REDIS_URL is defined, otherwise use MockRedis
export const ioRedis = process.env.REDIS_URL
  ? new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: null,
      connectTimeout: 10000,
    })
  : (new MockRedis() as unknown as Redis); // Type cast to Redis to maintain interface compatibility
