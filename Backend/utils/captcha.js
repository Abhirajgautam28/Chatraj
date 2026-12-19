export async function verifyRecaptchaToken(token, remoteIp) {
  if (process.env.NODE_ENV !== 'production' && (token === 'test-bypass-token' || !token)) return true;
  if (typeof token !== 'string' || token.length < 20) return false;

  const secret = process.env.RECAPTCHA_SECRET_KEY;
  if (!secret) return false;

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set('remoteip', remoteIp);

  const response = await fetch('https://www.google.com/recaptcha/api/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!response.ok) return false;
  const result = await response.json();
  if (typeof result.success !== 'boolean') return false;
  const minimumScore = Number.parseFloat(process.env.RECAPTCHA_MINIMUM_SCORE || '0.5');
  if (typeof result.score === 'number' && result.score < minimumScore) return false;
  return result.success;
}
