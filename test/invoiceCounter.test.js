/**
 * Regression test for the invoice-counter bug (Phase 2, Part A.2): saving
 * two new sale bills back-to-back must yield strictly consecutive invoice
 * numbers. Plain Node script, no framework/mocking — matches this repo's
 * existing informal test style (see calc.js's own manual checks).
 *
 * Connects to the same real, locally-installed MongoDB service the app
 * uses (db/connection.js), but points at a throwaway, uniquely-named
 * database (dropped at the end) — so this NEVER touches the shop's real
 * `jewellers_billing` database. Requires the MongoDB Windows service to be
 * running, same as the app itself.
 */
const mongoose = require('mongoose');
const { connectDatabase, disconnectDatabase } = require('../db/connection');
const saleService = require('../db/services/saleService');
const SaleBill = require('../db/models/SaleBill');
const { ensureCounterSeeded } = require('../db/services/counterSeedService');

function assert(cond, message) {
  if (!cond) throw new Error('ASSERTION FAILED: ' + message);
}

const MINIMAL_BILL_PAYLOAD = {
  mode: 'estimation',
  date: '2026-01-01',
  custName: 'Test Customer',
  rows: [{ desc: 'Test Item', material: 'service', amount: 100 }]
};

/** Two new bills saved back-to-back must get strictly consecutive numbers. */
async function testConsecutiveNumbers() {
  const bill1 = await saleService.saveSaleBill({ ...MINIMAL_BILL_PAYLOAD });
  const bill2 = await saleService.saveSaleBill({ ...MINIMAL_BILL_PAYLOAD });

  console.log('[test] bill1.invoiceNo =', bill1.invoiceNo);
  console.log('[test] bill2.invoiceNo =', bill2.invoiceNo);

  const n1 = parseInt(bill1.invoiceNo, 10);
  const n2 = parseInt(bill2.invoiceNo, 10);
  assert(!isNaN(n1) && !isNaN(n2), 'invoice numbers must be numeric');
  assert(n2 === n1 + 1, `second invoice number must be first + 1 (got ${n1} then ${n2})`);
  console.log('[test] PASSED — invoice numbers are consecutive');
}

/**
 * Reproduces the exact real-world scenario found while building this fix:
 * a shop with real historical bills but NO Counter document yet (because
 * the original bug meant getNextInvoiceNumber() was never once called).
 * ensureCounterSeeded() must pick up from the highest existing invoice
 * number, not silently restart numbering at 1.
 */
async function testSeedsFromExistingHistory() {
  await SaleBill.create({
    mode: 'estimation',
    invoiceNo: '1011',
    date: '2026-01-01',
    grandTotal: 500,
    rows: [{ desc: 'Historical bill', material: 'service', amount: 500 }]
  });

  await ensureCounterSeeded();
  const bill = await saleService.saveSaleBill({ ...MINIMAL_BILL_PAYLOAD });

  console.log('[test] next bill after seeding from history (max=1011):', bill.invoiceNo);
  assert(bill.invoiceNo === '1012', `expected invoice 1012 continuing from history, got ${bill.invoiceNo}`);
  console.log('[test] PASSED — counter seeds from existing history instead of restarting at 1');
}

async function main() {
  const testDbName = 'jewellers_billing_test_' + Date.now();
  process.env.MONGO_DB = testDbName;
  console.log('[test] using isolated throwaway database:', testDbName);

  await connectDatabase();

  // Hard safety guard: dropDatabase() below must NEVER be able to touch the
  // real database, even if a future change reintroduces an env-var-timing
  // bug like the one that caused this check to be added (that bug briefly
  // pointed this test at the live `jewellers_billing` DB and then dropped
  // it — recovered from a backup, never again). Refuse to run at all rather
  // than risk it.
  if (mongoose.connection.name !== testDbName) {
    throw new Error(`SAFETY ABORT: connected to "${mongoose.connection.name}", expected the throwaway test database "${testDbName}" — refusing to run (would risk dropping the wrong database).`);
  }

  try {
    // Order matters: testSeedsFromExistingHistory needs NO Counter document
    // to exist yet for 'sale' (ensureCounterSeeded no-ops once one exists),
    // so it must run before testConsecutiveNumbers creates one.
    await testSeedsFromExistingHistory();
    await testConsecutiveNumbers();
  } finally {
    if (mongoose.connection.name === testDbName) {
      await mongoose.connection.dropDatabase();
    }
    await disconnectDatabase();
  }
}

main()
  // process.exitCode (not process.exit()) lets Node finish flushing the
  // just-awaited dropDatabase()/disconnect() before actually exiting —
  // process.exit() can cut off in-flight driver I/O.
  .then(() => { process.exitCode = 0; })
  .catch((err) => {
    console.error('[test] FAILED:', err.message);
    process.exit(1);
  });
