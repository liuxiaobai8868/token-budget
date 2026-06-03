'use strict';
/**
 * Self-contained test suite for token-budget.
 * Run: node test/test.js
 * Uses only node:assert — zero external dependencies.
 */

const assert = require('node:assert/strict');
const path = require('node:path');
const { createBudget, estimateTokens, BudgetExceededError } = require(
  path.join(__dirname, '..', 'index.js')
);

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    failed++;
  }
}

async function testAsync(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err.message}`);
    failed++;
  }
}

// ─── Suite 1: Basic accumulation ──────────────────────────────────────────────
console.log('\n[1] Basic accumulation');

test('initial state', () => {
  const b = createBudget(1000);
  assert.equal(b.total, 1000);
  assert.equal(b.spent(), 0);
  assert.equal(b.remaining(), 1000);
});

test('spend accumulates correctly', () => {
  const b = createBudget(1000);
  b.spend(100);
  b.spend(250);
  assert.equal(b.spent(), 350);
  assert.equal(b.remaining(), 650);
});

test('spend returns new cumulative total', () => {
  const b = createBudget(1000);
  const result = b.spend(400);
  assert.equal(result, 400);
});

test('spend(0) is a no-op', () => {
  const b = createBudget(1000);
  b.spend(500);
  const result = b.spend(0);
  assert.equal(result, 500);
  assert.equal(b.spent(), 500);
});

// ─── Suite 2: Budget exceeded ─────────────────────────────────────────────────
console.log('\n[2] BudgetExceededError');

test('spend over limit throws BudgetExceededError', () => {
  const b = createBudget(100);
  b.spend(90);
  assert.throws(
    () => b.spend(11),
    (err) => {
      assert.ok(err instanceof BudgetExceededError, 'should be BudgetExceededError');
      assert.equal(err.name, 'BudgetExceededError');
      assert.equal(err.spent, 90);
      assert.equal(err.total, 100);
      assert.equal(err.requested, 11);
      assert.equal(err.available, 10);
      return true;
    }
  );
});

test('spend exactly at limit succeeds', () => {
  const b = createBudget(100);
  b.spend(60);
  assert.doesNotThrow(() => b.spend(40));
  assert.equal(b.spent(), 100);
  assert.equal(b.remaining(), 0);
});

test('spent stays unchanged after failed spend', () => {
  const b = createBudget(100);
  b.spend(90);
  try { b.spend(20); } catch (_) { /* expected */ }
  assert.equal(b.spent(), 90);
});

test('spend single call exceeding total throws', () => {
  const b = createBudget(50);
  assert.throws(() => b.spend(51), BudgetExceededError);
});

// ─── Suite 3: canAfford ───────────────────────────────────────────────────────
console.log('\n[3] canAfford');

test('canAfford returns true when within budget', () => {
  const b = createBudget(1000);
  b.spend(500);
  assert.equal(b.canAfford(499), true);
});

test('canAfford returns true for exactly remaining', () => {
  const b = createBudget(1000);
  b.spend(600);
  assert.equal(b.canAfford(400), true);
});

test('canAfford returns false when over budget', () => {
  const b = createBudget(1000);
  b.spend(800);
  assert.equal(b.canAfford(201), false);
});

test('canAfford returns false for negative n', () => {
  const b = createBudget(1000);
  assert.equal(b.canAfford(-1), false);
});

test('canAfford returns true for 0', () => {
  const b = createBudget(1000);
  assert.equal(b.canAfford(0), true);
});

// ─── Suite 4: reset ───────────────────────────────────────────────────────────
console.log('\n[4] reset');

test('reset clears spent', () => {
  const b = createBudget(500);
  b.spend(300);
  b.reset();
  assert.equal(b.spent(), 0);
  assert.equal(b.remaining(), 500);
});

test('total unchanged after reset', () => {
  const b = createBudget(500);
  b.spend(300);
  b.reset();
  assert.equal(b.total, 500);
});

test('can spend again after reset', () => {
  const b = createBudget(100);
  b.spend(100);
  b.reset();
  assert.doesNotThrow(() => b.spend(100));
});

test('warn thresholds re-fire after reset', () => {
  let fires = 0;
  const b = createBudget(100, { onWarn: () => fires++ });
  b.spend(80); // fires 80%
  assert.equal(fires, 1);
  b.reset();
  b.spend(80); // should fire again
  assert.equal(fires, 2);
});

// ─── Suite 5: onWarn callback ─────────────────────────────────────────────────
console.log('\n[5] onWarn callback');

test('80% threshold fires once', () => {
  let fires = 0;
  const b = createBudget(100, { onWarn: (pct) => { fires++; assert.equal(pct, 0.80); } });
  b.spend(79);
  assert.equal(fires, 0);
  b.spend(1); // now at 80%
  assert.equal(fires, 1);
  b.spend(5); // still 80% threshold, already fired
  assert.equal(fires, 1);
});

test('95% threshold fires once', () => {
  let fired95 = false;
  const b = createBudget(100, {
    onWarn: (pct) => { if (pct === 0.95) fired95 = true; }
  });
  b.spend(95);
  assert.equal(fired95, true);
});

test('both thresholds fire independently', () => {
  const fired = [];
  const b = createBudget(100, { onWarn: (pct) => fired.push(pct) });
  b.spend(80);
  assert.deepEqual(fired, [0.80]);
  b.spend(15);
  assert.deepEqual(fired, [0.80, 0.95]);
});

test('no warn when no onWarn provided', () => {
  // Should not throw even without callback
  const b = createBudget(100);
  assert.doesNotThrow(() => { b.spend(80); b.spend(15); });
});

test('custom warnThresholds respected', () => {
  const fired = [];
  const b = createBudget(100, {
    onWarn: (pct) => fired.push(pct),
    warnThresholds: [0.5, 0.9],
  });
  b.spend(50);
  assert.deepEqual(fired, [0.5]);
  b.spend(40);
  assert.deepEqual(fired, [0.5, 0.9]);
});

// ─── Suite 6: estimateTokens ──────────────────────────────────────────────────
console.log('\n[6] estimateTokens');

test('empty string returns 0', () => {
  assert.equal(estimateTokens(''), 0);
});

test('ASCII text ~4 chars per token', () => {
  // "hello" = 5 chars → ceil(5/4) = 2
  assert.equal(estimateTokens('hello'), 2);
  // 40-char ASCII → ceil(40/4) = 10
  assert.equal(estimateTokens('a'.repeat(40)), 10);
});

test('CJK text ~1.5 chars per token', () => {
  // 3 CJK chars → ceil(3/1.5) = 2
  assert.equal(estimateTokens('你好啊'), 2);
  // 6 CJK chars → ceil(6/1.5) = 4
  assert.equal(estimateTokens('六个中文字符测试'), Math.ceil(8 / 1.5));
});

test('non-empty text returns at least 1', () => {
  assert.ok(estimateTokens('x') >= 1);
  assert.ok(estimateTokens('好') >= 1);
});

test('non-string input coerced', () => {
  assert.ok(typeof estimateTokens(123) === 'number');
  assert.ok(estimateTokens(123) >= 1);
});

// ─── Suite 7: Edge cases / input validation ───────────────────────────────────
console.log('\n[7] Edge cases & validation');

test('createBudget(0) throws', () => {
  assert.throws(() => createBudget(0), RangeError);
});

test('createBudget(-1) throws', () => {
  assert.throws(() => createBudget(-1), RangeError);
});

test('createBudget(Infinity) throws', () => {
  assert.throws(() => createBudget(Infinity), RangeError);
});

test('spend(-1) throws RangeError', () => {
  const b = createBudget(100);
  assert.throws(() => b.spend(-1), RangeError);
});

test('spend(NaN) throws RangeError', () => {
  const b = createBudget(100);
  assert.throws(() => b.spend(NaN), RangeError);
});

test('spend(Infinity) throws RangeError', () => {
  const b = createBudget(100);
  assert.throws(() => b.spend(Infinity), RangeError);
});

test('BudgetExceededError is instanceof Error', () => {
  const b = createBudget(10);
  let caught = null;
  try { b.spend(11); } catch (e) { caught = e; }
  assert.ok(caught instanceof Error);
  assert.ok(caught instanceof BudgetExceededError);
});

test('error message contains key numbers', () => {
  const b = createBudget(100);
  b.spend(90);
  let msg = '';
  try { b.spend(20); } catch (e) { msg = e.message; }
  assert.ok(msg.includes('20'), 'message should include requested');
  assert.ok(msg.includes('10'), 'message should include available');
});

// ─── Suite 7b: Fractional / float spend ───────────────────────────────────────
console.log('\n[7b] Fractional tokens');

test('fractional spend accumulates correctly', () => {
  const b = createBudget(10);
  b.spend(3.5);
  b.spend(3.5);
  assert.ok(Math.abs(b.spent() - 7.0) < 1e-9);
  assert.ok(Math.abs(b.remaining() - 3.0) < 1e-9);
});

test('fractional spend at exact limit allowed', () => {
  const b = createBudget(10);
  assert.doesNotThrow(() => { b.spend(5.5); b.spend(4.5); });
  assert.ok(Math.abs(b.remaining()) < 1e-9);
});

test('fractional spend over limit throws', () => {
  const b = createBudget(10);
  b.spend(9.9);
  assert.throws(() => b.spend(0.2), BudgetExceededError);
});

// ─── Suite 8: wrap() ──────────────────────────────────────────────────────────
async function runAsyncSuite() {
  console.log('\n[8] wrap()');

  await testAsync('wrap settles with real usage', async () => {
    const b = createBudget(1000);
    const fakeFn = async (prompt) => ({ text: 'ok', usage: { total_tokens: 42 } });
    const wrapped = b.wrap(fakeFn);
    await wrapped('hello world');
    assert.equal(b.spent(), 42);
  });

  await testAsync('wrap uses estimate when no usage in result', async () => {
    const b = createBudget(1000);
    const fakeFn = async (prompt) => ({ text: 'ok' });
    const wrapped = b.wrap(fakeFn, () => 99);
    await wrapped('anything');
    assert.equal(b.spent(), 99);
  });

  await testAsync('wrap throws BudgetExceededError before calling fn when unaffordable', async () => {
    const b = createBudget(50);
    b.spend(40);
    let called = false;
    const fakeFn = async () => { called = true; return {}; };
    const wrapped = b.wrap(fakeFn, () => 20);
    await assert.rejects(() => wrapped('x'), BudgetExceededError);
    assert.equal(called, false, 'fn should not have been called');
  });

  await testAsync('wrap supports totalTokens field', async () => {
    const b = createBudget(1000);
    const fakeFn = async () => ({ usage: { totalTokens: 77 } });
    const wrapped = b.wrap(fakeFn, () => 5);
    await wrapped();
    assert.equal(b.spent(), 77);
  });

  // ─── Results ────────────────────────────────────────────────────────────────
  console.log(`\n${'─'.repeat(40)}`);
  console.log(`Results: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.error('FAIL');
    process.exit(1);
  } else {
    console.log('All tests passed.');
  }
}

runAsyncSuite().catch(err => { console.error(err); process.exit(1); });
