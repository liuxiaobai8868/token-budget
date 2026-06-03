# token-budget

Hard token limits for AI agents and batch API callers.
Prevent runaway spend before it hits your invoice.

Zero dependencies · Node.js 18+ · CommonJS + ESM

---

## Install

```bash
npm install token-budget
```

Or copy `index.js` directly — it has no dependencies.

---

## Quick start

```js
const { createBudget, estimateTokens, BudgetExceededError } = require('token-budget');

const budget = createBudget(10_000, {
  onWarn: pct => console.warn(`Token budget at ${pct * 100}%`),
});

for (const prompt of prompts) {
  const est = estimateTokens(prompt);
  if (!budget.canAfford(est)) break; // skip rather than crash

  try {
    budget.spend(est);
    const result = await callLLM(prompt);
    // …
  } catch (err) {
    if (err instanceof BudgetExceededError) {
      console.error(err.message);
      // err.spent / err.total / err.requested / err.available
    }
  }
}
```

---

## API

### `createBudget(total, opts?)` → `Budget`

| Parameter | Type | Description |
|-----------|------|-------------|
| `total` | `number` | Hard token limit. Must be a positive finite number. |
| `opts.onWarn` | `(pct: number) => void` | Called once when spend reaches 80%, once more at 95%. Receives the threshold fraction. |
| `opts.warnThresholds` | `number[]` | Override default thresholds. Default: `[0.80, 0.95]`. |

---

### `budget.spend(n)` → `number`

Record `n` tokens of consumption. Returns the new cumulative total.

- Spending exactly up to the limit is allowed (`spent + n === total` is OK).
- Throws `BudgetExceededError` if `spent + n > total`.
- Throws `RangeError` if `n` is negative, `NaN`, or `Infinity`.

---

### `budget.canAfford(n)` → `boolean`

Returns `true` if spending `n` tokens would not exceed the budget.
Use this for a soft check before `spend()`.

---

### `budget.remaining()` → `number`

Tokens remaining (`total − spent`).

---

### `budget.spent()` → `number`

Cumulative tokens spent so far.

---

### `budget.total` → `number`

The hard limit set at creation. Read-only (by convention).

---

### `budget.reset()`

Resets cumulative spend to zero and re-arms all warn thresholds.
The limit (`total`) is unchanged.

---

### `budget.wrap(asyncFn, estimateFn?)` → `AsyncFunction`

Wraps an async function with budget enforcement.

**Before** the call: uses `estimateFn` (or `estimateTokens` on the first string
argument if omitted) to check `canAfford`. Throws `BudgetExceededError` without
calling `asyncFn` if the budget cannot cover the estimate.

**After** the call: if the result contains a `usage` object with `total_tokens`,
`totalTokens`, or `total` (integer field), that value is used for the actual
`spend()`; otherwise the estimate is spent.

```js
const callLLM = budget.wrap(
  (prompt) => openai.chat.completions.create({ messages: [{ role: 'user', content: prompt }] }),
  (prompt) => estimateTokens(prompt),
);

const result = await callLLM('Hello!');
// result.usage.total_tokens is automatically settled into the budget
```

---

### `estimateTokens(text)` → `number`

Rough heuristic token estimator. Good enough for pre-call budget checks.

| Character type | Rule |
|---------------|------|
| CJK / full-width | ~1.5 chars per token (conservative) |
| ASCII / Latin | ~4 chars per token (GPT rule-of-thumb) |

Returns `0` for empty strings. Always returns `≥ 1` for non-empty input.

**Note:** This is an intentional *over-estimate* to prevent surprise overruns.
For production accuracy, use your model's real tokenizer (e.g. `tiktoken`).

---

### `BudgetExceededError`

Extends `Error`. Properties:

| Property | Type | Description |
|----------|------|-------------|
| `name` | `string` | `"BudgetExceededError"` |
| `spent` | `number` | Tokens already spent before this call |
| `total` | `number` | Hard limit |
| `requested` | `number` | Tokens requested in this call |
| `available` | `number` | `total - spent` at time of error |
| `message` | `string` | Human-readable summary |

---

## ESM usage

```js
import { createBudget, estimateTokens, BudgetExceededError } from 'token-budget';
```

---

## Run the examples

```bash
node examples/basic.js
node examples/wrap-demo.js
```

---

## Test

```bash
npm test
# or
node test/test.js
```

---

---

# token-budget（中文说明）

给 AI agent 和批量 API 调用设**硬性 token 上限**，超限即抛错，防止意外爆预算。

零依赖 · Node.js 18+ · CommonJS + ESM 双模式

## 安装

```bash
npm install token-budget
```

## 快速上手

```js
const { createBudget, estimateTokens, BudgetExceededError } = require('token-budget');

// 设置 10,000 token 上限，80% 和 95% 时触发警告
const budget = createBudget(10_000, {
  onWarn: pct => console.warn(`已使用 ${pct * 100}% token 预算`),
});

for (const prompt of prompts) {
  const est = estimateTokens(prompt);
  if (!budget.canAfford(est)) break;  // 软检查，不够就跳过

  try {
    budget.spend(est);
    const result = await callLLM(prompt);
  } catch (err) {
    if (err instanceof BudgetExceededError) {
      // err.spent / err.total / err.requested / err.available
      console.error('超出预算：', err.message);
    }
  }
}
```

## 核心 API

| 方法 | 说明 |
|------|------|
| `createBudget(total, opts?)` | 创建预算对象，`opts.onWarn` 阈值回调（默认 80%/95%） |
| `budget.spend(n)` | 记录消耗，超限抛 `BudgetExceededError` |
| `budget.canAfford(n)` | 布尔软检查，不抛错 |
| `budget.remaining()` | 剩余 token 数 |
| `budget.spent()` | 已消耗 token 数 |
| `budget.reset()` | 重置计数（上限不变） |
| `budget.wrap(fn, estimateFn?)` | 包装异步函数，自动预检+结算 |
| `estimateTokens(text)` | 粗估 token 数（英文 chars/4，中文 chars/1.5） |

## 注意事项

- `estimateTokens` 是**有意高估**的启发式方法，降低超限风险。生产环境建议替换为模型官方 tokenizer。
- `spend()` 在消耗恰好等于上限时**不抛错**（`spent + n === total` 合法）。
- `wrap()` 在调用前预检失败时，**不会调用被包装函数**。
