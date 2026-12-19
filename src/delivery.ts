import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { applyLatestIdOnly, applyMerchantScopedUnique, applySequence, createLedger, type Refund } from './ledger.js';

const MAX_BODY_BYTES = 4096;

function send(response: ServerResponse, status: number, message: string): void {
  response.statusCode = status;
  response.setHeader('content-type', 'application/json; charset=utf-8');
  response.end(JSON.stringify({ error: message }));
}

async function readRefund(request: IncomingMessage): Promise<Refund> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > MAX_BODY_BYTES) throw new RangeError('body too large');
    chunks.push(bytes);
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new SyntaxError('malformed JSON');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('invalid refund');
  const item = value as Record<string, unknown>;
  if (typeof item.refundId !== 'string' || item.refundId.length === 0 ||
      typeof item.merchantId !== 'string' || item.merchantId.length === 0 ||
      typeof item.orderId !== 'string' || item.orderId.length === 0 ||
      typeof item.amountCents !== 'number' || !Number.isSafeInteger(item.amountCents) || item.amountCents <= 0 ||
      Object.keys(item).some(key => !['refundId', 'merchantId', 'orderId', 'amountCents'].includes(key))) {
    throw new TypeError('invalid refund');
  }
  return { refundId: item.refundId, merchantId: item.merchantId, orderId: item.orderId, amountCents: item.amountCents };
}

export type CrashPoint = 'before-commit' | 'after-commit';

function handleRequest(request: IncomingMessage, response: ServerResponse, path: string, mode: 'faulty' | 'correct', crash?: (point: CrashPoint) => void): void {
  if (request.method !== 'POST' || request.url !== '/refund') {
    send(response, 404, 'not found');
    request.resume();
    return;
  }
  void readRefund(request).then(refund => {
    const db = createLedger(path, mode === 'correct');
    try {
      if (mode === 'correct') {
        const existing = db.prepare('SELECT amount_cents, order_id FROM refunds WHERE merchant_id = ? AND refund_id = ? LIMIT 1')
          .get(refund.merchantId, refund.refundId) as { amount_cents: number; order_id: string } | undefined;
        if (existing && (existing.amount_cents !== refund.amountCents || existing.order_id !== refund.orderId)) {
          send(response, 409, 'refund ID already exists with different order or amount');
          return;
        }
      }
      applySequence(db, [refund], mode === 'correct' ? applyMerchantScopedUnique : applyLatestIdOnly,
        crash ? () => crash('before-commit') : undefined);
      crash?.('after-commit');
      response.statusCode = 200;
      response.setHeader('content-type', 'application/json; charset=utf-8');
      response.end(JSON.stringify({ ok: true }));
    } finally {
      db.close();
    }
  }).catch(error => {
    if (response.headersSent) return;
    send(response, error instanceof RangeError ? 413 : error instanceof SyntaxError || error instanceof TypeError ? 400 : 500,
      error instanceof RangeError ? 'body too large' : error instanceof SyntaxError || error instanceof TypeError ? error.message : 'internal server error');
  });
}

export async function startReceiver(path: string, mode: 'faulty' | 'correct', crash?: (point: CrashPoint) => void): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((request, response) => handleRequest(request, response, path, mode, crash));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    throw new Error('receiver failed to bind');
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}
