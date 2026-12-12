import dotenv from 'dotenv';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getMongoConnectionOptions } from '../lib/mongoConfig.js';
import DownloadDevice from '../Modals/DownloadDevice.js';

const serverDirectory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
dotenv.config({ path: path.join(serverDirectory, '.env') });

try {
  if (!process.env.DB_URL) throw new Error('DB_URL is required to create download-device indexes');
  await mongoose.connect(process.env.DB_URL, getMongoConnectionOptions(process.env));
  await DownloadDevice.createIndexes();
  console.log('Download-device indexes are ready. No existing records were changed.');
} catch (error) {
  console.error('Download-device index setup failed:', error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
