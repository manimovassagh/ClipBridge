import test from 'node:test';
import assert from 'node:assert/strict';
import { validateText, MAX_LENGTH } from '../src/text.ts';
test('accepts multilingual multiline prompts', () => {
  assert.equal(validateText('  سلام\nGuten Morgen\nこんにちは  '), null);
});
test('rejects whitespace only', () => { assert.ok(validateText(' \n\t ')); });
test('enforces input cap', () => {
  assert.equal(validateText('a'.repeat(MAX_LENGTH)), null);
  assert.ok(validateText('a'.repeat(MAX_LENGTH + 1)));
});
