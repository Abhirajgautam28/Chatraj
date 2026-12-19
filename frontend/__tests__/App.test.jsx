import { render, screen } from '@testing-library/react';
import { test, expect, vi } from 'vitest';
import App from '../src/App';

// The app must render without a backend: stub the shared axios instance.
vi.mock('../src/config/axios', () => {
  const noop = vi.fn().mockResolvedValue({ data: {} });
  return { default: { get: noop, post: noop, put: noop, delete: noop, interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }, clearCsrfCache: vi.fn() };
});

test('renders main app without crashing', async () => {
  render(<App />);
  const matches = await screen.findAllByText(/Sign up|Login|Welcome|Dashboard|Home/i, {}, { timeout: 5000 });
  expect(matches.length).toBeGreaterThan(0);
});
