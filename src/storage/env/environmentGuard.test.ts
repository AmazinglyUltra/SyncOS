import test from 'node:test';
import assert from 'node:assert/strict';
import { isDevEnvironmentHost } from './environmentGuard';

test('isDevEnvironmentHost detects AI Studio dev URLs and localhost as dev environments', () => {
  assert.equal(
    isDevEnvironmentHost('ais-dev-eiprbx2cpox5h2gcgxpk4b-782765382713.europe-west1.run.app'),
    true,
  );
  assert.equal(isDevEnvironmentHost('localhost'), true);
  assert.equal(isDevEnvironmentHost('127.0.0.1'), true);
  assert.equal(isDevEnvironmentHost('macbook.local'), true);
});

test('isDevEnvironmentHost treats AI Studio shared/prod URLs and custom domains as production', () => {
  assert.equal(
    isDevEnvironmentHost('ais-pre-eiprbx2cpox5h2gcgxpk4b-782765382713.europe-west1.run.app'),
    false,
  );
  assert.equal(isDevEnvironmentHost('studyos.app'), false);
  assert.equal(isDevEnvironmentHost('my-studyos.web.app'), false);
});
