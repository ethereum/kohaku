import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { section1, section2 } from './vectors.ts';

const sources = readdirSync(new URL('.', import.meta.url))
  .filter((name) => name.endsWith('.test.ts') && name !== 'coverage.test.ts')
  .map((name) => readFileSync(new URL(name, import.meta.url), 'utf8'))
  .join('\n');

describe('official vector coverage', () => {
  it.each([...Object.keys(section1.vectors), ...Object.keys(section2.vectors)])('%s is exercised by a test', (vectorId) => {
    expect(sources.includes(`'${vectorId}'`)).toBe(true);
  });
});
