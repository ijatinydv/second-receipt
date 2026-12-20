import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traceFor, runCase } from '../src/campaign.js';
import { runBatch } from '../src/batch.js';
import { HOUR, LIMIT, nextSlice, timeLeft } from '../src/window.js';

test('virtual clock crosses all eight boundaries without running a shift', () => {
  let elapsed = 0;
  let completed = 0;
  for (let cycle=0; cycle<8; cycle++) {
    let batches = 0;
    while (timeLeft(cycle, elapsed, false) > 0) {
      const slice = nextSlice(LIMIT-2, completed, timeLeft(cycle, elapsed, false), false);
      assert.ok(slice);
      assert.equal(slice.start,(LIMIT-2+completed)%LIMIT);
      assert.ok(slice.start+slice.count <= LIMIT);
      completed += slice.count;
      elapsed += 60_000;
      batches++;
    }
    assert.equal(batches,60);
  }
  assert.equal(elapsed,8*HOUR);
  assert.equal(timeLeft(8,elapsed,false),0);
  assert.equal(nextSlice(0,6,1,true),undefined);
  assert.equal(nextSlice(0,0,0,false),undefined);
  assert.equal(nextSlice(0,LIMIT,1,false),undefined);
});

test('delivery histories are bounded, deterministic and distinct', () => {
  const sample = new Set(Array.from({length: 10000}, (_, i) => traceFor(i)));
  assert.equal(sample.size, 10000);
  assert.equal(traceFor(0), 'ABCD' + 'A'.repeat(12));
  assert.equal(traceFor(0xffffff).length, 16);
  assert.throws(() => traceFor(-1), RangeError);
  assert.throws(() => traceFor(0x1000000), RangeError);
  assert.throws(() => traceFor(0.1), RangeError);
});

test('a real paired replay records both requests and compares the independent manifest', async () => {
  const first = await runCase(0);
  assert.deepEqual(first,{index:0,trace:traceFor(0),requests:32,controlOk:true,missing:0,extra:1});
});

test('Omega respects case and time bounds without waiting', async () => {
  const done:number[] = [];
  await runBatch('test',10,2,Date.now()+30000,r => {
    assert.equal(r.controlOk,true);
    done.push(r.index);
  });
  await runBatch('test',12,2,Date.now()-1,()=>assert.fail('expired batch ran work'));
  assert.deepEqual(done,[10,11]);
});
