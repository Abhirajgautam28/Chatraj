import { logger } from '../utils/logger.js';

const pingService = (url) => {
    if (!url) return null;

    const ping = async () => {
        try {
            const response = await fetch(url, {
                method: 'GET',
                headers: { 'Accept': 'application/json' },
            });
            if (response.ok) logger.info('Server kept alive');
            else logger.warn(`Keep-alive ping returned ${response.status}`);
        } catch (error) {
            logger.error('Ping error:', error && error.message ? error.message : error);
        }
    };

    const timer = setInterval(ping, 840000);
    if (typeof timer.unref === 'function') timer.unref();
    return timer;
};

export default pingService;