import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventPageUrl } from '../../src/conversions/shared/event-page';

test('page metadata keeps the route but removes query parameters and fragments', () => {
  assert.equal(eventPageUrl('https://www.example.com/kb/guide?email=private%40example.com#token'), 'https://www.example.com/kb/guide');
  assert.equal(eventPageUrl('https://shop.example/register?fbclid=click'), 'https://shop.example/register');
  assert.equal(eventPageUrl('https://www.example.com'), 'https://www.example.com/');
});

test('unknown or unsafe page addresses cannot become clickable links', () => {
  for (const value of [null, undefined, '', '/kb', 'javascript:alert(1)', 'data:text/html,test', 'ftp://example.com', 'https://name:password@example.com/', 'https://example.com/' + 'a'.repeat(2048)]) {
    assert.equal(eventPageUrl(value), null);
  }
});
