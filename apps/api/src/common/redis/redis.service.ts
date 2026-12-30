import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient } from 'redis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly client: ReturnType<typeof createClient>;

  constructor(config: ConfigService) {
    this.client = createClient({
      url: config.get<string>('REDIS_URL', 'redis://localhost:6379'),
      socket: {
        reconnectStrategy: (retries) =>
          retries >= 5 ? new Error('Redis unavailable') : Math.min(retries * 100, 1000),
      },
    });
    this.client.on('error', () => undefined);
  }

  async onModuleInit(): Promise<void> {
    await this.client.connect().catch(() => undefined);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.isOpen) {
      await this.client.quit();
    }
  }

  async getNumber(key: string): Promise<number> {
    if (!this.client.isReady) return 0;

    try {
      return Number((await this.client.get(key)) ?? 0);
    } catch {
      return 0;
    }
  }

  async remove(key: string): Promise<void> {
    if (!this.client.isReady) return;
    await this.client.del(key).catch(() => undefined);
  }

  async increment(key: string, seconds: number): Promise<void> {
    if (!this.client.isReady) return;

    try {
      await this.client.multi().incr(key).expire(key, seconds).exec();
    } catch {
      return;
    }
  }
}
