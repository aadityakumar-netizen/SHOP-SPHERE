import mongoose from 'mongoose';
import env from './env.js';
import { previewDatabaseName } from './previewDatabase.js';

// Module scope is reused by warm Vercel function instances. Keeping the
// in-flight promise here prevents concurrent requests from opening competing
// MongoDB connections during a cold start.
let connectionPromise = null;

const getSafeDatabaseErrorMessage = (error) =>
  String(error?.message || 'Unknown database connection error').replace(
    /mongodb(?:\+srv)?:\/\/[^@\s]+@/gi,
    'mongodb://<credentials>@'
  );

/**
 * Connect to MongoDB (Atlas or Local).
 *
 * The resolved Mongoose instance and the in-flight promise are both reused.
 * Failures clear the cached promise so a later request can retry; they are
 * deliberately rethrown for the caller to turn into an HTTP response.
 */
export const connectDB = async () => {
  const previewDb = previewDatabaseName(env.MONGODB_URI);
  if (previewDb && mongoose.connection.readyState === 1 && mongoose.connection.name !== previewDb) {
    throw new Error('Preview database connection is not isolated.');
  }
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  if (connectionPromise) {
    return connectionPromise;
  }

  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is not configured.');
  }

  connectionPromise = mongoose
    .connect(env.MONGODB_URI, {
      ...(previewDb ? { dbName: previewDb } : {}),
      autoIndex: true, // Preserve existing index-creation behavior
    })
    .then((conn) => {
      const isAtlas = conn.connection.host.includes('mongodb.net');
      console.log(
        `[DATABASE] Connected successfully to ${isAtlas ? 'MongoDB Atlas' : 'Local MongoDB'}: ${conn.connection.host}/${conn.connection.name}`
      );
      return conn;
    })
    .catch((error) => {
      connectionPromise = null;
      console.error(
        `[DATABASE ERROR] Failed to connect to MongoDB: ${getSafeDatabaseErrorMessage(error)}`
      );
      throw error;
    });

  return connectionPromise;
};

// Monitor connection events
mongoose.connection.on('disconnected', () => {
  connectionPromise = null;
  console.warn('[DATABASE WARN] MongoDB disconnected. Attempting reconnection...');
});

mongoose.connection.on('error', (err) => {
  console.error(`[DATABASE ERROR] Runtime error: ${err.message}`);
});

export default connectDB;
