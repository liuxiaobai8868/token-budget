// ESM re-export shim for token-budget.
// The implementation lives in index.js (CommonJS).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const lib = require('./index.js');

export const { createBudget, estimateTokens, BudgetExceededError, Budget } = lib;
export default lib;
