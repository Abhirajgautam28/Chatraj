import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import Message from '../models/message.model.js';
import connectDb from '../db/db.js';

// Resolve .env relative to this script's directory (robust across CWDs)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const projectId = process.argv[2];
if (!projectId) {
  console.error('Usage: node query_messages.mjs <projectId>');
  process.exit(1);
}

async function main() {
  try {
    await connectDb();
    const oid = new mongoose.Types.ObjectId(projectId);
    const docs = await Message.find({ conversationId: oid }).sort({ createdAt: 1 }).limit(50).lean();
    console.log(JSON.stringify({ projectId, count: docs.length, sample: docs.map(d => ({ _id: d._id, sender: d.sender, message: d.message, createdAt: d.createdAt })) }, null, 2));
    await mongoose.disconnect();
  } catch (err) {
    console.error('Error querying messages:', err && err.message ? err.message : err);
    process.exit(2);
  }
}

main();
