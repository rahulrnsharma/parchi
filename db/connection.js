/**
 * db/connection.js
 * ---------------------------------------------------------------------------
 * Connects to a real, separately-installed MongoDB Community Server running
 * as a Windows service (the shop installs it once, with "Install as a
 * Service" checked in the official installer — see ../SETUP.md). The app is
 * just a normal MongoDB client here: no process spawning, no checkpoint
 * workarounds — the Windows service owns its own lifecycle independently of
 * this app, so a normal `mongoose.disconnect()` on quit is all that's needed.
 *
 * This replaces the previous `mongodb-memory-server`-managed embedded mongod
 * (see db/migrateLegacyMongo.js for the one-time data migration from that
 * old setup, run automatically on first launch of this version).
 * ---------------------------------------------------------------------------
 */
const mongoose = require('mongoose');

// Read lazily (not cached at module-load time) so callers — like the test
// suite, which points MONGO_DB at a throwaway database — can set these env
// vars any time before connecting, not only before this module is required.
function buildUri() {
  const host = process.env.MONGO_HOST || '127.0.0.1';
  const port = process.env.MONGO_PORT || '27017';
  const db = process.env.MONGO_DB || 'jewellers_billing';
  return `mongodb://${host}:${port}/${db}`;
}

/**
 * MongoDB's Windows service can still be starting up right after a machine
 * boot, so a bare first-attempt failure isn't necessarily "not installed" —
 * retry a few times with a short backoff before giving up and letting the
 * caller show the user a setup dialog.
 */
async function connectDatabase({ retries = 5, retryDelayMs = 1500 } = {}) {
  const uri = buildUri();
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await mongoose.connect(uri, {
        autoIndex: true,
        serverSelectionTimeoutMS: 3000
      });
      console.log('[db] Connected to MongoDB at', uri);
      return { uri };
    } catch (e) {
      lastErr = e;
      console.log(`[db] Connection attempt ${attempt}/${retries} failed:`, e.message);
      if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
  throw lastErr;
}

async function disconnectDatabase() {
  try {
    await mongoose.disconnect();
  } catch (e) {
    console.error('[db] Error during mongoose.disconnect', e);
  }
}

module.exports = { connectDatabase, disconnectDatabase, buildUri };
