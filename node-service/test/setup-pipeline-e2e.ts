/** Pipeline e2e: real BullMQ + worker. Must run before AppModule import. */
process.env.VERTAX_DISABLE_QUEUE = '0';
// Isolate from local/dev queue on Redis DB 0 — set before QueueModule.forRoot().
process.env.REDIS_URL = 'redis://127.0.0.1:6380/15';
