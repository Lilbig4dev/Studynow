import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FROG_WISP_SERVERS,
  getFrogRuntimeAssetSpec,
  resolveFrogServer,
  resolveFrogTarget,
} from './frogWispBridge.ts';

describe('frogWispBridge allowlists', () => {
  it('exposes all 8 Frogie Arcade Wisp servers with valid relay paths', () => {
    const ids = Object.keys(FROG_WISP_SERVERS);
    assert.deepEqual(ids, [
      'default',
      'nyc',
      'sv',
      'stockholm',
      'tokyo',
      'montreal',
      'singapore',
      'telaviv',
    ]);
    assert.equal(resolveFrogServer('default')?.relayPath, '/tvv4up/');
    assert.equal(resolveFrogServer('NYC')?.relayPath, '/c0vsgo/');
    assert.equal(resolveFrogServer('sv')?.relayPath, '/0t425w/');
    assert.equal(resolveFrogServer('telaviv')?.relayPath, '/29pdos/');
    assert.equal(resolveFrogServer('../etc'), null);
    assert.equal(resolveFrogServer('__proto__'), null);
  });

  it('strictly allowlists target URLs and runtime script paths', () => {
    assert.equal(resolveFrogTarget('nowggfun')?.url, 'https://nowgg.fun/apps/a/19900/b.html');
    assert.equal(resolveFrogTarget('nowgg')?.url, 'https://now.gg/apps/a/19900/b.html');
    assert.equal(resolveFrogTarget('https://evil.example')?.url ?? null, null);

    assert.equal(getFrogRuntimeAssetSpec('/7f5m14/sw.js')?.swAllowedScope, '/7f5m14/');
    assert.equal(getFrogRuntimeAssetSpec('/toj9sr/xlsdptsb8u.js')?.upstreamPath, '/toj9sr/xlsdptsb8u.js');
    assert.equal(getFrogRuntimeAssetSpec('/etc/passwd'), null);
  });
});
