import { render, screen, fireEvent } from '@testing-library/react';
import { describe, test, expect, beforeEach } from 'vitest';
import DarkModeToggle from '../../components/DarkModeToggle';

describe('DarkModeToggle Component', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  test('renders an accessible toggle button', () => {
    render(<DarkModeToggle />);
    expect(screen.getByRole('button', { name: /toggle dark mode/i })).toBeInTheDocument();
  });

  test('toggling switches the dark class on <html> and persists the choice', () => {
    window.localStorage.setItem('blog_dark_mode', 'false');
    render(<DarkModeToggle />);
    fireEvent.click(screen.getByRole('button'));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem('blog_dark_mode')).toBe('true');
  });
});
