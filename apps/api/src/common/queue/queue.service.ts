import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqp from 'amqplib';

@Injectable()
export class QueueService implements OnModuleInit, OnModuleDestroy {
  private connection!: amqp.ChannelModel;
  private channel!: amqp.ConfirmChannel;
  private readonly consumerTags: string[] = [];
  private inFlight = 0;
  private closing = false;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit(): Promise<void> {
    this.connection = await amqp.connect(
      this.config.get<string>('RABBITMQ_URL', 'amqp://guest:guest@localhost:5672'),
    );
    // a broker restart closes us without an error. exit so the host starts us again, or nothing would be consumed
    this.connection.on('close', () => {
      if (this.closing) return;
      new Logger(QueueService.name).error('RabbitMQ closed the connection, exiting');
      process.exit(1);
    });
    this.channel = await this.connection.createConfirmChannel();
    await this.channel.prefetch(Number(this.config.get<string>('WORKER_PREFETCH', '4')));
    for (const queue of ['file.parse', 'rows.match']) {
      await this.channel.assertQueue(queue, { durable: true });
      await this.channel.assertQueue(`${queue}.retry`, {
        durable: true,
        arguments: {
          'x-message-ttl': 5000,
          'x-dead-letter-exchange': '',
          'x-dead-letter-routing-key': queue,
        },
      });
      await this.channel.assertQueue(`${queue}.dead`, { durable: true });
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.closing = true;
    for (const tag of this.consumerTags) {
      await this.channel.cancel(tag).catch(() => undefined);
    }
    const deadline = Date.now() + 15000;
    while (this.inFlight > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await this.channel?.close().catch(() => undefined);
    await this.connection?.close().catch(() => undefined);
  }

  async send(queue: string, payload: unknown, attempt = 1, error?: string): Promise<void> {
    const accepted = this.channel.sendToQueue(queue, Buffer.from(JSON.stringify(payload)), {
      persistent: true,
      contentType: 'application/json',
      headers: { 'x-attempt': attempt, ...(error ? { 'x-error': error } : {}) },
    });
    if (!accepted) await new Promise((resolve) => this.channel.once('drain', resolve));
  }

  async flush(): Promise<void> {
    await this.channel.waitForConfirms();
  }

  async publish(queue: string, payload: unknown): Promise<void> {
    await this.send(queue, payload);
    await this.flush();
  }

  async consume<T>(
    queue: string,
    handler: (payload: T) => Promise<unknown>,
    onDead: (payload: T, reason: string) => Promise<unknown>,
  ): Promise<void> {
    const { consumerTag } = await this.channel.consume(queue, async (message) => {
      if (!message) return;
      this.inFlight++;
      const attempt = Number(message.properties.headers?.['x-attempt'] ?? 1);
      let payload: T | undefined;
      try {
        payload = JSON.parse(message.content.toString()) as T;
        await handler(payload);
        this.channel.ack(message);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        try {
          if (payload === undefined) {
            this.channel.sendToQueue(`${queue}.dead`, message.content, {
              persistent: true,
              headers: { 'x-error': reason },
            });
          } else {
            const body = payload;
            // not dead until the run is marked failed, otherwise it would look like it's still running
            const dead = attempt >= 5 && await onDead(body, reason).then(() => true, () => false);
            await this.send(dead ? `${queue}.dead` : `${queue}.retry`, body, attempt + 1, reason);
          }
          await this.flush();
          this.channel.ack(message);
        } catch {
          this.channel.nack(message, false, true);
        }
      } finally {
        this.inFlight--;
      }
    });
    this.consumerTags.push(consumerTag);
  }
}
