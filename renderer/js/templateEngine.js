/**
 * templateEngine.js — renders a shop-defined custom PrintTemplate (plain
 * HTML with {{variable}} placeholders) against a bill/receipt record. This
 * is deliberately small: one repeating block for line items
 * (`{{#each rows}}...{{/each}}`) plus flat `{{variable}}` substitution —
 * enough to recreate the built-in templates' structure without a real
 * templating library. Built-in templates (renderer/js/templates.js) keep
 * using their own buildXHtml() JS functions untouched; this engine only
 * runs for templates the shop created themselves.
 *
 * See CUSTOM_TEMPLATE_VARIABLES below — shown verbatim in the Manage
 * Templates UI (shopSettings.js) so a shop never has to guess a name.
 */

/** One flat, documented set of variables available to every custom
 *  template, regardless of record type — fields that don't apply to a
 *  given type are simply blank. Keep this in sync with fillTemplateVars(). */
const CUSTOM_TEMPLATE_VARIABLES = [
  'shopName', 'shopAddress', 'shopMobile', 'shopGstin',
  'invoiceNo', 'date', 'custName', 'custMobile', 'custAddress',
  'subtotal', 'cgstPct', 'sgstPct', 'cgstAmt', 'sgstAmt',
  'exchangeTotal', 'discountAmount', 'roundOff', 'grandTotal',
  'copyLabel'
];
const CUSTOM_TEMPLATE_ROW_VARIABLES = [
  'desc', 'netWt', 'rate', 'makingAmount', 'otherChargeLabel', 'otherChargeAmount', 'amount'
];

function fillTemplateVars(record, shop) {
  return {
    shopName: shop?.shopName || '',
    shopAddress: shop?.address || '',
    shopMobile: shop?.mobile || '',
    shopGstin: shop?.gstin || '',
    invoiceNo: record.invoiceNo || '',
    date: record.date || '',
    custName: record.custName || '',
    custMobile: record.custMobile || '',
    custAddress: record.custAddress || '',
    subtotal: fmtMoney(record.subtotal || 0),
    cgstPct: record.cgstPct || 0,
    sgstPct: record.sgstPct || 0,
    cgstAmt: fmtMoney(record.cgstAmt || 0),
    sgstAmt: fmtMoney(record.sgstAmt || 0),
    exchangeTotal: fmtMoney(record.exchangeTotal || 0),
    discountAmount: fmtMoney(record.discountAmount || 0),
    roundOff: fmtMoney(record.roundOff || 0),
    grandTotal: fmtMoney(record.grandTotal ?? record.totalAmount ?? 0),
    copyLabel: '__COPY_LABEL__'
  };
}

function substituteFlat(html, vars) {
  return html.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, key) => (key in vars ? String(vars[key]) : m));
}

/** Expands every `{{#each rows}}...{{/each}}` block against record.rows. */
function expandRowsBlock(html, rows) {
  return html.replace(/\{\{#each rows\}\}([\s\S]*?)\{\{\/each\}\}/g, (m, inner) => {
    return (rows || []).filter((r) => r.desc || r.amount).map((r) => {
      const rowVars = {
        desc: r.desc || '',
        netWt: r.material === 'service' ? '-' : (r.netWt || ''),
        rate: r.material === 'service' ? '-' : (r.rate || ''),
        makingAmount: fmtMoney(r.makingAmount || 0),
        otherChargeLabel: r.otherChargeLabel || '',
        otherChargeAmount: r.otherChargeAmount ? fmtMoney(r.otherChargeAmount) : '',
        amount: fmtMoney(r.amount || 0)
      };
      return substituteFlat(inner, rowVars);
    }).join('');
  });
}

/** Renders one custom template against a record + the shop's own config. */
function renderCustomTemplate(template, record) {
  let html = expandRowsBlock(template.htmlContent, record.rows || []);
  html = substituteFlat(html, fillTemplateVars(record, cachedShopConfig));
  return `<div class="bill-print" style="--bp-w:${template.widthIn}in;--bp-h:${template.heightIn}in;--bp-border-w:2px;--bp-pad:12px;--bp-fs:11.5px;" data-custom-template-id="${template._id}">${html}</div>`;
}
