import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type http from 'node:http';
import {
  FROG_WISP_SERVERS,
  getFrogRuntimeAssetSpec,
  isAllowedSameOriginUpgrade,
  resolveFrogServer,
  resolveFrogTarget,
} from './frogWispBridge.ts';

function fakeReq(headers: Record<string, string>): http.IncomingMessage {
  return { headers } as unknown as http.IncomingMessage;
}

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

  it('validates same-origin WebSocket upgrades safely behind CDNs like Bunny.net', () => {
    assert.equal(
      isAllowedSameOriginUpgrade(fakeReq({ host: 'studymath.example', origin: 'https://studymath.example' })),
      true
    );
    assert.equal(
      isAllowedSameOriginUpgrade(
        fakeReq({
          host: 'origin-internal.bunny.run',
          'x-forwarded-host': 'studymath.custom',
          origin: 'https://studymath.custom',
        })
      ),
      true
    );
    assert.equal(
      isAllowedSameOriginUpgrade(
        fakeReq({
          host: 'origin-internal.bunny.run',
          forwarded: 'for=1.2.3.4;host="studymath.custom";proto=https',
          origin: 'https://studymath.custom',
        })
      ),
      true
    );
    assert.equal(
      isAllowedSameOriginUpgrade(
        fakeReq({
          host: 'origin-internal.bunny.run',
          origin: 'https://studymath.custom',
          'sec-fetch-site': 'same-origin',
        })
      ),
      true
    );
    assert.equal(
      isAllowedSameOriginUpgrade(
        fakeReq({
          host: 'studymath.custom',
          origin: 'https://evil.example',
          'sec-fetch-site': 'cross-site',
        })
      ),
      false
    );
  });
});
