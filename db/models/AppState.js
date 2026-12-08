/**
 * AppState — persists the last-used UI state (active tab, active sub-form,
 * last search filters, print-copies preference) so that closing and
 * reopening the app restores exactly where the user left off, per the
 * "jis state mein close kare, usi state mein open ho" requirement.
 */
const mongoose = require('mongoose');
const { Schema } = mongoose;

const AppStateSchema = new Schema(
  {
    _id: { type: String, default: 'app_state_singleton' },
    activeTab: { type: String, default: 'newbill' },
    activeOtherForm: { type: String, default: null }, // 'advance' | 'order' | 'oldsale' | 'jobcard' | null
    savedRecordsFilters: {
      searchInvoice: { type: String, default: '' },
      searchName: { type: String, default: '' },
      searchDate: { type: String, default: '' },
      searchRecordType: { type: String, default: 'all' },
      searchStatus: { type: String, default: 'all' }
    },
    printCopiesPreference: { type: Number, default: 2 },
    windowBounds: {
      width: { type: Number, default: 1280 },
      height: { type: Number, default: 800 },
      x: { type: Number, default: null },
      y: { type: Number, default: null },
      isMaximized: { type: Boolean, default: false }
    }
  },
  { _id: false, timestamps: true }
);

module.exports = mongoose.model('AppState', AppStateSchema);
