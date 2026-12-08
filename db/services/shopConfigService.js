const ShopConfig = require('../models/ShopConfig');

const DEFAULT_SHOP = {
  shopName: 'Sanwariya Jewellers',
  mobile: '8946953571',
  address: '8, Mamta Paradise, Beniwal Chouraha, New Loha Mandi Road, Sikar Road, Jaipur (Raj.)',
  gstin: '08GUCPS1011M1ZI',
  bankName: 'State Bank of India',
  bankBranch: 'Loha Mandi Road, Jaipur',
  ifsc: 'SBIN0032397',
  accountNo: '43373807453',
  upiId: '',
  qrImageData: '',
  logoImageData: '',
  showMakingDefault: true,
  customSuggestions: [],
  defaultPrintCopies: 2,
  printPageSize: 'default',
  defaultTemplate: 'classic-7x8',
  language: 'hi'
};

async function getConfig() {
  let doc = await ShopConfig.findById('shop_config_singleton');
  if (!doc) {
    doc = new ShopConfig(DEFAULT_SHOP);
    await doc.save();
  }
  return doc.toObject();
}

async function saveConfig(update) {
  const doc = await ShopConfig.findByIdAndUpdate('shop_config_singleton', update, {
    new: true,
    upsert: true,
    setDefaultsOnInsert: true
  });
  return doc.toObject();
}

async function resetToDefault() {
  return saveConfig(DEFAULT_SHOP);
}

module.exports = { DEFAULT_SHOP, getConfig, saveConfig, resetToDefault };
