import { renderHook, act } from '@testing-library/react';
import { describe, test, expect, vi, afterEach } from 'vitest';
import { useTypingEffect } from '../../../hooks/useTypingEffect';

// React needs a render between timers, so advance the fake clock in small steps.
const run = (result, steps, stepMs = 5) => {
  const seen = [];
  for (let i = 0; i < steps; i++) {
    act(() => { vi.advanceTimersByTime(stepMs); });
    if (seen[seen.length - 1] !== result.current) seen.push(result.current);
  }
  return seen;
};

describe('useTypingEffect Hook', () => {
  afterEach(() => vi.useRealTimers());

  test('types the text out one character at a time with no repeats', () => {
    vi.useFakeTimers();
    const texts = ['Hi'];
    const { result } = renderHook(() => useTypingEffect(texts, { typingSpeed: 10 }));
    const seen = run(result, 20);
    expect(seen).toEqual(['H', 'Hi']);
  });

  test('cycles through several sentences, typing each completely and in order', () => {
    vi.useFakeTimers();
    const texts = ['ab', 'cde'];
    const { result } = renderHook(() => useTypingEffect(texts, { typingSpeed: 10, deletingSpeed: 10, pauseDuration: 50 }));
    const seen = run(result, 120);
    expect(seen).toEqual(expect.arrayContaining(['a', 'ab', 'c', 'cd', 'cde']));
    expect(seen.indexOf('ab')).toBeLessThan(seen.indexOf('cde'));
    // every typed frame is a prefix of one of the sentences (no duplicated/garbled characters)
    seen.filter((s) => s.length > 0).forEach((s) => expect('ab'.startsWith(s) || 'cde'.startsWith(s)).toBe(true));
  });

  test('stops after the last sentence when loop is false', () => {
    vi.useFakeTimers();
    const texts = ['a', 'b'];
    const { result } = renderHook(() => useTypingEffect(texts, { typingSpeed: 5, deletingSpeed: 5, pauseDuration: 20, loop: false }));
    run(result, 100);
    expect(result.current).toBe('b');
  });

  test('does not type while not visible', () => {
    vi.useFakeTimers();
    const texts = ['Hi'];
    const { result } = renderHook(() => useTypingEffect(texts, { typingSpeed: 10, isVisible: false }));
    run(result, 20);
    expect(result.current).toBe('');
  });
});
