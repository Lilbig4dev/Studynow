import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { decodeProxyTargetPath, encodeProxyTargetPath } from './proxyPathCodec.ts';

describe('proxyPathCodec', () => {
  it('round-trips short and long URLs with query strings and unicode safely', () => {
    const urls = [
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      'https://images.igdb.com/igdb/image/upload/t_cover_big/co2n91.jpg?foo=1&bar=2',
      `https://p19-common-sign.tiktokcdn-us.com/${'a'.repeat(280)}.webp?sig=abc+def/ghi=123`,
    ];
    for (const url of urls) {
      const encoded = encodeProxyTargetPath(url);
      assert.ok(/^[A-Za-z0-9_/-]+$/.test(encoded));
      for (const seg of encoded.split('/')) {
        assert.ok(seg.length > 0 && seg.length <= 180);
      }
      assert.equal(decodeProxyTargetPath(encoded), url);
      assert.equal(decodeProxyTargetPath(`/${encoded}/?ignored=1`), url);
    }
  });

  it('rejects malformed or path-traversal inputs', () => {
    assert.equal(decodeProxyTargetPath(''), null);
    assert.equal(decodeProxyTargetPath('../secret'), null);
    assert.equal(decodeProxyTargetPath('not+valid!'), null);
    assert.equal(decodeProxyTargetPath('a'.repeat(5000)), null);
  });
});
