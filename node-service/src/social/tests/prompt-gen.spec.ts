import { describe, expect, it } from 'vitest';
import {
  pickContentAngle,
  clampPostTitle,
  clampPostBody,
  CONTENT_ANGLES,
  POST_TITLE_MAX_CHARS,
  POST_BODY_MAX_CHARS,
} from '../prompt-gen.js';
import { randomCoverImage, COVER_IMAGES } from '../cover-images.js';

describe('prompt-gen 纯函数', () => {
  it('pickContentAngle：返回候选角度之一', () => {
    for (let i = 0; i < 10; i++) {
      expect(CONTENT_ANGLES).toContain(pickContentAngle());
    }
  });

  it('clampPostTitle：空值返回 null，超长按上限截断', () => {
    expect(clampPostTitle(null)).toBeNull();
    expect(clampPostTitle('   ')).toBeNull();
    expect(clampPostTitle('短标题')).toBe('短标题');
    const long = '字'.repeat(200);
    expect(clampPostTitle(long)!.length).toBe(POST_TITLE_MAX_CHARS);
  });

  it('clampPostBody：空值返回 null，超长按上限截断', () => {
    expect(clampPostBody(undefined)).toBeNull();
    expect(clampPostBody('正文')).toBe('正文');
    const long = '句'.repeat(3000);
    expect(clampPostBody(long)!.length).toBe(POST_BODY_MAX_CHARS);
  });
});

describe('randomCoverImage 纯函数', () => {
  it('返回封面候选之一', () => {
    for (let i = 0; i < 10; i++) {
      expect(COVER_IMAGES).toContain(randomCoverImage());
    }
  });
});
