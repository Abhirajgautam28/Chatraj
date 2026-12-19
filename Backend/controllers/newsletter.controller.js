import * as newsletterService from '../services/newsletter.service.js';
import { logger } from '../utils/logger.js';

export const subscribeNewsletter = async (req, res) => {
  try {
    const email = req.body && req.body.email;
    const result = await newsletterService.subscribe(email);
    if (result && result.emailError) {
      return res.status(201).json({ message: 'Subscribed, but confirmation email could not be sent.', subscription: result.subscription, emailError: true });
    }
    return res.status(201).json({ message: 'Subscribed successfully!', subscription: result && result.subscription });
  } catch (err) {
    if (err && err.message === 'Valid email is required') return res.status(400).json({ error: 'Valid email is required.' });
    if (err && err.message === 'Email already subscribed') return res.status(409).json({ error: 'Email already subscribed.' });
    logger.error('Newsletter subscribe error:', err);
    return res.status(500).json({ error: 'Server error.' });
  }
};
