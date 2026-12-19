import { render, screen } from '@testing-library/react';
import { describe, test, expect } from 'vitest';
import { BrowserRouter } from 'react-router-dom';
import BlogCard from '../../components/BlogCard';

describe('BlogCard Component', () => {
  const blocks = JSON.stringify([{ id: 'a', type: 'text', content: 'Hello preview text' }]);
  const renderCard = (blog) => render(<BrowserRouter><BlogCard blog={blog} /></BrowserRouter>);

  test('renders title, author name and a readable (non-JSON) preview', () => {
    renderCard({ _id: '1', title: 'Test Blog', content: blocks, author: { firstName: 'John', lastName: 'Doe' }, likes: ['u1'] });
    expect(screen.getByText('Test Blog')).toBeInTheDocument();
    expect(screen.getByText(/By John Doe/)).toBeInTheDocument();
    expect(screen.getByText('Hello preview text')).toBeInTheDocument();
    expect(screen.queryByText(/"type"/)).not.toBeInTheDocument();
  });

  test('does not crash when likes or author are missing', () => {
    renderCard({ _id: '2', title: 'No extras', content: blocks });
    expect(screen.getByText(/Unknown Author/)).toBeInTheDocument();
  });
});
