import { Queue } from 'bullmq';
import IORedis from 'ioredis';

export const DATA_SYNC_QUEUE = 'hs-data-sync';

export interface DataSyncJob {
  runId: string;
  source: string;
  params: Record<string, unknown>;
  triggeredById: string | null;
}

let queue: Queue<DataSyncJob> | null = null;

/** Producer used by the API. The worker process consumes the queue (src/worker.ts). */
export function dataSyncQueue(): Queue<DataSyncJob> {
  if (!queue) {
    const connection = new IORedis(process.env.REDIS_URL ?? 'redis://localhost:6379', { maxRetriesPerRequest: null, family: 0 });
    queue = new Queue<DataSyncJob>(DATA_SYNC_QUEUE, { connection });
  }
  return queue;
}
