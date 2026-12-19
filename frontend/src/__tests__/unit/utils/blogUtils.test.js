import { describe, test, expect } from 'vitest';
import { parseBlogContent, blogPreviewText, authorDisplayName, isSafeUrl, getYouTubeEmbedUrl } from '../../../utils/blogUtils';

describe('blogUtils', () => {
  const blocks = JSON.stringify([{ id: 1, type: 'text', content: 'Hello   world' }, { id: 2, type: 'image', content: 'https://x.test/a.png' }, { id: 3, type: 'quote', content: 'Quoted' }]);

  test('parseBlogContent reads block JSON and falls back to one text block for plain text', () => {
    expect(parseBlogContent(blocks)).toHaveLength(3);
    expect(parseBlogContent('just words')).toEqual([{ id: 'plain', type: 'text', content: 'just words' }]);
    expect(parseBlogContent('')).toEqual([]);
    expect(parseBlogContent(undefined)).toEqual([]);
  });

  test('blogPreviewText joins text/quote blocks and truncates', () => {
    expect(blogPreviewText(blocks)).toBe('Hello world Quoted');
    expect(blogPreviewText(JSON.stringify([{ type: 'text', content: 'x'.repeat(300) }]), 10)).toBe('xxxxxxxxxx…');
  });

  test('authorDisplayName handles populated, partial and missing authors', () => {
    expect(authorDisplayName({ firstName: 'A', lastName: 'B' })).toBe('A B');
    expect(authorDisplayName({ firstName: 'A' })).toBe('A');
    expect(authorDisplayName(null)).toBe('Unknown Author');
    expect(authorDisplayName('someid')).toBe('Unknown Author');
  });

  test('isSafeUrl blocks script and data URLs', () => {
    expect(isSafeUrl('https://example.com/a.png')).toBe(true);
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeUrl('data:text/html;base64,AAAA')).toBe(false);
  });

  test('getYouTubeEmbedUrl only produces youtube embed URLs with valid ids', () => {
    expect(getYouTubeEmbedUrl('https://youtu.be/dQw4w9WgXcQ')).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');
    expect(getYouTubeEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');
    expect(getYouTubeEmbedUrl('https://evil.test/watch?v=dQw4w9WgXcQ')).toBe('');
    expect(getYouTubeEmbedUrl('javascript:alert(1)')).toBe('');
  });
});
