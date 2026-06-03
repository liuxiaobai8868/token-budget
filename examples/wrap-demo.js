'use strict';
/**
 * examples/wrap-demo.js
 * Demonstrates budget.wrap() — wrapping an async API call with pre-call
 * affordability check and post-call real-usage settlement.
 */

const { createBudget, estimateTokens, BudgetExceededError } = require('..');

// Fake LLM call that returns a usage report (like OpenAI / Anthropic responses).
async function fakeLLMCall(prompt) {
  // Simulate ~1 token per 3 characters (intentionally different from estimate).
  const actualTokens = Math.ceil(prompt.length / 3);
  return {
    text: `[response to: "${prompt.slice(0, 20)}..."]`,
    usage: { total_tokens: actualTokens },
  };
}

async function main() {
  const budget = createBudget(200, {
    onWarn: (pct) => console.warn(`  ⚠  ${(pct * 100).toFixed(0)}% of token budget used`),
  });

  const callLLM = budget.wrap(fakeLLMCall, (prompt) => estimateTokens(prompt));

  const prompts = [
    'Hello, who are you?',
    'Describe the water cycle in detail.',
    'Write a haiku about autumn.',
    'Explain the Turing test.',
    'What is the capital of France?',
    'Translate this sentence into Japanese.',
    'Summarize the French Revolution in 500 words.', // likely to exhaust budget
  ];

  console.log(`Budget: ${budget.total} tokens\n`);

  for (const prompt of prompts) {
    try {
      const result = await callLLM(prompt);
      console.log(`✓ "${prompt.slice(0, 40)}" — spent: ${budget.spent()} / ${budget.total}`);
    } catch (err) {
      if (err instanceof BudgetExceededError) {
        console.error(`✗ Budget exceeded on: "${prompt.slice(0, 40)}"`);
        console.error(`  ${err.message}`);
        break;
      }
      throw err;
    }
  }

  console.log(`\nFinal: spent=${budget.spent()}, remaining=${budget.remaining()}`);
}

main().catch(console.error);
