// ...existing code...
import { useEffect, useState, useRef, useContext, useMemo, useCallback } from 'react';
import { BlogThemeProvider } from '../context/blogTheme.context';
import useBlogTheme from '../context/useBlogTheme';
import PropTypes from 'prop-types';
import axios from '../config/axios';
import { useParams } from 'react-router-dom';
import 'remixicon/fonts/remixicon.css';
import anime from 'animejs';
import ThreeHero from '../components/ThreeHero';
import BlogBlocks from '../components/BlogBlocks';
import { parseBlogContent, authorDisplayName } from '../utils/blogUtils';
import { UserContext } from '../context/user.context';
import { useToast } from '../context/toast.context';
import { apiErrorMessage } from '../utils/api';

// Comment subcomponent
function Comment({ comment }) {
    if (!comment) return null;
    const user = comment.user || {};
    const firstName = user.firstName || '';
    const lastName = user.lastName || '';
    const avatar = firstName && typeof firstName === 'string' ? firstName[0] : '?';
    return (
        <div className="flex gap-4 items-center">
            <div className="w-10 h-10 rounded-full bg-blue-600 flex items-center justify-center font-bold text-lg text-white shadow">
                {avatar}
            </div>
            <div>
                <p className="font-bold text-base text-blue-700 dark:text-blue-200">{firstName} {lastName}</p>
                <p className="text-gray-700 dark:text-gray-300 text-sm">{comment.text || ''}</p>
            </div>
        </div>
    );
}
Comment.propTypes = {
    comment: PropTypes.shape({
        user: PropTypes.shape({
            firstName: PropTypes.string,
            lastName: PropTypes.string,
        }),
        text: PropTypes.string,
    }),
};


const SingleBlogPageContent = () => {
    const [blog, setBlog] = useState(null);
    const [loading, setLoading] = useState(true);
    const { id } = useParams();
    const heroRef = useRef(null);
    const contentRef = useRef(null);
    const { isBlogDarkMode, setIsBlogDarkMode } = useBlogTheme();
    const { user } = useContext(UserContext) || {};
    const { showToast } = useToast();
    const [commentText, setCommentText] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const blocks = useMemo(() => parseBlogContent(blog?.content), [blog?.content]);
    const likedByMe = !!(user && blog && Array.isArray(blog.likes) && blog.likes.some((l) => String(l) === String(user._id)));

    const toggleLike = useCallback(async () => {
        try {
            const res = await axios.post(`/api/blogs/like/${id}`);
            setBlog(res.data);
        } catch (error) {
            showToast(apiErrorMessage(error, 'Could not update like'), 'error');
        }
    }, [id, showToast]);

    const submitComment = useCallback(async (e) => {
        e.preventDefault();
        const text = commentText.trim();
        if (!text || submitting) return;
        setSubmitting(true);
        try {
            const res = await axios.post(`/api/blogs/comment/${id}`, { text });
            setBlog(res.data);
            setCommentText('');
        } catch (error) {
            showToast(apiErrorMessage(error, 'Could not post comment'), 'error');
        } finally {
            setSubmitting(false);
        }
    }, [id, commentText, submitting, showToast]);

    useEffect(() => {
        if (heroRef.current) {
            anime({
                targets: heroRef.current,
                opacity: [0, 1],
                translateY: [40, 0],
                duration: 900,
                easing: 'easeOutExpo',
            });
        }
        if (contentRef.current) {
            anime({
                targets: contentRef.current.querySelectorAll('.prose > *'),
                opacity: [0, 1],
                translateY: [40, 0],
                delay: anime.stagger(120),
                duration: 800,
                easing: 'easeOutExpo',
            });
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        let isMounted = true;
        const fetchBlog = async () => {
            try {
                const response = await axios.get(`/api/blogs/${id}`, { signal: controller.signal });
                if (isMounted) {
                    setBlog(response.data);
                    setLoading(false);
                }
            } catch {
                if (isMounted) setLoading(false);
            }
        };
        fetchBlog();
        return () => {
            isMounted = false;
            controller.abort();
        };
    }, [id]);

    if (loading) {
        return <div className="min-h-screen flex items-center justify-center text-2xl">Loading...</div>;
    }
    if (!blog) {
        return <div className="min-h-screen flex items-center justify-center text-2xl">Blog not found.</div>;
    }

    return (
        <div className={isBlogDarkMode ? 'min-h-screen bg-gray-900 text-white transition-colors duration-300' : 'min-h-screen bg-gray-100 text-gray-900 transition-colors duration-300'}>
            <div className="flex justify-end px-4 pt-4">
                <button
                    onClick={() => setIsBlogDarkMode((prev) => !prev)}
                    className="rounded-full p-2 border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 shadow hover:shadow-md transition"
                    aria-label="Toggle blog theme"
                >
                    {isBlogDarkMode ? (
                        <i className="ri-sun-line text-xl" />
                    ) : (
                        <i className="ri-moon-line text-xl" />
                    )}
                </button>
            </div>
            {/* Hero Section */}
            <section ref={heroRef} className={isBlogDarkMode ? "w-full flex flex-col items-center justify-center py-16 bg-gray-900 border-b border-gray-800 relative overflow-hidden" : "w-full flex flex-col items-center justify-center py-16 bg-white border-b border-gray-200 relative overflow-hidden"} style={{minHeight:'420px'}}>
                <ThreeHero className="absolute left-8 top-8 md:left-16 md:top-10" width={180} height={180} />
                <div className="relative z-10 flex flex-col items-center justify-center h-full text-center">
                    <h1 className={isBlogDarkMode ? "text-4xl md:text-5xl font-bold mb-2 text-center text-blue-200" : "text-4xl md:text-5xl font-bold mb-2 text-center text-blue-700"}>{blog.title}</h1>
                    <p className={isBlogDarkMode ? "text-lg md:text-xl text-gray-300 mb-6 text-center" : "text-lg md:text-xl text-gray-600 mb-6 text-center"}>By {authorDisplayName(blog.author)}{blog.createdAt ? ` · ${new Date(blog.createdAt).toLocaleDateString()}` : ''}</p>
                </div>
            </section>
            {/* Blog Content */}
            <section className="container px-4 py-12 mx-auto">
                <article ref={contentRef} className="max-w-3xl mx-auto">
                    {blocks.length > 0 ? <BlogBlocks blocks={blocks} /> : <p className="text-gray-500">This post has no content.</p>}
                </article>
                <div className="max-w-3xl mx-auto mt-10 flex items-center gap-4">
                    <button
                        type="button"
                        onClick={toggleLike}
                        aria-pressed={likedByMe}
                        className={`flex items-center gap-2 px-4 py-2 rounded-full border transition ${likedByMe ? 'bg-pink-600 text-white border-pink-600' : 'bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-300 dark:border-gray-700'}`}
                    >
                        <i className={likedByMe ? 'ri-heart-fill' : 'ri-heart-line'} />
                        <span>{Array.isArray(blog.likes) ? blog.likes.length : 0}</span>
                    </button>
                </div>
                <div className="max-w-3xl mx-auto mt-10">
                    <h2 className="text-2xl font-bold mb-4">Comments ({Array.isArray(blog.comments) ? blog.comments.length : 0})</h2>
                    <form onSubmit={submitComment} className="flex flex-col gap-2 mb-6">
                        <textarea
                            value={commentText}
                            onChange={(e) => setCommentText(e.target.value)}
                            maxLength={1000}
                            rows={3}
                            placeholder="Write a comment..."
                            className="w-full p-3 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button type="submit" disabled={submitting || !commentText.trim()} className="self-end px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-medium">
                            {submitting ? 'Posting...' : 'Post comment'}
                        </button>
                    </form>
                    <div className="flex flex-col gap-5">
                        {(blog.comments || []).map((c, i) => <Comment key={c._id || i} comment={c} />)}
                    </div>
                </div>
            </section>
        </div>
    );
}

const ThemedSingleBlogPage = () => (
    <BlogThemeProvider>
        <SingleBlogPageContent />
    </BlogThemeProvider>
);

export default ThemedSingleBlogPage;