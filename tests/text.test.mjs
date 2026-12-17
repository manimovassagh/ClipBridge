import test from 'node:test';
import assert from 'node:assert/strict';
import { validateText, MAX_LENGTH, characterCount } from '../src/text.ts';
test('accepts multilingual multiline prompts', () => {
  assert.equal(validateText('  سلام\nGuten Morgen\nこんにちは  '), null);
});
test('rejects whitespace only', () => { assert.ok(validateText(' \n\t ')); });
test('enforces input cap', () => {
  assert.equal(validateText('a'.repeat(MAX_LENGTH)), null);
  assert.ok(validateText('a'.repeat(MAX_LENGTH + 1)));
});

test('accepts long text with multilingual content intact', () => {
  const value = 'Bild – سلام 👋\n'.repeat(4000);
  assert.equal(validateText(value), null);
  assert.equal(characterCount('a👋ب'), 3);
  assert.equal(validateText('👋'.repeat(MAX_LENGTH)), null);
  assert.ok(validateText('👋'.repeat(MAX_LENGTH + 1)));
});
