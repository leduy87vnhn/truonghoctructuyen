import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIGURABLE_SCREEN_KEYS, UI_SCREENS } from '../src/lib/uiScreens.js';

test('screen registry has unique keys and paths', () => {
  assert.equal(new Set(UI_SCREENS.map((screen) => screen.key)).size, UI_SCREENS.length);
  const paths = UI_SCREENS.flatMap((screen) => screen.paths);
  assert.equal(new Set(paths).size, paths.length);
});

test('system screens cannot be configured for ordinary users', () => {
  const systemScreens = UI_SCREENS.filter((screen) => screen.systemOnly);
  assert.ok(systemScreens.length > 0);
  for (const screen of systemScreens) assert.equal(CONFIGURABLE_SCREEN_KEYS.has(screen.key), false);
  for (const screen of UI_SCREENS.filter((item) => !item.systemOnly)) assert.equal(CONFIGURABLE_SCREEN_KEYS.has(screen.key), true);
});
