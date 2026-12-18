import { describe, it } from 'vitest';
import { scenarios } from './scenarios';

describe('Access control and assignment rules (spec 15.3)', () => {
  for (const s of scenarios) {
    it(`[${s.specRef}] ${s.title}`, () => s.run());
  }
});
