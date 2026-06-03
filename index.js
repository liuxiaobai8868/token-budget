'use strict';

/**
 * @fileoverview token-budget — Hard token limits for AI agents and batch API callers.
 * Zero dependencies. Works with Node.js 18+, CommonJS and ESM.
 */

// ─── Error ────────────────────────────────────────────────────────────────────

/**
 * Thrown when a spend() call would exceed the configured total budget.
 */
class BudgetExceededError extends Error {
  /**
   * @param {object} info
   * @param {number} info.spent   - Tokens already spent before this call.
   * @param {number} info.total   - Hard limit.
   * @param {number} info.requested - Tokens requested in this call.
   */
  constructor({ spent, total, requested }) {
    const available = total - spent;
    super(
      `Token budget exceeded: requested ${requested}, but only ${available} remain ` +
      `(spent ${spent} / ${total} total).`
    );
    this.name = 'BudgetExceededError';
    this.spent = spent;
    this.total = total;
    this.requested = requested;
    this.available = available;
  }
}

// ─── Warn thresholds ──────────────────────────────────────────────────────────

const DEFAULT_WARN_THRESHOLDS = [0.80, 0.95];

// ─── Budget ───────────────────────────────────────────────────────────────────

/**
 * A token budget object returned by {@link createBudget}.
 */
class Budget {
  /**
   * @param {number} total - Maximum tokens allowed. Must be a positive integer.
   * @param {object} [opts]
   * @param {function(number): void} [opts.onWarn]
   *   Called once per threshold when cumulative spend crosses 80% or 95%.
   *   Receives the threshold fraction (0.80 or 0.95).
   * @param {number[]} [opts.warnThresholds]
   *   Override the default warn thresholds (default: [0.80, 0.95]).
   */
  constructor(total, opts = {}) {
    if (!Number.isFinite(total) || total <= 0) {
      throw new RangeError(`total must be a positive finite number, got: ${total}`);
    }

    /** @type {number} Hard token limit. */
    this.total = total;

    this._spent = 0;
    this._onWarn = typeof opts.onWarn === 'function' ? opts.onWarn : null;
    this._thresholds = Array.isArray(opts.warnThresholds)
      ? [...opts.warnThresholds].sort((a, b) => a - b)
      : [...DEFAULT_WARN_THRESHOLDS];
    // Track which thresholds have fired so each fires at most once.
    this._firedThresholds = new Set();
  }

  // ── Core API ────────────────────────────────────────────────────────────────

  /**
   * Record token consumption. Throws {@link BudgetExceededError} if the
   * requested amount would push cumulative spend past the hard limit.
   *
   * Spending exactly up to the limit (`spent + n === total`) is allowed.
   * Fractional values are accepted; the internal counter accumulates them
   * as floats. If you prefer integer-only accounting, pass `Math.ceil(n)`.
   *
   * @param {number} n - Tokens to spend. Must be a non-negative finite number.
   * @throws {RangeError} If `n` is negative, `NaN`, or `Infinity`.
   * @throws {BudgetExceededError} If `spent + n > total`.
   * @returns {number} New cumulative spent value after this call.
   */
  spend(n) {
    if (!Number.isFinite(n) || n < 0) {
      throw new RangeError(`spend() requires a non-negative finite number, got: ${n}`);
    }
    if (n === 0) return this._spent;

    if (this._spent + n > this.total) {
      throw new BudgetExceededError({
        spent: this._spent,
        total: this.total,
        requested: n,
      });
    }

    this._spent += n;
    this._checkWarn();
    return this._spent;
  }

  /**
   * Returns `true` if spending `n` tokens would stay within the budget
   * (i.e. `spent + n <= total`). Spending exactly the remaining amount
   * returns `true`.
   *
   * Returns `false` — without throwing — for invalid inputs (negative,
   * `NaN`, `Infinity`), so it is safe to use as a guard clause.
   *
   * @param {number} n - Token count to check.
   * @returns {boolean}
   */
  canAfford(n) {
    if (!Number.isFinite(n) || n < 0) return false;
    return this._spent + n <= this.total;
  }

  /**
   * @returns {number} Tokens remaining (total − spent). Never negative.
   */
  remaining() {
    return this.total - this._spent;
  }

  /**
   * @returns {number} Cumulative tokens spent so far.
   */
  spent() {
    return this._spent;
  }

  /**
   * Reset cumulative spend to zero and clear fired warn thresholds.
   * The budget limit (total) is unchanged.
   */
  reset() {
    this._spent = 0;
    this._firedThresholds.clear();
  }

  // ── Wrap helper ─────────────────────────────────────────────────────────────

  /**
   * Wrap an async function with budget enforcement.
   *
   * Before calling `asyncFn`, the wrapper uses `estimateFn` (or
   * {@link estimateTokens} if omitted) to check affordability.
   * After the call, if the result contains a `usage` object with
   * `total_tokens`, `totalTokens`, or `total` (integer), that value is
   * used for the actual spend; otherwise the estimate is spent.
   *
   * @template T
   * @param {function(...any): Promise<T>} asyncFn - The async function to wrap.
   * @param {function(...any): number} [estimateFn]
   *   A function that receives the same arguments as asyncFn and returns an
   *   estimated token count. Defaults to estimating from the first string arg.
   * @returns {function(...any): Promise<T>}
   */
  wrap(asyncFn, estimateFn) {
    const budget = this;
    return async function wrappedFn(...args) {
      const estimate = estimateFn
        ? estimateFn(...args)
        : estimateTokens(typeof args[0] === 'string' ? args[0] : String(args[0]));

      if (!budget.canAfford(estimate)) {
        throw new BudgetExceededError({
          spent: budget._spent,
          total: budget.total,
          requested: estimate,
        });
      }

      const result = await asyncFn(...args);

      // Settle with real usage if available.
      const usage = result && typeof result === 'object' ? result.usage : null;
      const actual =
        usage != null
          ? (typeof usage.total_tokens === 'number' ? usage.total_tokens
            : typeof usage.totalTokens === 'number' ? usage.totalTokens
            : typeof usage.total === 'number' ? usage.total
            : estimate)
          : estimate;

      budget.spend(actual);
      return result;
    };
  }

  // ── Internal ─────────────────────────────────────────────────────────────────

  /** @private */
  _checkWarn() {
    if (!this._onWarn) return;
    const pct = this._spent / this.total;
    for (const threshold of this._thresholds) {
      if (!this._firedThresholds.has(threshold) && pct >= threshold) {
        this._firedThresholds.add(threshold);
        this._onWarn(threshold);
      }
    }
  }
}

// ─── Factory ──────────────────────────────────────────────────────────────────

/**
 * Create a new token budget.
 *
 * @param {number} total - Hard token limit. Must be a positive finite number.
 * @param {object} [opts]
 * @param {function(number): void} [opts.onWarn]
 *   Called once when cumulative spend reaches 80%, and once more at 95%.
 *   Receives the threshold fraction as argument.
 * @param {number[]} [opts.warnThresholds]
 *   Custom threshold fractions (e.g. [0.5, 0.9]). Default: [0.80, 0.95].
 * @returns {Budget}
 *
 * @example
 * const budget = createBudget(10_000, {
 *   onWarn: pct => console.warn(`Token budget at ${pct * 100}%`),
 * });
 * budget.spend(500);
 * console.log(budget.remaining()); // 9500
 */
function createBudget(total, opts) {
  return new Budget(total, opts);
}

// ─── estimateTokens ───────────────────────────────────────────────────────────

// Rough CJK unicode ranges used for the heuristic below.
const CJK_PATTERN = /[　-鿿豈-﫿＀-￯\u{20000}-\u{2A6DF}]/u;

/**
 * Rough heuristic token estimator — good enough for budget pre-checks.
 *
 * **Heuristic rules (approximate):**
 * - CJK / full-width characters: ~1.5 chars per token.
 *   (Chinese/Japanese/Korean glyphs carry more information per character
 *   than ASCII, so fewer characters map to each token in BPE vocabularies.)
 * - ASCII / Latin text: ~4 chars per token (standard GPT rule-of-thumb).
 * - Mixed text: CJK and non-CJK segments are measured and summed separately.
 *
 * **Design choice — conservative over-estimation:**
 * The function deliberately over-estimates slightly. This means `canAfford()`
 * may return `false` a few calls earlier than strictly necessary, which is
 * the safer failure mode compared to a surprise `BudgetExceededError` at
 * call time. For billing-accurate accounting, swap in your model's tokenizer
 * (e.g. OpenAI `tiktoken`, Anthropic token-counting endpoint).
 *
 * @param {string} text - Input text. Non-string values are coerced via `String()`.
 * @returns {number} Estimated token count. `0` for empty strings; `≥ 1` otherwise.
 */
function estimateTokens(text) {
  if (typeof text !== 'string') {
    text = String(text);
  }
  if (text.length === 0) return 0;

  let cjkChars = 0;
  let otherChars = 0;

  for (const ch of text) {
    if (CJK_PATTERN.test(ch)) {
      cjkChars++;
    } else {
      otherChars++;
    }
  }

  // CJK ~1.5 chars/token → ceil(cjkChars / 1.5)
  // Other ~4 chars/token → ceil(otherChars / 4)
  const estimate = Math.ceil(cjkChars / 1.5) + Math.ceil(otherChars / 4);
  return Math.max(1, estimate);
}

// ─── Exports ──────────────────────────────────────────────────────────────────

module.exports = { createBudget, estimateTokens, BudgetExceededError, Budget };
module.exports.default = module.exports; // ESM default interop
