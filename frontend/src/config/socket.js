import socket from 'socket.io-client';

// Socket.IO must reach the backend directly. Prefer VITE_API_URL; in local development fall back to
// the default backend port, otherwise to the page's own origin (same-host deployments / reverse proxy).
const SOCKET_URL = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:8080' : (typeof window !== 'undefined' ? window.location.origin : ''))).replace(/\/$/, '');

let socketInstance = null;
const callbacks = {};

export const initializeSocket = (projectId) => {
    if (socketInstance) {
        socketInstance.disconnect();
    }

    socketInstance = socket(SOCKET_URL, {
        auth: {
            token: localStorage.getItem('token')
        },
        query: {
            projectId
        }
    });

    return socketInstance;
}

export const disconnectSocket = () => {
    if (socketInstance) {
        socketInstance.disconnect();
        socketInstance = null;
    }
}

export const receiveMessage = (eventName, cb) => {
    if (socketInstance) {
        socketInstance.on(eventName, cb);
    }
}

export const removeListener = (eventName, cb) => {
    if (socketInstance) {
        socketInstance.off(eventName, cb);
    }
}

export const sendMessage = (eventName, data) => {
    if (socketInstance) {
        socketInstance.emit(eventName, data);
    }
}

// Add these event emitters
export const emitTyping = (data) => {
    if (socketInstance) socketInstance.emit('typing', data);
};

export const emitStopTyping = (data) => {
    if (socketInstance) socketInstance.emit('stop-typing', data);
};