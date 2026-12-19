import PropTypes from 'prop-types';
import { isSafeUrl, getYouTubeEmbedUrl } from '../utils/blogUtils';

/** Renders blog content blocks. URLs are validated; nothing is injected as raw HTML. */
const BlogBlocks = ({ blocks }) => (
    <div className="prose prose-blue dark:prose-invert max-w-none">
        {blocks.map((block) => {
            if (block.type === 'text') return <p key={block.id} className="text-lg leading-relaxed mb-3 whitespace-pre-wrap">{block.content}</p>;
            if (block.type === 'image') {
                const safeSrc = isSafeUrl(block.content) ? block.content : null;
                if (!safeSrc) return <div key={block.id} className="w-full rounded-xl shadow mb-3 p-6 flex items-center justify-center bg-gray-200 dark:bg-gray-800 text-gray-500 text-center">Image unavailable</div>;
                return <img key={block.id} src={safeSrc} alt="" loading="lazy" referrerPolicy="no-referrer" className="rounded-xl shadow mb-3" />;
            }
            if (block.type === 'video') {
                const embedUrl = getYouTubeEmbedUrl(block.content);
                if (!embedUrl || !embedUrl.startsWith('https://')) {
                    return <div key={block.id} className="w-full aspect-video rounded-xl shadow mb-3 flex items-center justify-center bg-gray-200 dark:bg-gray-800 text-gray-500 text-center">Video unavailable</div>;
                }
                return <iframe key={block.id} src={embedUrl} title="Embedded video" className="w-full aspect-video rounded-xl shadow mb-3" allowFullScreen referrerPolicy="no-referrer" />;
            }
            if (block.type === 'code') return <pre key={block.id} className="bg-gray-900/90 text-white rounded-xl p-4 mb-3 overflow-x-auto"><code>{block.content}</code></pre>;
            if (block.type === 'quote') return <blockquote key={block.id} className="border-l-4 border-blue-400 pl-4 italic text-lg text-blue-700 dark:text-blue-300 mb-3">{block.content}</blockquote>;
            return null;
        })}
    </div>
);

BlogBlocks.propTypes = {
    blocks: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
        type: PropTypes.string,
        content: PropTypes.string,
    })).isRequired,
};

export default BlogBlocks;
