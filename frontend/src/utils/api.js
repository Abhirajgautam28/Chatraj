// The backend wraps most replies as { success, message, data: {...} } but a few endpoints
// still return the payload directly. Always read payloads through this helper.
export const unwrap = (res) => {
    const body = res && res.data;
    if (body && typeof body === 'object' && !Array.isArray(body) && body.data !== undefined && body.data !== null) {
        return body.data;
    }
    return body;
};

/** Human-readable message from an axios error (handles validator `details` arrays). */
export const apiErrorMessage = (error, fallback = 'Something went wrong. Please try again.') => {
    const data = error && error.response && error.response.data;
    if (!data) return fallback;
    if (typeof data.message === 'string' && data.message && data.message !== 'Validation failed') return data.message;
    const details = data.details || data.errors;
    if (Array.isArray(details) && details.length) {
        return details.map((d) => d.msg || d.message || String(d)).join(' ');
    }
    if (typeof data.error === 'string' && data.error) return data.error;
    if (typeof data.message === 'string' && data.message) return data.message;
    return fallback;
};
