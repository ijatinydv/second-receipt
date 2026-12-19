import { startReceiver, type CrashPoint } from './delivery.js';

const path = process.argv[2];
if (!path) throw new Error('database path required');
const crashPoint = process.argv[3] as CrashPoint | undefined;
const receiver = await startReceiver(path, 'correct', point => {
  if (crashPoint === point) process.exit(point === 'before-commit' ? 71 : 72);
});
if (process.send) process.send({ url: receiver.url });
process.on('disconnect', () => { void receiver.close().finally(() => process.exit(0)); });
