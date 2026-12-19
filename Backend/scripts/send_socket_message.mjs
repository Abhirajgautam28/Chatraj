import { io } from 'socket.io-client';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const projectId = process.argv[2];
const userId = process.argv[3];
const messageText = process.argv[4] || 'Test message from script';

if (!projectId || !userId) {
  console.error('Usage: node send_socket_message.mjs <projectId> <userId> [message]');
  process.exit(1);
}

const token = jwt.sign({ _id: userId, email: `${userId}@example.com`, firstName: 'Script', lastName: 'User' }, process.env.JWT_SECRET || 'devsecret');

const SOCKET_URL = process.env.SOCKET_URL || 'http://localhost:8080';

async function main() {
  const socket = io(SOCKET_URL, {
    transports: ['websocket', 'polling'],
    forceNew: true,
    auth: { token },
    query: { projectId }
  });

  const timeout = setTimeout(() => {
    console.error('Timeout waiting for project-message event');
    socket.disconnect();
    process.exit(3);
  }, 15000);

  socket.on('connect', () => {
    console.log('connected', socket.id, 'connected?', socket.connected, 'transport=', socket.io.engine.transport.name);
    setTimeout(() => {
      console.log('sending project-message', { messageText, sender: { _id: userId } });
      socket.emit('project-message', { message: messageText, sender: { _id: userId, email: `${userId}@example.com` } });
    }, 250);
  });

  socket.onAny((event, ...args) => {
    console.log('received event', event, args);
  });

  socket.on('project-message', (data) => {
    console.log('received project-message (broadcast):', data && data._id ? data._id : data);
    clearTimeout(timeout);
    socket.disconnect();
    process.exit(0);
  });

  socket.on('disconnect', (reason) => {
    console.log('disconnected', reason);
    clearTimeout(timeout);
  });

  socket.on('connect_error', (err) => {
    console.error('connect_error', err && err.message);
    clearTimeout(timeout);
    process.exit(2);
  });

  socket.on('error', (err) => {
    console.error('socket error', err);
  });
}

main();
