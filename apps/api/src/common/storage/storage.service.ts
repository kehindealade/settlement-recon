import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from 'minio';
import { Readable } from 'stream';

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly client: Client;
  private readonly bucket: string;

  constructor(config: ConfigService) {
    this.bucket = config.get<string>('S3_BUCKET', 'settlements');
    this.client = new Client({
      endPoint: config.get<string>('S3_ENDPOINT', 'localhost'),
      port: Number(config.get<string>('S3_PORT', '9000')),
      useSSL: config.get<string>('S3_USE_SSL') === 'true',
      accessKey: config.get<string>('S3_ACCESS_KEY', 'minioadmin'),
      secretKey: config.get<string>('S3_SECRET_KEY', 'minioadmin'),
    });
  }

  async onModuleInit(): Promise<void> {
    if (await this.client.bucketExists(this.bucket)) return;
    try {
      await this.client.makeBucket(this.bucket);
    } catch (error) {
      if (!(await this.client.bucketExists(this.bucket))) throw error;
    }
  }

  async put(key: string, body: Buffer): Promise<void> {
    await this.client.putObject(this.bucket, key, body, body.length, { 'Content-Type': 'text/csv' });
  }

  get(key: string): Promise<Readable> {
    return this.client.getObject(this.bucket, key);
  }
}
