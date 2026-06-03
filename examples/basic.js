'use strict';
/**
 * examples/basic.js
 * Demonstrates: create budget → loop spend → warn callbacks → exceed limit → catch error.
 */

const { createBudget, estimateTokens, BudgetExceededError } = require('..');

// ── 1. Create a budget of 1,000 tokens ───────────────────────────────────────
const budget = createBudget(1_000, {
  onWarn(pct) {
    console.warn(`⚠  Warning: token budget reached ${(pct * 100).toFixed(0)}% `
      + `(${budget.spent()} / ${budget.total})`);
  },
});

console.log(`Budget created: ${budget.total} tokens\n`);

// ── 2. Simulate a batch of prompts ────────────────────────────────────────────
const prompts = [
  'Tell me about the history of the Silk Road.',            // ~60 tokens est
  'Explain quantum entanglement in simple terms.',          // ~55 tokens est
  '用中文简述唐诗与宋词的主要区别。',                        // ~35 tokens est (CJK dense)
  'Write a short poem about the moon.',                     // ~50 tokens est
  'What are the top 10 AI papers of 2025?',                 // ~55 tokens est
  'Summarize the entire plot of War and Peace.',            // ~60 tokens est  ← likely to bust
];

for (const [i, prompt] of prompts.entries()) {
  const estimate = estimateTokens(prompt);
  console.log(`[${i + 1}] Prompt: "${prompt.slice(0, 40)}..."`);
  console.log(`    Estimated tokens: ${estimate}`);

  if (!budget.canAfford(estimate)) {
    console.log(`    canAfford(${estimate}) → false — skipping to avoid error.\n`);
    break;
  }

  try {
    budget.spend(estimate);
    console.log(`    Spent. Total so far: ${budget.spent()} / ${budget.total} `
      + `(${budget.remaining()} remaining)\n`);
  } catch (err) {
    if (err instanceof BudgetExceededError) {
      console.error(`    BudgetExceededError caught!`);
      console.error(`      requested : ${err.requested}`);
      console.error(`      available : ${err.available}`);
      console.error(`      spent     : ${err.spent}`);
      console.error(`      total     : ${err.total}`);
      console.error(`      message   : ${err.message}\n`);
    } else {
      throw err;
    }
    break;
  }
}

// ── 3. Hard-force an exceed to show the error clearly ─────────────────────────
console.log('─'.repeat(60));
console.log('\nForcing BudgetExceededError demonstration...\n');
const smallBudget = createBudget(100);
smallBudget.spend(95);

try {
  smallBudget.spend(10); // only 5 left
} catch (err) {
  if (err instanceof BudgetExceededError) {
    console.error('Caught BudgetExceededError:');
    console.error(`  ${err.message}`);
  }
}

// ── 4. Reset and reuse ────────────────────────────────────────────────────────
console.log('\nResetting budget...');
smallBudget.reset();
console.log(`After reset: spent=${smallBudget.spent()}, remaining=${smallBudget.remaining()}`);
