import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  collectYouTubeItems,
  isAllowedYouTubeImageUrl,
  isValidChannelId,
  isValidYouTubeId,
  parseCommentsResponse,
  toYouTubeImgProxyUrl,
} from './youtubeApi.ts';
import { encodeProxyTargetPath } from '../utils/proxyPathCodec.ts';

describe('YouTube API helpers & InnerTube parsers', () => {
  it('strictly validates YouTube image hosts and blocks non-YouTube URLs', () => {
    assert.equal(isAllowedYouTubeImageUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'), true);
    assert.equal(isAllowedYouTubeImageUrl('//yt3.ggpht.com/abc=s88-c-k-c0x00ffffff-no-rj'), true);
    assert.equal(isAllowedYouTubeImageUrl('https://yt3.googleusercontent.com/xyz'), true);
    assert.equal(isAllowedYouTubeImageUrl('http://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'), false);
    assert.equal(isAllowedYouTubeImageUrl('https://127.0.0.1/secret.png'), false);
    assert.equal(isAllowedYouTubeImageUrl('https://evil.example.com/yt.jpg'), false);
  });

  it('builds safe proxied image URLs with video fallback', () => {
    const mqUrl = 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg';
    const proxied = toYouTubeImgProxyUrl(mqUrl);
    assert.equal(proxied, `/api/youtube/img/p/${encodeProxyTargetPath(mqUrl)}`);

    const hqUrl = 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg';
    const fallback = toYouTubeImgProxyUrl('https://evil.example.com/bad.jpg', 'dQw4w9WgXcQ');
    assert.equal(fallback, `/api/youtube/img/p/${encodeProxyTargetPath(hqUrl)}`);
  });

  it('validates YouTube video IDs and channel IDs', () => {
    assert.equal(isValidYouTubeId('dQw4w9WgXcQ'), true);
    assert.equal(isValidYouTubeId('bad/id?x=1'), false);
    assert.equal(isValidChannelId('UCuAXFkgsw1L7xaCfnd5JJOw'), true);
    assert.equal(isValidChannelId('NOTACHANNEL'), false);
  });

  it('collects videoRenderer, lockupViewModel, shortsLockupViewModel, channelRenderer, and continuation tokens', () => {
    const sampleTree = {
      items: [
        {
          videoRenderer: {
            videoId: 'dQw4w9WgXcQ',
            title: { runs: [{ text: 'Sample Classic Video' }] },
            ownerText: {
              runs: [
                {
                  text: 'Official Channel',
                  navigationEndpoint: { browseEndpoint: { browseId: 'UCuAXFkgsw1L7xaCfnd5JJOw' } },
                },
              ],
            },
            lengthText: { simpleText: '3:33' },
            shortViewCountText: { simpleText: '1.5B views' },
            publishedTimeText: { simpleText: '15 years ago' },
            thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', width: 480 }] },
            ownerBadges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_VERIFIED' } }],
          },
        },
        {
          lockupViewModel: {
            contentId: 'jNQXAC9IVRw',
            contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
            contentImage: {
              thumbnailViewModel: {
                image: { sources: [{ url: 'https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg', width: 480 }] },
                overlays: [
                  {
                    thumbnailBottomOverlayViewModel: {
                      badges: [{ thumbnailBadgeViewModel: { text: '0:19', badgeStyle: 'DEFAULT' } }],
                    },
                  },
                ],
              },
            },
            metadata: {
              lockupMetadataViewModel: {
                title: { content: 'Me at the zoo' },
                image: {
                  decoratedAvatarViewModel: {
                    avatar: {
                      avatarViewModel: {
                        image: { sources: [{ url: 'https://yt3.ggpht.com/avatar123', width: 68 }] },
                      },
                    },
                    rendererContext: {
                      commandContext: {
                        onTap: {
                          innertubeCommand: { browseEndpoint: { browseId: 'UC4QobU6STFB0P71PMvOGN5A' } },
                        },
                      },
                    },
                  },
                },
                metadata: {
                  contentMetadataViewModel: {
                    metadataRows: [
                      { metadataParts: [{ text: { content: 'jawed' } }] },
                      { metadataParts: [{ text: { content: '330M views' } }, { text: { content: '19 years ago' } }] },
                    ],
                  },
                },
              },
            },
          },
        },
        {
          shortsLockupViewModel: {
            onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: 'aqz-KE-bpKQ' } } },
            overlayMetadata: {
              primaryText: { content: 'Big Buck Short' },
              secondaryText: { content: '2.1M views' },
            },
            thumbnail: { sources: [{ url: 'https://i.ytimg.com/vi/aqz-KE-bpKQ/oar2.jpg', width: 405 }] },
          },
        },
        {
          channelRenderer: {
            channelId: 'UC_x5XG1OV2P6uZZ5FSM9Ttw',
            title: { simpleText: 'Google for Developers' },
            subscriberCountText: { simpleText: '@GoogleDevelopers' },
            videoCountText: { simpleText: '2.4M subscribers' },
            thumbnail: { thumbnails: [{ url: '//yt3.googleusercontent.com/ytc/dev=s176', width: 176 }] },
          },
        },
        {
          continuationItemRenderer: {
            continuationEndpoint: { continuationCommand: { token: '4qmFsgI9EhgSIkZGd2hhdF90b193YXRjaA==' } },
          },
        },
      ],
    };

    const parsed = collectYouTubeItems(sampleTree);
    assert.equal(parsed.videos.length, 3);
    assert.equal(parsed.videos[0].videoId, 'dQw4w9WgXcQ');
    assert.equal(parsed.videos[0].verified, true);
    assert.equal(parsed.videos[1].videoId, 'jNQXAC9IVRw');
    assert.equal(parsed.videos[1].channelId, 'UC4QobU6STFB0P71PMvOGN5A');
    assert.equal(parsed.videos[2].isShort, true);
    assert.equal(parsed.channels.length, 1);
    assert.equal(parsed.channels[0].handle, '@GoogleDevelopers');
    assert.equal(parsed.channels[0].subscriberCount, '2.4M subscribers');
    assert.equal(parsed.continuation, '4qmFsgI9EhgSIkZGd2hhdF90b193YXRjaA==');
  });

  it('parses InnerTube commentEntityPayload mutations and continuation tokens', () => {
    const sampleComments = {
      frameworkUpdates: {
        entityBatchUpdate: {
          mutations: [
            {
              payload: {
                commentEntityPayload: {
                  properties: {
                    commentId: 'Ugx123',
                    content: { content: 'Great video!' },
                    publishedTime: '2 days ago',
                  },
                  author: {
                    displayName: '@viewer',
                    channelId: 'UCabc1234567890123456789',
                    avatarThumbnailUrl: 'https://yt3.ggpht.com/viewer=s88',
                    isCreator: false,
                  },
                  toolbar: {
                    likeCountNotliked: '42',
                    replyCount: '3',
                  },
                },
              },
            },
          ],
        },
      },
      onResponseReceivedEndpoints: [
        {
          appendContinuationItemsAction: {
            continuationItems: [
              {
                continuationItemRenderer: {
                  continuationEndpoint: { continuationCommand: { token: 'NEXT_COMMENTS_TOKEN_12345' } },
                },
              },
            ],
          },
        },
      ],
    };

    const parsed = parseCommentsResponse(sampleComments);
    assert.equal(parsed.comments.length, 1);
    assert.equal(parsed.comments[0].author, '@viewer');
    assert.equal(parsed.comments[0].text, 'Great video!');
    assert.equal(parsed.comments[0].likes, '42');
    assert.equal(parsed.comments[0].replyCount, 3);
    assert.equal(parsed.continuation, 'NEXT_COMMENTS_TOKEN_12345');
  });
});
