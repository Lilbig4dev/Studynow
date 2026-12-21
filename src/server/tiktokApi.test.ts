import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChallengeCandidates,
  buildTikTokImageProxyUrl,
  buildTikTokMediaProxyUrl,
  formatCompactCount,
  isAllowedTikTokMediaUrl,
  isAllowedTikTokVideoUrl,
  isTikTokProfileInput,
  isValidTikTokId,
  normalizeTikTokComment,
  normalizeTikTokVideo,
  parseTikTokEmbedProfileHtml,
  parseTikTokUserPageHtml,
  sanitizeChallengeSlug,
  sanitizeTikTokHandle,
  sniffStreamCodecFromBytes,
} from './tiktokApi.ts';
import { encodeProxyTargetPath } from '../utils/proxyPathCodec.ts';

describe('TikTok API helpers & validators', () => {
  it('validates numeric TikTok video IDs', () => {
    assert.equal(isValidTikTokId('7412345678901234567'), true);
    assert.equal(isValidTikTokId('12345678'), true);
    assert.equal(isValidTikTokId('12345'), false);
    assert.equal(isValidTikTokId('741234567890abc'), false);
    assert.equal(isValidTikTokId('741234567890/../bad'), false);
  });

  it('strictly allows HTTPS TikTok CDN media URLs and blocks unsafe hosts/schemes', () => {
    assert.equal(
      isAllowedTikTokMediaUrl('https://v45.tiktokcdn-us.com/abc/video/tos/useast5/item.mp4'),
      true
    );
    assert.equal(
      isAllowedTikTokMediaUrl('https://p19-common-sign.tiktokcdn-us.com/cover.webp'),
      true
    );
    assert.equal(
      isAllowedTikTokMediaUrl('https://v16-webapp.tiktokcdn.com/video.mp4'),
      true
    );
    assert.equal(
      isAllowedTikTokMediaUrl('https://p16-sign-va.ibytedtos.com/avatar.jpeg'),
      true
    );

    // Blocked schemes / credentials / ports / private & arbitrary hosts
    assert.equal(
      isAllowedTikTokMediaUrl('http://v45.tiktokcdn-us.com/video.mp4'),
      false
    );
    assert.equal(
      isAllowedTikTokMediaUrl('https://user:pass@v45.tiktokcdn-us.com/video.mp4'),
      false
    );
    assert.equal(
      isAllowedTikTokMediaUrl('https://v45.tiktokcdn-us.com:8443/video.mp4'),
      false
    );
    assert.equal(isAllowedTikTokMediaUrl('https://127.0.0.1/video.mp4'), false);
    assert.equal(isAllowedTikTokMediaUrl('https://169.254.169.254/latest/meta-data/'), false);
    assert.equal(isAllowedTikTokMediaUrl('https://10.0.0.5/internal.mp4'), false);
    assert.equal(isAllowedTikTokMediaUrl('https://evil.example.com/tiktokcdn.com/video.mp4'), false);
  });

  it('allows only valid TikTok video/share URLs', () => {
    assert.equal(
      isAllowedTikTokVideoUrl('https://www.tiktok.com/@scout2015/video/6718335390845095173'),
      true
    );
    assert.equal(isAllowedTikTokVideoUrl('https://vm.tiktok.com/ZM8abc123/'), true);
    assert.equal(isAllowedTikTokVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), false);
    assert.equal(isAllowedTikTokVideoUrl('https://evil.example.com/@user/video/1234567890'), false);
  });

  it('sanitizes hashtag slugs and generates sensible search candidates', () => {
    assert.equal(sanitizeChallengeSlug('#Funny Cats!!'), 'funnycats');
    assert.equal(sanitizeChallengeSlug('  minecraft_pvp  '), 'minecraft_pvp');
    const cands = buildChallengeCandidates('funny cats');
    assert.ok(cands.includes('funnycats'));
    assert.ok(cands.includes('funny'));
    assert.ok(cands.includes('cats'));
  });

  it('formats compact counts cleanly', () => {
    assert.equal(formatCompactCount(0), '0');
    assert.equal(formatCompactCount(842), '842');
    assert.equal(formatCompactCount(1200), '1.2K');
    assert.equal(formatCompactCount(4500000), '4.5M');
    assert.equal(formatCompactCount(2000000000), '2B');
  });

  it('builds proxy URLs for valid CDN URLs and rejects invalid ones', () => {
    const mp4 = 'https://v45.tiktokcdn-us.com/test/clip.mp4';
    assert.equal(buildTikTokMediaProxyUrl(mp4), `/api/tiktok/media/p/${encodeProxyTargetPath(mp4)}`);
    assert.equal(buildTikTokMediaProxyUrl('https://evil.example.com/clip.mp4'), '');

    const img = 'https://p19-common-sign.tiktokcdn-us.com/cover.webp';
    assert.equal(buildTikTokImageProxyUrl(img), `/api/tiktok/img/p/${encodeProxyTargetPath(img)}`);
    assert.equal(buildTikTokImageProxyUrl('http://127.0.0.1/a.png'), '');
  });

  it('normalizes live TikTok video payloads and filters out ads', () => {
    const adItem = normalizeTikTokVideo({
      video_id: '7412345678901234567',
      is_ad: true,
      title: 'Sponsored clip',
    });
    assert.equal(adItem, null);

    const item = normalizeTikTokVideo({
      video_id: '7412345678901234567',
      region: 'us',
      title: 'Insane clutch #gaming',
      cover: 'https://p19-common-sign.tiktokcdn-us.com/thumb.webp',
      duration: 28,
      play: 'https://v45.tiktokcdn-us.com/video.mp4',
      play_count: 152000,
      digg_count: 18400,
      comment_count: 340,
      share_count: 1200,
      collect_count: 950,
      create_time: Math.floor(Date.now() / 1000) - 7200,
      author: {
        id: '99887766',
        unique_id: 'pro_player',
        nickname: 'Pro Player',
        avatar: 'https://p16-common-sign.tiktokcdn-us.com/avatar.webp',
        verified: true,
      },
      music_info: {
        id: '554433',
        title: 'Original sound - Pro Player',
        author: 'Pro Player',
        cover: 'https://p16-common-sign.tiktokcdn-us.com/music.webp',
        original: true,
        duration: 28,
      },
    });

    assert.ok(item);
    assert.equal(item.videoId, '7412345678901234567');
    assert.equal(item.viewsLabel, '152K');
    assert.equal(item.likesLabel, '18.4K');
    assert.equal(item.author.uniqueId, 'pro_player');
    assert.equal(item.author.verified, true);
    assert.equal(item.canonicalUrl, 'https://www.tiktok.com/@pro_player/video/7412345678901234567');
    assert.ok(item.playUrl.startsWith('/api/tiktok/media/p/'));
    assert.ok(item.cover.startsWith('/api/tiktok/img/p/'));
    assert.equal(item.music?.original, true);
  });

  it('normalizes live TikTok comments', () => {
    const comment = normalizeTikTokComment({
      id: '7499999999999999999',
      video_id: '7412345678901234567',
      text: 'No way that actually worked',
      create_time: Math.floor(Date.now() / 1000) - 3600,
      digg_count: 2300,
      reply_total: 14,
      user: {
        id: '11223344',
        unique_id: 'viewer_one',
        nickname: 'Viewer One',
        avatar: 'https://p16-common-sign.tiktokcdn-us.com/v1.webp',
        verified: false,
      },
    });
    assert.ok(comment);
    assert.equal(comment.likesLabel, '2.3K');
    assert.equal(comment.replyCount, 14);
    assert.equal(comment.user.uniqueId, 'viewer_one');
    assert.ok(comment.user.avatar.startsWith('/api/tiktok/img/p/'));
  });

  it('detects photo slideshow posts and marks codec as audio', () => {
    const item = normalizeTikTokVideo({
      video_id: '7695533358062849311',
      duration: 0,
      title: 'Photo dump',
      play: 'https://v45.tiktokcdn-us.com/music.mp3',
      images: [
        'https://p19-common-sign.tiktokcdn-us.com/slide1.webp',
        'https://p19-common-sign.tiktokcdn-us.com/slide2.webp',
      ],
      author: { unique_id: 'creator_a', nickname: 'Creator A' },
    });
    assert.ok(item);
    assert.equal(item.isPhotoPost, true);
    assert.equal(item.images.length, 2);
    assert.equal(item.codec, 'audio');
  });

  it('sniffs MP3 audio, H.264 avc1, and HEVC hvc1 stream headers accurately', () => {
    assert.equal(sniffStreamCodecFromBytes(Buffer.from('ID3\x04\x00\x00\x00\x00\x00#TSSE')), 'audio');
    assert.equal(sniffStreamCodecFromBytes(Buffer.from('\x00\x00\x00\x20ftypisomisomavc1mp41')), 'avc1');
    assert.equal(sniffStreamCodecFromBytes(Buffer.from('\x00\x00\x00\x20ftypisomisomhvc1mp41')), 'hvc1');
    assert.equal(sniffStreamCodecFromBytes(Buffer.from('random_bytes_123456')), 'unknown');
  });

  it('sanitizes TikTok handles and detects @handle or profile URLs', () => {
    assert.equal(sanitizeTikTokHandle('@MrBeast'), 'MrBeast');
    assert.equal(sanitizeTikTokHandle('https://www.tiktok.com/@mrbeast?lang=en'), 'mrbeast');
    assert.equal(sanitizeTikTokHandle('bad/../../x'), '');
    assert.equal(sanitizeTikTokHandle('..secret'), '');
    assert.equal(sanitizeTikTokHandle('not a handle!'), '');
    assert.equal(isTikTokProfileInput('@mrbeast'), 'mrbeast');
    assert.equal(isTikTokProfileInput('https://www.tiktok.com/@mrbeast'), 'mrbeast');
    assert.equal(isTikTokProfileInput('https://www.tiktok.com/@mrbeast/video/7412345678901234567'), null);
    assert.equal(isTikTokProfileInput('funny cats'), null);
  });

  it('parses TikTok embed profile HTML and page HTML cleanly', () => {
    const embedState = JSON.stringify({
      source: {
        data: {
          '/embed/@mrbeast?lang=en': {
            userInfo: {
              id: '6614519312189947909',
              uniqueId: 'mrbeast',
              nickname: 'MrBeast',
              verified: true,
              followerCount: 150600000,
              followingCount: 348,
              heartCount: 1600000000,
              signature: 'Bio text',
              avatarThumbUrl: 'https://p16-common-sign.tiktokcdn-us.com/av.jpeg',
            },
            videoList: [
              {
                id: '7720003025216998670',
                desc: 'Test clip',
                coverUrl: 'https://p16-common-sign.tiktokcdn-us.com/c.jpeg',
                playCount: 5400000,
                width: 576,
                height: 1024,
                authorUniqueId: 'mrbeast',
              },
            ],
          },
        },
      },
    });
    const parsedEmbed = parseTikTokEmbedProfileHtml(
      `<script id="__FRONTITY_CONNECT_STATE__">${embedState}</script>`,
      'mrbeast'
    );
    assert.ok(parsedEmbed);
    assert.equal(parsedEmbed.profile.uniqueId, 'mrbeast');
    assert.equal(parsedEmbed.profile.followersLabel, '150.6M');
    assert.equal(parsedEmbed.videos.length, 1);
    assert.equal(parsedEmbed.videos[0].viewsLabel, '5.4M');

    const pageState = JSON.stringify({
      __DEFAULT_SCOPE__: {
        'webapp.user-detail': {
          userInfo: {
            user: {
              id: '123',
              uniqueId: 'demo_user',
              nickname: 'Demo User',
              verified: false,
              signature: 'Hello',
              avatarMedium: 'https://p16-common-sign.tiktokcdn-us.com/d.jpeg',
            },
            stats: {
              followerCount: 4200,
              followingCount: 120,
              heartCount: 98000,
              videoCount: 34,
            },
          },
        },
      },
    });
    const parsedPage = parseTikTokUserPageHtml(
      `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">${pageState}</script>`,
      'demo_user'
    );
    assert.ok(parsedPage);
    assert.equal(parsedPage.profile.nickname, 'Demo User');
    assert.equal(parsedPage.profile.followersLabel, '4.2K');
    assert.equal(parsedPage.profile.videosLabel, '34');
  });
});
