import assert from "node:assert/strict";
import test from "node:test";
import { parseRefreshInterval, readPreference, writePreference } from "../src/ui/preferences.ts";

test("new installations use the default refresh interval while explicit zero disables refresh", () => {
  assert.equal(parseRefreshInterval(null), 10);
  assert.equal(parseRefreshInterval(""), 10);
  assert.equal(parseRefreshInterval("0"), 0);
  assert.equal(parseRefreshInterval("30"), 30);
});

test("invalid stored refresh intervals fall back and valid values stay within UI limits", () => {
  for (const value of ["invalid", "NaN", "Infinity", "-1"]) assert.equal(parseRefreshInterval(value), 10);
  assert.equal(parseRefreshInterval("301"), 300);
  assert.equal(parseRefreshInterval("10.5"), 11);
});

test("denied browser storage does not crash the workspace", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("Storage denied"); } });
  try {
    assert.equal(readPreference("key"), null);
    assert.doesNotThrow(() => writePreference("key", "value"));
    assert.doesNotThrow(() => writePreference("key", null));
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  }
});

test('demo preferences cannot overwrite the signed-in workspace preferences', () => {
  const values = new Map([['omnidock.defaultMailbox', 'private-mailbox']]);
  const oldLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { pathname: '/demo' } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => values.get(key) ?? null, setItem: (key,value) => values.set(key,value), removeItem: key => values.delete(key) } });
  try {
    assert.equal(readPreference('omnidock.defaultMailbox'), null);
    writePreference('omnidock.defaultMailbox', 'fictional-mailbox');
    assert.equal(readPreference('omnidock.defaultMailbox'), 'fictional-mailbox');
    assert.equal(values.get('omnidock.defaultMailbox'), 'private-mailbox');
    writePreference('omnidock.defaultMailbox', null);
    assert.equal(values.get('omnidock.defaultMailbox'), 'private-mailbox');
  } finally {
    if (oldLocation) Object.defineProperty(globalThis, 'location', oldLocation); else delete globalThis.location;
    if (oldStorage) Object.defineProperty(globalThis, 'localStorage', oldStorage); else delete globalThis.localStorage;
  }
});
