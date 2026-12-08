const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const ratesService = require('../db/services/ratesService');
const shopConfigService = require('../db/services/shopConfigService');
const appStateService = require('../db/services/appStateService');
const saleService = require('../db/services/saleService');
const advanceService = require('../db/services/advanceService');
const orderService = require('../db/services/orderService');
const oldSaleService = require('../db/services/oldSaleService');
const jobCardService = require('../db/services/jobCardService');
const reportService = require('../db/services/reportService');
const customerService = require('../db/services/customerService');
const ledgerService = require('../db/services/ledgerService');
const backupService = require('../db/services/backupService');
const pdfService = require('../db/services/pdfService');
const printTemplateService = require('../db/services/printTemplateService');
const { computeStatus } = require('../db/services/calc');

/** Wraps a handler so thrown errors become a clean {ok:false, error} the
 *  renderer can display, instead of an unhandled-rejection stack trace. */
function safe(fn) {
  return async (event, ...args) => {
    try {
      const result = await fn(...args);
      // IPC ke structured-clone se guzarte waqt Mongoose ObjectId corrupt ho jaata hai
      // (raw bytes ban jaata hai, string nahi). JSON round-trip se ye hamesha
      // sahi hex-string ban kar jaata hai renderer tak.
      const safeResult = result != null ? JSON.parse(JSON.stringify(result)) : result;
      return { ok: true, data: safeResult };
    } catch (err) {
      console.error('[ipc]', err);
      return { ok: false, error: err.message || String(err) };
    }
  };
}

function registerIpcHandlers({ getPdfRoot, getBackupRoot, dialog, shell }) {
  /**
   * Lists installed printers — Electron's own `webContents.getPrintersAsync()`,
   * no third-party package needed. Powers the custom print dialog's
   * Destination dropdown (renderer/js/print.js).
   */
  ipcMain.handle('print:listPrinters', async (event) => {
    // Not using safe() here: it calls fn(...args) without forwarding
    // `event`, but this handler specifically needs event.sender (the
    // webContents to enumerate printers for) — so the {ok,data}/{ok,error}
    // shape safe() normally gives every other channel is replicated here
    // directly instead.
    try {
      const printers = await event.sender.getPrintersAsync();
      return { ok: true, data: printers };
    } catch (err) {
      console.error('[ipc]', err);
      return { ok: false, error: err.message || String(err) };
    }
  });

  /**
   * Sends whatever's currently in the window (the built bill HTML injected
   * into #printArea) straight to the chosen printer — using Electron's own
   * `webContents.print()` instead of the renderer's `window.print()` DOM
   * shim. `silent: true` because the app's own print dialog
   * (renderer/js/print.js's Print Preview modal) already collected the
   * printer/template/copies choices — showing the OS's native print dialog
   * on top of ours would just be a second, redundant chooser (and that
   * native dialog has no live preview at all to offer anyway, which is the
   * whole reason the in-app one exists). Concretely this also fixes an
   * earlier bug: `webContents.print()` takes a completion callback
   * (success/fail/cancelled), so the renderer can actually know when
   * printing has finished — `window.print()` gives no such signal, which
   * previously let the Save/Print buttons' guard release too early and
   * allowed a fast double-click to fire a second full save+print cycle.
   * `event.sender` is the webContents that invoked this channel (the main
   * window), so this doesn't need a separate getMainWindow() plumb-through.
   */
  ipcMain.handle('print:show', (event, options) => {
    return new Promise((resolve) => {
      // The renderer's collectPrintOptions() (print.js) already builds most
      // of this (landscape, pagesPerSheet, margins, scaleFactor,
      // printBackground, pageSize, pageRanges, header/footer) — passed
      // straight through to Electron's own print(), which supports all of
      // it natively (same fields Chrome's own print dialog exposes).
      const printOptions = { silent: true, printBackground: true, ...(options?.printOptions || {}) };
      if (options && options.deviceName) printOptions.deviceName = options.deviceName;
      event.sender.print(printOptions, (success, failureReason) => {
        resolve({ ok: success, error: success ? undefined : failureReason });
      });
    });
  });

  /**
   * "Print" to a PDF file — used instead of print:show whenever the chosen
   * destination is a virtual/file-based one (Windows' "Microsoft Print to
   * PDF" etc.), which webContents.print()'s silent mode has no way to
   * handle: it still needs a save location, and there's no option to
   * supply one, so `print({silent:true, deviceName:'Microsoft Print to
   * PDF'})` just hangs forever waiting on something the user is never
   * asked for (confirmed directly — a real test run never resolved after
   * 15s). `webContents.printToPDF()` is the correct Electron API for this:
   * it returns a PDF buffer with no dialog of its own, so this pairs it
   * with a normal native Save dialog for the one piece of input that's
   * actually needed (where to put the file).
   */
  ipcMain.handle('print:saveToPdf', async (event, { defaultFilename, printOptions } = {}) => {
    try {
      // printToPDF()'s option shape differs from print()'s in a few spots
      // (scale is a fraction not a percent, pageRanges is a string not
      // {from,to} objects, header/footer are HTML templates not plain
      // strings) — mapped here rather than in the renderer so
      // collectPrintOptions() (print.js) only has to know print()'s shape.
      const po = printOptions || {};
      const pdfOptions = { printBackground: po.printBackground !== false, landscape: !!po.landscape };
      if (po.pageSize) pdfOptions.pageSize = po.pageSize;
      if (po.scaleFactor) pdfOptions.scale = po.scaleFactor / 100;
      if (po.margins?.marginType) pdfOptions.margins = { marginType: po.margins.marginType };
      if (Array.isArray(po.pageRanges) && po.pageRanges.length) {
        pdfOptions.pageRanges = po.pageRanges.map((r) => `${r.from + 1}-${r.to + 1}`).join(',');
      }
      if (po.header || po.footer) {
        pdfOptions.displayHeaderFooter = true;
        pdfOptions.headerTemplate = po.header ? `<div style="font-size:9px;width:100%;text-align:center;">${po.header}</div>` : '<span></span>';
        pdfOptions.footerTemplate = po.footer ? `<div style="font-size:9px;width:100%;text-align:center;">${po.footer}</div>` : '<span></span>';
      }

      const pdfBuffer = await event.sender.printToPDF(pdfOptions);
      const result = await dialog.showSaveDialog({
        defaultPath: (defaultFilename || 'Bill') + '.pdf',
        filters: [{ name: 'PDF', extensions: ['pdf'] }]
      });
      if (result.canceled || !result.filePath) return { ok: false, error: 'cancelled' };
      fs.writeFileSync(result.filePath, pdfBuffer);
      return { ok: true, data: { filePath: result.filePath } };
    } catch (err) {
      console.error('[ipc]', err);
      return { ok: false, error: err.message || String(err) };
    }
  });

  // ---------- Rates ----------
  ipcMain.handle('rates:get', safe(() => ratesService.getRates()));
  ipcMain.handle('rates:set', safe((gold, silver) => ratesService.setRates(gold, silver)));

  // ---------- Shop config ----------
  ipcMain.handle('shop:get', safe(() => shopConfigService.getConfig()));
  ipcMain.handle('shop:save', safe((cfg) => shopConfigService.saveConfig(cfg)));
  ipcMain.handle('shop:reset', safe(() => shopConfigService.resetToDefault()));
  ipcMain.handle(
    'shop:uploadQrFile',
    safe(async () => {
      const result = await dialog.showOpenDialog({
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg'] }],
        properties: ['openFile']
      });
      if (result.canceled || !result.filePaths[0]) return null;
      const filePath = result.filePaths[0];
      const ext = path.extname(filePath).slice(1).toLowerCase();
      const b64 = fs.readFileSync(filePath).toString('base64');
      const dataUri = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${b64}`;
      const cfg = await shopConfigService.getConfig();
      cfg.qrImageData = dataUri;
      return shopConfigService.saveConfig(cfg);
    })
  );
  ipcMain.handle(
    'shop:removeQr',
    safe(async () => {
      const cfg = await shopConfigService.getConfig();
      cfg.qrImageData = '';
      return shopConfigService.saveConfig(cfg);
    })
  );
  ipcMain.handle(
    'shop:getQrDataUri',
    safe(async (amount) => {
      const cfg = await shopConfigService.getConfig();
      return require('../db/services/qrService').getShopQrDataUri(cfg, amount);
    })
  );
  ipcMain.handle(
    'shop:uploadLogoFile',
    safe(async () => {
      const result = await dialog.showOpenDialog({
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg'] }],
        properties: ['openFile']
      });
      if (result.canceled || !result.filePaths[0]) return null;
      const filePath = result.filePaths[0];
      const ext = path.extname(filePath).slice(1).toLowerCase();
      const b64 = fs.readFileSync(filePath).toString('base64');
      const dataUri = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${b64}`;
      const cfg = await shopConfigService.getConfig();
      cfg.logoImageData = dataUri;
      return shopConfigService.saveConfig(cfg);
    })
  );
  ipcMain.handle(
    'shop:removeLogo',
    safe(async () => {
      const cfg = await shopConfigService.getConfig();
      cfg.logoImageData = '';
      return shopConfigService.saveConfig(cfg);
    })
  );

  // ---------- App state (window/tab restore) ----------
  ipcMain.handle('state:get', safe(() => appStateService.getState()));
  ipcMain.handle('state:save', safe((partial) => appStateService.saveState(partial)));

  // ---------- Sale bills ----------
  ipcMain.handle('sale:peekNextInvoice', safe(() => saleService.peekNextInvoice()));
  ipcMain.handle('sale:save', safe((payload) => saleService.saveSaleBill(payload)));
  ipcMain.handle('sale:get', safe((id) => saleService.getById(id)));
  ipcMain.handle('sale:list', safe((filters) => saleService.list(filters)));
  ipcMain.handle('sale:delete', safe((id) => saleService.deleteBill(id)));
  ipcMain.handle('sale:addPayment', safe((id, payment) => saleService.addPayment(id, payment)));
  ipcMain.handle('sale:updateExpectedPayment', safe((id, fields) => saleService.updateExpectedPayment(id, fields)));
  ipcMain.handle('sale:markFullyPaid', safe((id) => saleService.markFullyPaid(id)));
  ipcMain.handle('sale:removePayment', safe((id, paymentId) => saleService.removePayment(id, paymentId)));
  ipcMain.handle('sale:markNoPaymentRequired', safe((id) => saleService.markNoPaymentRequired(id)));
  ipcMain.handle(
    'sale:generatePdf',
    safe(async (id) => {
      const bill = await saleService.getById(id);
      const shopCfg = await shopConfigService.getConfig();
      const { fullPath, filename } = await pdfService.generateSaleBillPdf(bill, shopCfg, getPdfRoot());
      await saleService.addPdfPath(id, fullPath);
      await saleService.markPrinted(id);
      return { fullPath, filename };
    })
  );
  ipcMain.handle(
    'sale:generatePaymentPdf',
    safe(async (id, mode) => {
      // mode: 'full' -> all payments; 'single' -> only the most recently added one
      const bill = await saleService.getById(id);
      const shopCfg = await shopConfigService.getConfig();
      let bal = bill.grandTotal;
      const payRows = (bill.payments || []).map((p) => {
        bal -= p.amount;
        return { id: p._id, date: p.date, amount: p.amount, balance: bal };
      });
      const rowsToPrint = mode === 'single' ? payRows.slice(-1) : payRows;
      const hint =
        mode === 'single'
          ? `Payment-${bill.invoiceNo}-${rowsToPrint[0]?.date || ''}`
          : `PaymentHistory-${bill.invoiceNo}-${new Date().toISOString().slice(0, 10)}`;
      const { fullPath, filename } = await pdfService.generatePaymentPdf(bill, rowsToPrint, shopCfg, getPdfRoot(), hint);
      await saleService.addPdfPath(id, fullPath);
      if (mode === 'full') await saleService.markPaymentsPrintedFull(id);
      return { fullPath, filename, payRows: rowsToPrint };
    })
  );

  // ---------- Advance booking ----------
  ipcMain.handle('advance:peekNextInvoice', safe(() => advanceService.peekNextInvoice()));
  ipcMain.handle('advance:save', safe((payload) => advanceService.save(payload)));
  ipcMain.handle('advance:get', safe((id) => advanceService.getById(id)));
  ipcMain.handle('advance:list', safe((filters) => advanceService.list(filters)));
  ipcMain.handle('advance:delete', safe((id) => advanceService.deleteOne(id)));
  ipcMain.handle('advance:markNoPaymentRequired', safe((id) => advanceService.markNoPaymentRequired(id)));
  ipcMain.handle(
    'advance:generatePdf',
    safe(async (id) => {
      const rec = await advanceService.getById(id);
      const shopCfg = await shopConfigService.getConfig();
      const { fullPath, filename } = await pdfService.generateAdvancePdf(rec, shopCfg, getPdfRoot());
      await advanceService.markPrinted(id);
      return { fullPath, filename };
    })
  );

  // ---------- Order receipt ----------
  ipcMain.handle('order:peekNextInvoice', safe(() => orderService.peekNextInvoice()));
  ipcMain.handle('order:saveEstimation', safe((payload) => orderService.saveEstimation(payload)));
  ipcMain.handle('order:bookOrder', safe((id, fields) => orderService.bookOrder(id, fields)));
  ipcMain.handle('order:addOrderPayment', safe((id, payment) => orderService.addOrderPayment(id, payment)));
  ipcMain.handle('order:addMetalAdvance', safe((id, metal) => orderService.addMetalAdvance(id, metal)));
  ipcMain.handle('order:completeOrder', safe((id, fields) => orderService.completeOrder(id, fields)));
  ipcMain.handle('order:markCompletedNoPayment', safe((id) => orderService.markCompletedNoPayment(id)));
  ipcMain.handle('order:get', safe((id) => orderService.getById(id)));
  ipcMain.handle('order:list', safe((filters) => orderService.list(filters)));
  ipcMain.handle('order:delete', safe((id) => orderService.deleteOne(id)));
  ipcMain.handle(
    'order:generatePdf',
    safe(async (id) => {
      const rec = await orderService.getById(id);
      const shopCfg = await shopConfigService.getConfig();
      const { fullPath, filename } = await pdfService.generateOrderPdf(rec, shopCfg, getPdfRoot());
      await orderService.markPrinted(id);
      return { fullPath, filename };
    })
  );

  // ---------- Old sale receipt ----------
  ipcMain.handle('oldsale:peekNextInvoice', safe(() => oldSaleService.peekNextInvoice()));
  ipcMain.handle('oldsale:getDeclarationText', safe((lang) => oldSaleService.buildDeclarationText(lang)));
  ipcMain.handle('oldsale:save', safe((payload, lang) => oldSaleService.save(payload, lang)));
  ipcMain.handle('oldsale:get', safe((id) => oldSaleService.getById(id)));
  ipcMain.handle('oldsale:list', safe((filters) => oldSaleService.list(filters)));
  ipcMain.handle('oldsale:delete', safe((id) => oldSaleService.deleteOne(id)));
  ipcMain.handle('oldsale:markNoPaymentRequired', safe((id) => oldSaleService.markNoPaymentRequired(id)));
  ipcMain.handle(
    'oldsale:generatePdf',
    safe(async (id) => {
      const rec = await oldSaleService.getById(id);
      const shopCfg = await shopConfigService.getConfig();
      const { fullPath, filename } = await pdfService.generateOldSalePdf(rec, shopCfg, getPdfRoot());
      await oldSaleService.markPrinted(id);
      return { fullPath, filename };
    })
  );

  // ---------- Job card ----------
  ipcMain.handle('jobcard:peekNextInvoice', safe(() => jobCardService.peekNextInvoice()));
  ipcMain.handle('jobcard:save', safe((payload) => jobCardService.save(payload)));
  ipcMain.handle('jobcard:get', safe((id) => jobCardService.getById(id)));
  ipcMain.handle('jobcard:list', safe((filters) => jobCardService.list(filters)));
  ipcMain.handle('jobcard:delete', safe((id) => jobCardService.deleteOne(id)));
  ipcMain.handle('jobcard:updateStatus', safe((id, status) => jobCardService.updateStatus(id, status)));
  ipcMain.handle('jobcard:markNoPaymentRequired', safe((id) => jobCardService.markNoPaymentRequired(id)));
  ipcMain.handle(
    'jobcard:generatePdf',
    safe(async (id) => {
      const rec = await jobCardService.getById(id);
      const shopCfg = await shopConfigService.getConfig();
      const { fullPath, filename } = await pdfService.generateJobCardPdf(rec, shopCfg, getPdfRoot());
      await jobCardService.markPrinted(id);
      return { fullPath, filename };
    })
  );

  // ---------- Reports (separate section, not on main dashboard) ----------
  ipcMain.handle('reports:dueByBill', safe(() => reportService.dueByBill()));
  ipcMain.handle('reports:overdueByBill', safe(() => reportService.overdueByBill()));
  ipcMain.handle('reports:dueSummaryTotals', safe(() => reportService.dueSummaryTotals()));
  ipcMain.handle('reports:dueByCustomer', safe(() => reportService.dueByCustomer()));
  ipcMain.handle('reports:salesSummary', safe((from, to) => reportService.salesSummary(from, to)));
  ipcMain.handle('reports:advanceOutstanding', safe(() => reportService.advanceOutstanding()));
  ipcMain.handle('reports:pendingJobCards', safe(() => reportService.pendingJobCards()));
  ipcMain.handle('reports:monthlyStatement', safe((mobile, from, to) => ledgerService.monthlyStatement(mobile, from, to)));
  ipcMain.handle('reports:allCustomersMonthlyStatement', safe((from, to) => ledgerService.allCustomersMonthlyStatement(from, to)));

  // ---------- Customers ----------
  ipcMain.handle('customers:list', safe(() => customerService.list()));
  ipcMain.handle('customers:getDetail', safe((mobile) => customerService.getDetail(mobile)));
  ipcMain.handle('customers:updateProfile', safe((mobile, profile) => customerService.updateProfile(mobile, profile)));
  ipcMain.handle('customers:create', safe((data) => customerService.createCustomer(data)));
  ipcMain.handle('customers:allocatePayment', safe((mobile, payment) => customerService.allocatePaymentFIFO(mobile, payment)));
  ipcMain.handle('customers:getLedger', safe((mobile) => ledgerService.getCustomerLedger(mobile)));
  ipcMain.handle('customers:delete', safe((mobile) => customerService.deleteCustomer(mobile)));
  ipcMain.handle('ledger:reverseEntry', safe((entryId) => ledgerService.reverseEntry(entryId)));

  ipcMain.handle('printTemplates:list', safe((recordType) => printTemplateService.list(recordType)));
  ipcMain.handle('printTemplates:getById', safe((id) => printTemplateService.getById(id)));
  ipcMain.handle('printTemplates:save', safe((data) => printTemplateService.save(data)));
  ipcMain.handle('printTemplates:delete', safe((id) => printTemplateService.deleteOne(id)));

  // ---------- Backup / Restore ----------
  ipcMain.handle(
    'backup:export',
    safe(async () => {
      const result = await dialog.showSaveDialog({
        defaultPath: path.join(getBackupRoot(), `billing-backup-${new Date().toISOString().slice(0, 10)}.json`),
        filters: [{ name: 'JSON Backup', extensions: ['json'] }]
      });
      if (result.canceled || !result.filePath) return null;
      return backupService.exportBackup(result.filePath);
    })
  );
  ipcMain.handle(
    'backup:restore',
    safe(async () => {
      const result = await dialog.showOpenDialog({
        filters: [{ name: 'JSON Backup', extensions: ['json'] }],
        properties: ['openFile']
      });
      if (result.canceled || !result.filePaths[0]) return null;
      return backupService.restoreBackup(result.filePaths[0]);
    })
  );

  // ---------- PDF Bills browser ----------
  ipcMain.handle(
    'pdfBrowser:list',
    safe(async () => {
      const root = getPdfRoot();
      const out = [];
      for (const sub of Object.values(pdfService.SUBFOLDERS)) {
        const dir = path.join(root, sub);
        if (!fs.existsSync(dir)) continue;
        for (const name of fs.readdirSync(dir)) {
          if (!name.toLowerCase().endsWith('.pdf')) continue;
          const fullPath = path.join(dir, name);
          const stat = fs.statSync(fullPath);
          out.push({ folder: sub, name, fullPath, mtime: stat.mtimeMs });
        }
      }
      out.sort((a, b) => b.mtime - a.mtime); // latest first, by actual file-modified time
      return out;
    })
  );
  ipcMain.handle(
    'pdfBrowser:open',
    safe(async (fullPath) => {
      const err = await shell.openPath(fullPath);
      if (err) throw new Error(err);
      return true;
    })
  );
}

module.exports = { registerIpcHandlers, computeStatus };
