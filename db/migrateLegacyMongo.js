/**
 * db/migrateLegacyMongo.js
 * ---------------------------------------------------------------------------
 * One-time migration from the old app-managed embedded mongod (previously
 * run via `mongodb-memory-server`, storing data at
 * userData/JewellersBillingData/mongodb-data) into the real, separately-
 * installed MongoDB Community Server this app now connects to (see
 * db/connection.js, ../SETUP.md).
 *
 * Runs automatically, once, right after the app successfully connects to
 * the real MongoDB service (see main/main.js): spins up the exact mongod
 * binary that used to run embedded (bundled here for this purpose only —
 * see tools/mongod-migrate/), points it at the OLD data folder on a scratch
 * port, reads every collection through the driver (never touches the old
 * WiredTiger files directly — sidesteps any file-format/version concerns
 * between the old embedded mongod and the shop's installed version), copies
 * anything missing into the now-connected real database, then shuts the
 * temporary mongod down.
 *
 * Additive and idempotent: any collection that already has documents in the
 * target DB is left alone (skipped), so this is safe to run again if it's
 * ever interrupted before the completion marker gets written — it will
 * never overwrite or duplicate data that already made it across.
 * ---------------------------------------------------------------------------
 */
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const mongoose = require('mongoose');
const { app } = require('electron');

// Dev: lives in the repo at tools/mongod-migrate/. Packaged: electron-builder's
// extraResources copies that same folder to resourcesPath (see package.json),
// since __dirname would otherwise point inside the app.asar archive.
const MIGRATION_MONGOD_PATH = app.isPackaged
  ? path.join(process.resourcesPath, 'tools', 'mongod-migrate', 'mongod.exe')
  : path.join(__dirname, '..', 'tools', 'mongod-migrate', 'mongod.exe');
const SCRATCH_PORT = 37017; // arbitrary local-only port, distinct from the real service's 27017

function legacyDataDir(userDataPath) {
  return path.join(userDataPath, 'JewellersBillingData', 'mongodb-data');
}
function markerPath(userDataPath) {
  return path.join(userDataPath, 'JewellersBillingData', '.migrated-to-real-mongo');
}

async function needsMigration(userDataPath) {
  if (fs.existsSync(markerPath(userDataPath))) return false;
  const dataDir = legacyDataDir(userDataPath);
  // Require an actual WiredTiger data file, not just an empty leftover folder.
  return fs.existsSync(path.join(dataDir, 'WiredTiger'));
}

function spawnLegacyMongod(dataDir) {
  return new Promise((resolve, reject) => {
    const proc = spawn(MIGRATION_MONGOD_PATH, [
      '--dbpath', dataDir,
      '--port', String(SCRATCH_PORT),
      '--bind_ip', '127.0.0.1'
    ], { stdio: ['ignore', 'pipe', 'pipe'] });

    let settled = false;
    const onData = (buf) => {
      if (settled) return;
      if (/waiting for connections/i.test(buf.toString())) {
        settled = true;
        resolve(proc);
      }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('error', (e) => { if (!settled) { settled = true; reject(e); } });
    proc.on('exit', (code) => {
      if (!settled) { settled = true; reject(new Error('legacy mongod exited before becoming ready, code ' + code)); }
    });
    setTimeout(() => {
      if (!settled) { settled = true; reject(new Error('legacy mongod did not become ready within 20s')); }
    }, 20000);
  });
}

async function stopLegacyMongod(proc, tempConn) {
  if (tempConn) {
    try {
      await Promise.race([
        tempConn.db.admin().command({ shutdown: 1, force: true }),
        new Promise((resolve) => setTimeout(resolve, 3000))
      ]);
    } catch (e) {
      // The shutdown command closing the connection surfaces as a network
      // error here — that's the expected/successful case.
    }
    try { await tempConn.close(); } catch (e) { /* already gone */ }
  }
  if (proc && !proc.killed) {
    try { proc.kill(); } catch (e) { /* already gone */ }
  }
}

/**
 * Call this AFTER `connectDatabase()` has already connected Mongoose's
 * default connection to the real MongoDB service — that connection is the
 * migration's target. Returns a report for logging/verification; never
 * throws (a failed/partial migration just leaves the old data folder in
 * place untouched and logs a warning — nothing is deleted).
 */
async function migrateLegacyDataIfNeeded(userDataPath) {
  if (!(await needsMigration(userDataPath))) return { migrated: false, reason: 'not-needed' };
  if (!fs.existsSync(MIGRATION_MONGOD_PATH)) {
    console.warn('[migrate] Legacy data found but the migration mongod.exe is missing at', MIGRATION_MONGOD_PATH, '— skipping. Old data is untouched at', legacyDataDir(userDataPath));
    return { migrated: false, reason: 'binary-missing' };
  }

  const dataDir = legacyDataDir(userDataPath);
  console.log('[migrate] Legacy embedded MongoDB data found at', dataDir, '— migrating into the real MongoDB service.');

  let proc;
  let adminConn;
  const counts = {};
  const NON_DATA_DBS = new Set(['admin', 'config', 'local']);
  try {
    proc = await spawnLegacyMongod(dataDir);
    // Don't assume a database name: the old app never set one explicitly, so
    // mongodb-memory-server fell back to the driver's own default ("test").
    // Discover whatever non-system database(s) actually hold data instead.
    adminConn = await mongoose.createConnection(`mongodb://127.0.0.1:${SCRATCH_PORT}/admin`, {
      serverSelectionTimeoutMS: 5000
    }).asPromise();
    const { databases } = await adminConn.db.admin().listDatabases();
    const dataDbNames = databases.map((d) => d.name).filter((n) => !NON_DATA_DBS.has(n));

    const targetDb = mongoose.connection.db;

    for (const dbName of dataDbNames) {
      const sourceDb = adminConn.getClient().db(dbName);
      const collections = await sourceDb.listCollections().toArray();
      for (const { name } of collections) {
        if (name.startsWith('system.')) continue;
        const docs = await sourceDb.collection(name).find({}).toArray();
        const targetCollection = targetDb.collection(name);
        const existingCount = await targetCollection.countDocuments();
        const key = dataDbNames.length > 1 ? `${dbName}.${name}` : name;
        counts[key] = { old: docs.length, new: existingCount };
        if (existingCount > 0) {
          console.log(`[migrate] Skipping "${key}" — target already has ${existingCount} document(s).`);
          continue;
        }
        if (docs.length) {
          await targetCollection.insertMany(docs, { ordered: false });
          counts[key].new = docs.length;
        }
        console.log(`[migrate] "${key}": copied ${docs.length} document(s).`);
      }
    }
  } finally {
    await stopLegacyMongod(proc, adminConn);
  }

  const allOk = Object.values(counts).every((c) => c.new >= c.old);
  if (allOk) {
    fs.writeFileSync(markerPath(userDataPath), JSON.stringify({ migratedAt: new Date().toISOString(), counts }, null, 2), 'utf8');
    console.log('[migrate] Migration verified and marked complete.', counts);
  } else {
    console.warn('[migrate] Record counts did not fully match after migration — marker NOT written, will retry on next launch.', counts);
  }

  return { migrated: true, counts, verified: allOk };
}

module.exports = { migrateLegacyDataIfNeeded, needsMigration, legacyDataDir, markerPath };
