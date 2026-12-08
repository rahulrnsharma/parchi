/**
 * Counter — one document per invoice-numbering series (sale, advance, order,
 * oldsale, jobcard, plus daily gold/silver rate). Using MongoDB's atomic
 * findOneAndUpdate($inc) guarantees no two bills can ever get the same
 * invoice number, even if the app is used from more than one window/process.
 */
const mongoose = require('mongoose');
const { Schema } = mongoose;

const CounterSchema = new Schema(
  {
    _id: { type: String, required: true }, // e.g. 'sale', 'advance', 'order', 'oldsale', 'jobcard'
    seq: { type: Number, default: 100 } // next issued number will be seq+1 (so first = 101)
  },
  { _id: false }
);

const Counter = mongoose.model('Counter', CounterSchema);

const PREFIXES = {
  sale: '',
  advance: 'ADV-',
  order: 'ORD-',
  oldsale: 'OSR-',
  jobcard: 'JOB-'
};

/** Atomically reserves and returns the next invoice number string for a series. */
async function getNextInvoiceNumber(series) {
  const doc = await Counter.findOneAndUpdate(
    { _id: series },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  const prefix = PREFIXES[series] || '';
  return prefix + doc.seq;
}

/** Peek at what the next number WOULD be, without reserving it (for display in a fresh form). */
async function peekNextInvoiceNumber(series) {
  const doc = await Counter.findById(series);
  const nextSeq = doc ? doc.seq + 1 : 101;
  const prefix = PREFIXES[series] || '';
  return prefix + nextSeq;
}

module.exports = { Counter, getNextInvoiceNumber, peekNextInvoiceNumber, PREFIXES };
