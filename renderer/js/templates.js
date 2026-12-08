/**
 * templates.js — single source of truth for bill print templates. Read by
 * shopSettings.js to populate the "Default Print Template" dropdown, so it
 * can never drift out of sync with renderer/css/print.css's per-template
 * CSS blocks (`.bill-print.template-<id>`). Adding a template later means
 * adding one entry here plus one matching CSS block — nothing else changes.
 */
const BILL_TEMPLATES = [
  { id: 'classic-7x8', labelKey: 'template_classic_7x8', widthIn: 7, heightIn: 8 },
  { id: 'compact-5x7', labelKey: 'template_compact_5x7', widthIn: 5, heightIn: 7 }
];
