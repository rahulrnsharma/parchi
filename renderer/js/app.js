/**
 * app.js — bootstraps the whole renderer. Restores the exact UI state the
 * app was in when last closed (active tab, active other-receipt sub-form,
 * saved-records search filters) per the "reopens where you left it" requirement.
 */
let _restoredState = null;

async function switchTab(name, skipStateSave) {
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.section').forEach((s) => s.classList.remove('active'));
  document.getElementById('tab-' + name).classList.add('active');

  if (name === 'saved') runSearch();
  if (name === 'due') renderDueTab();
  if (name === 'customers') { closeCustomerDetail(); renderCustomersList(); }
  if (name === 'reports') renderReport();
  if (name === 'pdfbrowser') renderPdfBrowser();
  if (name === 'shopsettings') loadShopSettingsForm();

  if (!skipStateSave) await window.api.state.save({ activeTab: name });
}

/** Hamburger menu (Reports / PDF Bills / Backup / Language) — the only
 *  dropdown-style panel in the app, so kept deliberately simple: a single
 *  absolutely-positioned panel toggled by class, dismissed on outside click. */
function toggleHamburgerMenu() {
  document.getElementById('hamburgerMenu').style.display === 'flex' ? closeHamburgerMenu() : openHamburgerMenu();
}
function openHamburgerMenu() {
  document.getElementById('hamburgerMenu').style.display = 'flex';
}
function closeHamburgerMenu() {
  document.getElementById('hamburgerMenu').style.display = 'none';
}
document.addEventListener('click', (e) => {
  const menu = document.getElementById('hamburgerMenu');
  const btn = document.getElementById('hamburgerBtn');
  if (!menu || menu.style.display !== 'flex') return;
  if (menu.contains(e.target) || btn.contains(e.target)) return;
  closeHamburgerMenu();
});

/** Shows the shop's uploaded logo on the circular profile button, or a
 *  default placeholder glyph if none is set. Called after shop config
 *  loads and after any logo upload/remove (see shopSettings.js). */
function updateProfileIcon() {
  const img = document.getElementById('profileLogoImg');
  const placeholder = document.getElementById('profileLogoPlaceholder');
  const logo = cachedShopConfig?.logoImageData;
  img.src = logo || '';
  img.style.display = logo ? 'block' : 'none';
  placeholder.style.display = logo ? 'none' : 'block';
}

/**
 * Ctrl+P / Cmd+P prints whatever bill/receipt is currently on screen,
 * matching what the visible "Print" buttons on that same screen would
 * produce. No-ops on tabs with nothing printable (Reports, PDF Bills,
 * Shop Settings, Backup).
 */
const OTHER_FORM_PRINTERS = {
  advanceForm: { getRecord: () => getAdvanceFormRecord(), buildHtml: buildAdvanceHtml, filenamePrefix: 'Advance', recordType: 'advance' },
  orderForm: { getRecord: () => getOrderFormRecord(), buildHtml: buildOrderHtml, filenamePrefix: 'Order', recordType: 'order' },
  oldsaleForm: { getRecord: () => getOsrFormRecord(), buildHtml: buildOsrHtml, filenamePrefix: 'OldSale', recordType: 'oldsale' },
  jobcardForm: { getRecord: () => getJobFormRecord(), buildHtml: buildJobHtml, filenamePrefix: 'JobCard', recordType: 'jobcard' }
};
const SAVED_RECORD_REPRINTERS = {
  sale: reprintSale,
  advance: reprintAdvance,
  order: reprintOrder,
  oldsale: reprintOsr,
  jobcard: reprintJob
};

/** guardedSave() (utils.js) wraps this once, not per-call, so a held-down
 *  or double-tapped Ctrl+P can't stack up multiple dialogs the same way
 *  a fast double-click on Print could before printHtml() properly awaited
 *  the OS dialog's completion. */
const handleGlobalPrintShortcut = guardedSave(async function handleGlobalPrintShortcut(e) {
  const isPrintShortcut = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p';
  if (!isPrintShortcut) return;
  e.preventDefault();

  const copies = cachedShopConfig?.defaultPrintCopies || 2;
  const activeTab = document.querySelector('.tab-btn.active')?.dataset.tab;

  if (activeTab === 'newbill') {
    const rec = getSaleFormRecord();
    await printHtml(null, copies, `${currentMode === 'gst' ? 'GST' : 'Estimation'}-${rec.invoiceNo}`, null, {
      recordType: 'sale', record: rec, buildFn: buildSaleBillHtml, opts: {}
    });
    return;
  }

  if (activeTab === 'other') {
    const openFormId = Object.keys(OTHER_FORM_PRINTERS).find((id) => document.getElementById(id).style.display === 'block');
    if (!openFormId) return; // chooser menu shown, nothing printable yet
    const { getRecord, buildHtml, filenamePrefix, recordType } = OTHER_FORM_PRINTERS[openFormId];
    const rec = getRecord();
    await printHtml(null, copies, `${filenamePrefix}-${rec.invoiceNo}`, null, {
      recordType, record: rec, buildFn: buildHtml, opts: {}
    });
    return;
  }

  if (activeTab === 'saved') {
    const rec = filteredRecords[slideIndex];
    if (!rec) return; // no records in the current search results
    await SAVED_RECORD_REPRINTERS[rec.recordType]?.(copies);
  }
});

async function bootstrap() {
  // 1. Load shop config first (shop title bar, defaults for forms).
  cachedShopConfig = await callApi(window.api.shop.get());
  currentLang = cachedShopConfig?.language || 'hi';
  document.getElementById('shopTitleBar').textContent = (cachedShopConfig?.shopName || 'Jewellers Billing System') + ' — Billing System';
  applyLang();
  updateProfileIcon();

  // 2. Wire up static event listeners that don't belong to a specific tab module.
  document.getElementById('langBtn').onclick = toggleLang;
  document.getElementById('pdfSearchBox')?.addEventListener('input', applyPdfBrowserFilter);
  document.getElementById('pdfFolderFilter')?.addEventListener('change', applyPdfBrowserFilter);
  document.addEventListener('keydown', handleGlobalPrintShortcut);
  initInvoiceModal();

  // 3. Initialize each tab's default state.
  await initSaleBillTab();
  await loadShopSettingsForm();
  cachedCustomers = (await callApi(window.api.customers.list())) || []; // powers name/mobile suggestions on every bill form

  // 4. Restore last-used UI state.
  _restoredState = await callApi(window.api.state.get());
  if (_restoredState) {
    if (_restoredState.savedRecordsFilters) {
      const f = _restoredState.savedRecordsFilters;
      document.getElementById('searchInvoice').value = f.searchInvoice || '';
      document.getElementById('searchName').value = f.searchName || '';
      document.getElementById('searchDate').value = f.searchDate || '';
      document.getElementById('searchRecordType').value = f.searchRecordType || 'all';
      document.getElementById('searchStatus').value = f.searchStatus || 'all';
    }
    const tabToRestore = _restoredState.activeTab || 'newbill';
    await switchTab(tabToRestore, true);
    if (tabToRestore === 'other' && _restoredState.activeOtherForm) {
      showOtherForm(_restoredState.activeOtherForm);
    }
  } else {
    await switchTab('newbill', true);
  }
}

document.addEventListener('DOMContentLoaded', bootstrap);
