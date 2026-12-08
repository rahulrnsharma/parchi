const PrintTemplate = require('../models/PrintTemplate');

async function list(recordType) {
  const q = recordType ? { recordType } : {};
  return PrintTemplate.find(q).sort({ name: 1 }).lean();
}

async function getById(id) {
  const doc = await PrintTemplate.findById(id);
  return doc ? doc.toObject() : null;
}

async function save(payload) {
  const data = {
    name: (payload.name || '').trim(),
    recordType: payload.recordType,
    widthIn: Number(payload.widthIn) || 7,
    heightIn: Number(payload.heightIn) || 8,
    htmlContent: payload.htmlContent || ''
  };
  if (!data.name) throw new Error('VALIDATION: Template name ज़रूरी है।');
  if (!data.htmlContent.trim()) throw new Error('VALIDATION: Template HTML खाली नहीं हो सकता।');

  if (payload._id) {
    const doc = await PrintTemplate.findByIdAndUpdate(payload._id, data, { new: true });
    if (!doc) throw new Error('NOT_FOUND');
    return doc.toObject();
  }
  const doc = await PrintTemplate.create(data);
  return doc.toObject();
}

async function deleteOne(id) {
  await PrintTemplate.findByIdAndDelete(id);
}

module.exports = { list, getById, save, deleteOne };
