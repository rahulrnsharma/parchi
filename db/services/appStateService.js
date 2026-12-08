const AppState = require('../models/AppState');

async function getState() {
  let doc = await AppState.findById('app_state_singleton');
  if (!doc) {
    doc = new AppState({});
    await doc.save();
  }
  return doc.toObject();
}

async function saveState(partialUpdate) {
  const doc = await AppState.findByIdAndUpdate('app_state_singleton', partialUpdate, {
    new: true,
    upsert: true,
    setDefaultsOnInsert: true
  });
  return doc.toObject();
}

module.exports = { getState, saveState };
