/**
 * print.js — the app's own print dialog. Electron's native print dialog on
 * Windows has NO live preview at all ("This app doesn't support print
 * preview" — a known Electron limitation, not a setting), so this replaces
 * it entirely with a custom dialog laid out like Chrome's own print
 * preview: a settings sidebar (printer / template / copies) on the left,
 * a live, scaled preview on the right. Confirming here prints SILENTLY
 * straight to the chosen printer (`window.api.print.show({deviceName})`)
 * — no second native dialog stacked on top of this one.
 *
 * Every receipt/bill can print as 1 or 2 stacked copies (Customer Copy /
 * Office Copy on the same physical page, separated by a dashed cut line),
 * chosen by the CALLER at print time (not a hidden global setting) — same
 * as before, just now selectable printer/template live in the preview.
 */
let _origDocTitle = null;

async function withPrintTitle(filenameNoExt, asyncFn) {
  _origDocTitle = document.title;
  document.title = filenameNoExt;
  try {
    await asyncFn();
  } finally {
    document.title = _origDocTitle;
  }
}

function stackCopies(rawHtml, copies) {
  const labels = [
    currentLang === 'hi' ? 'ग्राहक प्रति / CUSTOMER COPY' : 'CUSTOMER COPY',
    currentLang === 'hi' ? 'दुकान प्रति / OFFICE COPY' : 'OFFICE COPY'
  ];
  const cutLine = `<div class="cut-line">${currentLang === 'hi' ? '- - - - यहाँ से काटें / CUT HERE - - - -' : '- - - - CUT HERE - - - -'}</div>`;
  let finalHtml = '';
  for (let i = 0; i < copies; i++) {
    const labelled = rawHtml.replace('__COPY_LABEL__', labels[i] || labels[labels.length - 1]);
    finalHtml += (i > 0 ? cutLine : '') + labelled;
  }
  return finalHtml;
}

/**
 * The one universal print entry point.
 *
 * `html` — either a pre-built HTML string (single copy, containing
 * `__COPY_LABEL__`), or omitted in favor of `templateCtx.buildFn` when the
 * caller wants live template-switching in the dialog.
 *
 * `templateCtx` (optional): `{ recordType, record, buildFn, opts }` —
 * when given, the dialog shows a Template dropdown (built-in templates
 * from renderer/js/templates.js, plus any custom ones saved for that
 * `recordType` — see Shop Settings → Manage Templates) and rebuilds the
 * preview live when switched, by calling `buildFn(record, {...opts,
 * template})` for a built-in choice or rendering the custom template via
 * renderCustomTemplate() (renderer/js/templateEngine.js). Callers that
 * don't have a record/buildFn shape (a few ad-hoc payment-receipt slips)
 * just pass a plain `html` string and get printer selection + preview
 * without the Template row.
 *
 * Always `await` this: it doesn't resolve until the shop either confirms
 * printing (and that finishes: `webContents.print()`'s completion
 * callback) or cancels — this is what the Save/Print buttons'
 * guardedSave() wrapper (utils.js) stays disabled for, so a fast
 * second click can't re-trigger a full save+print cycle mid-flight.
 */
async function printHtml(html, copies, filenameNoExt, pageSizeIn, templateCtx) {
  const confirmed = await showPrintDialog({ html, copies, pageSizeIn, templateCtx });
  if (!confirmed) return; // shop clicked Cancel — nothing sent to the printer

  await executePrint(confirmed.finalHtml, filenameNoExt, confirmed.pageSizeIn, confirmed.deviceName, confirmed.printOptions);
}

/**
 * Drives the whole dialog: printer list, template list + live rebuild,
 * scaled preview, and the full Chrome-style settings set (pages, layout,
 * paper size, pages per sheet, margins, scale, headers/footers, background
 * graphics). Resolves `false` on cancel, or
 * `{ finalHtml, pageSizeIn, deviceName, printOptions }` on confirm —
 * `printOptions` is a ready-to-send Electron print()/printToPDF() options
 * object (see collectPrintOptions() below).
 */
async function showPrintDialog({ html, copies, pageSizeIn, templateCtx }) {
  const modal = document.getElementById('printPreviewModal');
  const wrap = document.getElementById('printPreviewScaleWrap');
  const printerSelect = document.getElementById('printPreviewPrinterSelect');
  const templateField = document.getElementById('printPreviewTemplateField');
  const templateSelect = document.getElementById('printPreviewTemplateSelect');
  const copiesNote = document.getElementById('printPreviewCopiesNote');
  const confirmBtn = document.getElementById('printPreviewConfirmBtn');
  const cancelBtn = document.getElementById('printPreviewCancelBtn');
  const closeBtn = document.getElementById('printPreviewClose');
  const pagesSelect = document.getElementById('printPreviewPagesSelect');
  const pageRangeInput = document.getElementById('printPreviewPageRange');
  const moreToggle = document.getElementById('printPreviewMoreToggle');
  const moreSettings = document.getElementById('printPreviewMoreSettings');

  copiesNote.textContent = copies;

  // ---- Reset the settings pane's "extra" controls to sensible defaults
  // every time this opens, so leftover choices from a previous print don't
  // silently carry over (e.g. someone picking Landscape once shouldn't
  // affect every print for the rest of the session). ----
  document.getElementById('printPreviewLayoutSelect').value = 'portrait';
  pagesSelect.value = 'all';
  pageRangeInput.style.display = 'none';
  pageRangeInput.value = '';
  document.getElementById('printPreviewPaperSizeSelect').value = 'template';
  document.getElementById('printPreviewPagesPerSheetSelect').value = '1';
  document.getElementById('printPreviewMarginsSelect').value = 'default';
  document.getElementById('printPreviewScaleInput').value = '100';
  document.getElementById('printPreviewHeaderFooterCheck').checked = false;
  document.getElementById('printPreviewBackgroundCheck').checked = true;
  moreSettings.style.display = 'none';
  moreToggle.classList.remove('open');

  // ---- Printer list ----
  const printers = (await callApi(window.api.print.listPrinters())) || [];
  if (printers.length) {
    printerSelect.innerHTML = printers.map((p) => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.displayName || p.name)}${p.isDefault ? ' (' + (currentLang === 'hi' ? 'Default' : 'Default') + ')' : ''}</option>`).join('');
    const defaultPrinter = printers.find((p) => p.isDefault) || printers[0];
    printerSelect.value = defaultPrinter.name;
  } else {
    printerSelect.innerHTML = `<option value="">${currentLang === 'hi' ? 'कोई printer नहीं मिला' : 'No printers found'}</option>`;
  }

  // ---- Template list (only when the caller supports live rebuilding) ----
  let customTemplates = [];
  let currentRawHtml = html;
  let currentPageSizeIn = pageSizeIn;
  if (templateCtx) {
    templateField.style.display = '';
    customTemplates = (await callApi(window.api.printTemplates.list(templateCtx.recordType))) || [];
    const builtInOptions = BILL_TEMPLATES.map((tpl) => `<option value="${tpl.id}">${t(tpl.labelKey)}</option>`).join('');
    const customOptions = customTemplates.map((tpl) => `<option value="custom:${tpl._id}">${escapeHtml(tpl.name)}</option>`).join('');
    templateSelect.innerHTML = builtInOptions + customOptions;
    templateSelect.value = templateCtx.currentTemplate || cachedShopConfig?.defaultTemplate || 'classic-7x8';
    ({ html: currentRawHtml, pageSizeIn: currentPageSizeIn } = await buildForSelectedTemplate(templateSelect.value, templateCtx, customTemplates));
  } else {
    templateField.style.display = 'none';
  }

  renderPreview(stackCopies(currentRawHtml, copies));
  modal.classList.add('open');

  return new Promise((resolve) => {
    async function onTemplateChange() {
      const built = await buildForSelectedTemplate(templateSelect.value, templateCtx, customTemplates);
      currentRawHtml = built.html;
      currentPageSizeIn = built.pageSizeIn;
      renderPreview(stackCopies(currentRawHtml, copies));
    }
    function onPagesChange() {
      pageRangeInput.style.display = pagesSelect.value === 'custom' ? '' : 'none';
    }
    function onMoreToggle() {
      const isOpen = moreSettings.style.display !== 'none';
      moreSettings.style.display = isOpen ? 'none' : '';
      moreToggle.classList.toggle('open', !isOpen);
    }
    function cleanup(result) {
      modal.classList.remove('open');
      wrap.innerHTML = '';
      confirmBtn.removeEventListener('click', onConfirm);
      cancelBtn.removeEventListener('click', onCancel);
      closeBtn.removeEventListener('click', onCancel);
      templateSelect.removeEventListener('change', onTemplateChange);
      pagesSelect.removeEventListener('change', onPagesChange);
      moreToggle.removeEventListener('click', onMoreToggle);
      resolve(result);
    }
    function onConfirm() {
      cleanup({
        finalHtml: stackCopies(currentRawHtml, copies),
        pageSizeIn: currentPageSizeIn,
        deviceName: printerSelect.value,
        printOptions: collectPrintOptions()
      });
    }
    function onCancel() { cleanup(false); }

    confirmBtn.addEventListener('click', onConfirm);
    cancelBtn.addEventListener('click', onCancel);
    closeBtn.addEventListener('click', onCancel);
    pagesSelect.addEventListener('change', onPagesChange);
    moreToggle.addEventListener('click', onMoreToggle);
    if (templateCtx) templateSelect.addEventListener('change', onTemplateChange);
  });
}

/**
 * Reads the settings pane's controls into an Electron print()/printToPDF()
 * options object. `copies` is deliberately NOT read from Electron's own
 * `copies` option — the app already stacks N labeled copies directly into
 * the HTML (Customer/Office copy on one page), so leaving Electron's own
 * copies at its default of 1 avoids printing that stack twice over.
 */
function collectPrintOptions() {
  const landscape = document.getElementById('printPreviewLayoutSelect').value === 'landscape';
  const paperSize = document.getElementById('printPreviewPaperSizeSelect').value; // 'template' or a standard Electron pageSize keyword
  const pagesPerSheet = parseInt(document.getElementById('printPreviewPagesPerSheetSelect').value, 10) || 1;
  const marginsType = document.getElementById('printPreviewMarginsSelect').value; // 'default' | 'none'
  const scaleFactor = parseInt(document.getElementById('printPreviewScaleInput').value, 10) || 100;
  const includeHeaderFooter = document.getElementById('printPreviewHeaderFooterCheck').checked;
  const printBackground = document.getElementById('printPreviewBackgroundCheck').checked;

  const options = {
    landscape,
    pagesPerSheet,
    scaleFactor,
    printBackground,
    margins: { marginType: marginsType }
  };
  if (paperSize !== 'template') options.pageSize = paperSize;
  if (includeHeaderFooter) {
    options.header = cachedShopConfig?.shopName || '';
    options.footer = currentLang === 'hi' ? 'Jewellers Billing System द्वारा generated' : 'Generated by Jewellers Billing System';
  }

  const pagesMode = document.getElementById('printPreviewPagesSelect').value;
  if (pagesMode === 'custom') {
    const raw = document.getElementById('printPreviewPageRange').value.trim();
    const m = raw.match(/^(\d+)\s*-\s*(\d+)$/) || raw.match(/^(\d+)$/);
    if (m) {
      const from = parseInt(m[1], 10) - 1; // Electron's pageRanges is 0-based
      const to = m[2] ? parseInt(m[2], 10) - 1 : from;
      if (from >= 0 && to >= from) options.pageRanges = [{ from, to }];
    }
  }

  return options;
}

/** Resolves one template selection (built-in id or "custom:<id>") into
 *  `{ html, pageSizeIn }`, reusing renderer/js/templateEngine.js for
 *  custom ones. `customTemplates` is passed in (already fetched) to avoid
 *  a round-trip on every dropdown change. */
async function buildForSelectedTemplate(selectedValue, templateCtx, customTemplates) {
  if (selectedValue && selectedValue.startsWith('custom:')) {
    const customId = selectedValue.slice('custom:'.length);
    const tpl = customTemplates.find((t) => t._id === customId);
    if (tpl) return { html: renderCustomTemplate(tpl, templateCtx.record), pageSizeIn: { widthIn: tpl.widthIn, heightIn: tpl.heightIn } };
  }
  return { html: templateCtx.buildFn(templateCtx.record, { ...templateCtx.opts, template: selectedValue }), pageSizeIn: null };
}

/** Renders finalHtml into the preview pane, scaled to fit — mirrors
 *  savedRecords.js's fitPreviewToColumn() scaling technique. Wrapped in one
 *  extra div so a 2-copy print (stacked copy + cut-line + copy) scales as
 *  a single unit instead of only the first copy. */
function renderPreview(finalHtml) {
  const wrap = document.getElementById('printPreviewScaleWrap');
  wrap.innerHTML = `<div class="print-preview-scale-target">${finalHtml}</div>`;
  requestAnimationFrame(() => {
    const scaleTarget = wrap.querySelector('.print-preview-scale-target');
    const billEl = scaleTarget.querySelector('.bill-print, .slip-print'); // width reference — every copy shares the same width
    if (!billEl) return;
    scaleTarget.style.transform = 'none';
    requestAnimationFrame(() => {
      const billRect = billEl.getBoundingClientRect();
      const fullRect = scaleTarget.getBoundingClientRect();
      if (!billRect.width) return;
      const availableWidth = wrap.parentElement.clientWidth - 48; // account for the preview pane's own padding
      const scale = Math.min(1, availableWidth / billRect.width);
      scaleTarget.style.transformOrigin = 'top center';
      scaleTarget.style.transform = `scale(${scale})`;
      wrap.style.width = (billRect.width * scale) + 'px';
      wrap.style.height = (fullRect.height * scale) + 'px';
    });
  });
}

/**
 * The actual print call, run only after the shop confirms in the dialog.
 * `printOptions` (from collectPrintOptions()) carries layout/paper
 * size/margins/scale/header-footer/background — passed straight through
 * to Electron's print()/printToPDF(), which support all of it natively.
 */
async function executePrint(finalHtml, filenameNoExt, pageSizeIn, deviceName, printOptions) {
  const printArea = document.getElementById('printArea');
  if (!printArea) {
    // This element has gone missing from index.html more than once this
    // session (accidentally commented out) — when it happens, printing
    // used to fail completely silently (a raw TypeError with no toast),
    // which looks exactly like "the print button doesn't do anything".
    // A clear, loud error is much easier to diagnose than that.
    throw new Error('#printArea element is missing from the page (renderer/index.html) — printing cannot work without it.');
  }
  printArea.innerHTML = finalHtml;
  printArea.style.display = 'block';

  // `pageSizeIn` (the template's own physical size) only applies its custom
  // @page CSS when the shop left Paper Size at "Use Template Size" — an
  // explicit override (printOptions.pageSize, e.g. "A4") takes over paper
  // sizing instead, so injecting both would just fight each other.
  let customPageStyle = document.getElementById('customPageSizeStyle');
  if (pageSizeIn && !printOptions?.pageSize) {
    if (!customPageStyle) {
      customPageStyle = document.createElement('style');
      customPageStyle.id = 'customPageSizeStyle';
      document.head.appendChild(customPageStyle);
    }
    customPageStyle.textContent = `@page { size: ${pageSizeIn.widthIn}in ${pageSizeIn.heightIn}in; margin: 0; }`;
  } else if (customPageStyle) {
    customPageStyle.textContent = ''; // fall back to the built-in templates' own named @page rules
  }

  autoFitPrintArea();
  await withPrintTitle(filenameNoExt || 'Bill', async () => {
    // Small delay lets the DOM actually paint the new content into
    // #printArea before printing.
    await new Promise((resolve) => setTimeout(resolve, 250));

    // A virtual/file-based "printer" (Windows' "Microsoft Print to PDF" and
    // similar) has no way to receive a save location under silent
    // printing — webContents.print({silent:true, deviceName:'Microsoft
    // Print to PDF'}) just hangs forever (confirmed directly). Route these
    // through printToPDF() + a real Save dialog instead.
    if (isPdfDestination(deviceName)) {
      const result = await window.api.print.saveToPdf({ defaultFilename: filenameNoExt, printOptions });
      if (!result.ok && result.error && result.error !== 'cancelled') {
        toast(currentLang === 'hi' ? 'PDF save नहीं हो पाई: ' + result.error : 'Could not save PDF: ' + result.error, true);
      }
      return;
    }

    const result = await window.api.print.show({ deviceName, printOptions });
    if (!result.ok && result.error && !/cancel/i.test(result.error)) {
      toast(currentLang === 'hi' ? 'Print नहीं हो पाया: ' + result.error : 'Could not print: ' + result.error, true);
    }
  });
}

function isPdfDestination(deviceName) {
  return /print.*to.*pdf|pdf.*writer|pdf.*printer/i.test(deviceName || '');
}

/**
 * Overflow handling (Phase 2 Part D). Bill size is fixed per template, so
 * content that runs long must be allowed to flow onto a second same-size
 * page (see the named @page rules in print.css) — it must NEVER be
 * cropped or hidden. Before accepting that fallback, this tries a few
 * small font-size shrink steps for near-miss overflows (content just
 * barely over one page), since a couple of extra rows often fit with a
 * slightly smaller font instead of wasting most of a second page.
 */
function autoFitPrintArea() {
  const STEP_PX = 1;
  const MAX_STEPS = 3;
  const MIN_SHRINK_RATIO = 0.8; // never shrink below 80% of the template's own base size

  document.querySelectorAll('#printArea .bill-print').forEach((el) => {
    const tpl = BILL_TEMPLATES.find((t) => el.classList.contains('template-' + t.id));
    const customHeightIn = el.dataset.customTemplateId ? parseFloat(el.style.getPropertyValue('--bp-h')) : null;
    if (!tpl && !customHeightIn) return;
    const pagePx = (tpl ? tpl.heightIn : customHeightIn) * 96; // 96 CSS px/in, same reference used everywhere on-screen
    const minFs = parseFloat(getComputedStyle(el).fontSize) * MIN_SHRINK_RATIO;

    let fs = parseFloat(getComputedStyle(el).fontSize);
    for (let step = 0; step < MAX_STEPS && el.scrollHeight > pagePx; step++) {
      const next = fs - STEP_PX;
      if (next < minFs) break;
      fs = next;
      el.style.setProperty('--bp-fs', fs + 'px');
    }
    // If it's still over pagePx after the shrink budget, leave it — it
    // flows onto a second page via the template's @page rule, which is
    // exactly the intended fallback (never crop rows/totals to force one page).
  });
}
