/**
 * PrintTemplate — shop-defined custom bill/receipt layouts, an alternative
 * to the built-in code templates in renderer/js/templates.js. A custom
 * template is plain HTML with `{{variable}}` placeholders and one
 * `{{#each rows}}...{{/each}}` repeating block for line items — rendered
 * by renderer/js/templateEngine.js at print time. The documented variable
 * list lives in the Manage Templates UI (renderer/js/shopSettings.js), not
 * here — this file is schema only.
 */
const mongoose = require('mongoose');
const { Schema } = mongoose;

const PrintTemplateSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    recordType: { type: String, enum: ['sale', 'advance', 'order', 'oldsale', 'jobcard'], required: true },
    widthIn: { type: Number, default: 7, min: 2 },
    heightIn: { type: Number, default: 8, min: 2 },
    htmlContent: { type: String, required: true }
  },
  { timestamps: true }
);

module.exports = mongoose.model('PrintTemplate', PrintTemplateSchema);
