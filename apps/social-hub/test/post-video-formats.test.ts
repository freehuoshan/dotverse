import { describe, expect, it } from 'vitest';
import {
  classifyContentCategory,
  validateShortPostDocumentV1,
  validateVideoPostDocumentV1,
} from '@research/shared-types';
import { MockHostAdapter } from '@research/sdk-adapter';
import { SocialHubController } from '../src/services/hub-controller.js';
import { parseVideoSource } from '../src/components/VideoPlayerBox.js';

describe('Unified 3-Format Content System (Short Post / Article / Video)', () => {
  it('classifies all 6 content types into 3 canonical feed categories (post / article / video)', () => {
    expect(classifyContentCategory('post')).toBe('post');
    expect(classifyContentCategory('media_post')).toBe('post');
    expect(classifyContentCategory('video')).toBe('video');
    expect(classifyContentCategory('article')).toBe('article');
    expect(classifyContentCategory('book_note')).toBe('article');
    expect(classifyContentCategory('book_list')).toBe('article');
  });

  it('parses YouTube, YouTube Shorts (auto portrait), Bilibili, Google Drive, and direct R2 video sources', () => {
    const yt = parseVideoSource('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(yt.kind).toBe('youtube');
    expect(yt.playUrl).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0');
    expect(yt.suggestedOrientation).toBe('landscape');

    const shorts = parseVideoSource('https://www.youtube.com/shorts/abcDEF12345');
    expect(shorts.kind).toBe('youtube');
    expect(shorts.suggestedOrientation).toBe('portrait');

    const bili = parseVideoSource('https://www.bilibili.com/video/BV1xx411c7mD');
    expect(bili.kind).toBe('bilibili');
    expect(bili.playUrl).toContain('bvid=BV1xx411c7mD');

    const gdrive = parseVideoSource('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view');
    expect(gdrive.kind).toBe('gdrive');
    expect(gdrive.playUrl).toBe('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/preview');
    expect(gdrive.autoPosterUrl).toBe('https://lh3.googleusercontent.com/d/1AbCdEfGhIjKlMnOpQrStUv=w1280');

    const r2 = parseVideoSource('https://pub-my-space.r2.dev/media/clip.mp4');
    expect(r2.kind).toBe('html5');
    expect(r2.providerLabel).toBe('Cloudflare R2');
  });

  it('publishes titleless short posts and 16:9 / 9:16 video posts with SHA-256 verification and schema validation', async () => {
    const adapter = new MockHostAdapter(true);
    await adapter.connectAccount();
    const ctrl = new SocialHubController(adapter);

    await ctrl.bindSubnameAndActivateSpace({
      subLabel: 'creator-v13',
      driverType: 'r2',
      profile: {
        displayName: 'Creator v1.3',
        bio: 'Posts, essays & videos',
        theme: 'serif-light',
        interests: ['polkadot', 'video'],
      },
    });

    const postRes = await ctrl.publishShortPostAndBroadcast({
      bodyMarkdown: '今天把独立书房升级成了短帖、长文、视频三合一，终于不用纠结选什么模板了！',
      mediaItems: [
        {
          name: 'desk.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 2048,
          contentHash: 'sha256:0x1234',
          uri: 'https://pub-demo.r2.dev/media/desk.jpg',
        },
      ],
      tags: ['journal', 'polkadot'],
      visibility: 'public',
    });
    expect(postRes.ok).toBe(true);
    if (!postRes.ok) return;
    const postEntry = postRes.value.manifest.items[0]!;
    expect(postEntry.type).toBe('post');
    expect(postEntry.mediaPreviewUri).toBe('https://pub-demo.r2.dev/media/desk.jpg');

    const openedPost = await ctrl.openContentItem(postEntry);
    expect(openedPost.ok).toBe(true);
    if (openedPost.ok) {
      expect(validateShortPostDocumentV1(openedPost.value).ok).toBe(true);
    }

    const vidRes = await ctrl.publishVideoPostAndBroadcast({
      title: '9:16 竖屏测试 Vlog',
      descriptionMarkdown: '记录独立书房的一天。',
      videoUri: 'https://pub-demo.r2.dev/media/vlog-vertical.mp4',
      videoMimeType: 'video/mp4',
      posterUri: 'https://pub-demo.r2.dev/media/vlog-cover.jpg',
      orientation: 'portrait',
      durationSeconds: 45,
      tags: ['vlog', 'shorts'],
      visibility: 'public',
    });
    expect(vidRes.ok).toBe(true);
    if (!vidRes.ok) return;
    const vidEntry = vidRes.value.manifest.items[0]!;
    expect(vidEntry.type).toBe('video');
    expect(vidEntry.videoOrientation).toBe('portrait');
    expect(vidEntry.mediaPreviewUri).toBe('https://pub-demo.r2.dev/media/vlog-cover.jpg');

    const openedVid = await ctrl.openContentItem(vidEntry);
    expect(openedVid.ok).toBe(true);
    if (openedVid.ok) {
      expect(validateVideoPostDocumentV1(openedVid.value).ok).toBe(true);
    }
  });
});
