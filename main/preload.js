const { contextBridge, ipcRenderer } = require('electron');

/** Thin wrapper so renderer code just calls window.api.sale.save(x) etc. */
function invoke(channel) {
  return (...args) => ipcRenderer.invoke(channel, ...args);
}

contextBridge.exposeInMainWorld('api', {
  print: {
    show: invoke('print:show'),
    listPrinters: invoke('print:listPrinters'),
    saveToPdf: invoke('print:saveToPdf')
  },
  rates: {
    get: invoke('rates:get'),
    set: invoke('rates:set')
  },
  shop: {
    get: invoke('shop:get'),
    save: invoke('shop:save'),
    reset: invoke('shop:reset'),
    uploadQrFile: invoke('shop:uploadQrFile'), // opens native file picker in main
    removeQr: invoke('shop:removeQr'),
    getQrDataUri: invoke('shop:getQrDataUri'),
    uploadLogoFile: invoke('shop:uploadLogoFile'),
    removeLogo: invoke('shop:removeLogo')
  },
  state: {
    get: invoke('state:get'),
    save: invoke('state:save')
  },
  sale: {
    peekNextInvoice: invoke('sale:peekNextInvoice'),
    save: invoke('sale:save'),
    get: invoke('sale:get'),
    list: invoke('sale:list'),
    delete: invoke('sale:delete'),
    addPayment: invoke('sale:addPayment'),
    updateExpectedPayment: invoke('sale:updateExpectedPayment'),
    markFullyPaid: invoke('sale:markFullyPaid'),
    removePayment: invoke('sale:removePayment'),
    markNoPaymentRequired: invoke('sale:markNoPaymentRequired'),
    generatePdf: invoke('sale:generatePdf'),
    generatePaymentPdf: invoke('sale:generatePaymentPdf')
  },
  advance: {
    peekNextInvoice: invoke('advance:peekNextInvoice'),
    save: invoke('advance:save'),
    get: invoke('advance:get'),
    list: invoke('advance:list'),
    delete: invoke('advance:delete'),
    markNoPaymentRequired: invoke('advance:markNoPaymentRequired'),
    generatePdf: invoke('advance:generatePdf')
  },
  order: {
    peekNextInvoice: invoke('order:peekNextInvoice'),
    saveEstimation: invoke('order:saveEstimation'),
    bookOrder: invoke('order:bookOrder'),
    addOrderPayment: invoke('order:addOrderPayment'),
    addMetalAdvance: invoke('order:addMetalAdvance'),
    completeOrder: invoke('order:completeOrder'),
    markCompletedNoPayment: invoke('order:markCompletedNoPayment'),
    get: invoke('order:get'),
    list: invoke('order:list'),
    delete: invoke('order:delete'),
    generatePdf: invoke('order:generatePdf')
  },
  oldsale: {
    peekNextInvoice: invoke('oldsale:peekNextInvoice'),
    getDeclarationText: invoke('oldsale:getDeclarationText'),
    save: invoke('oldsale:save'),
    get: invoke('oldsale:get'),
    list: invoke('oldsale:list'),
    delete: invoke('oldsale:delete'),
    markNoPaymentRequired: invoke('oldsale:markNoPaymentRequired'),
    generatePdf: invoke('oldsale:generatePdf')
  },
  jobcard: {
    peekNextInvoice: invoke('jobcard:peekNextInvoice'),
    save: invoke('jobcard:save'),
    get: invoke('jobcard:get'),
    list: invoke('jobcard:list'),
    delete: invoke('jobcard:delete'),
    updateStatus: invoke('jobcard:updateStatus'),
    markNoPaymentRequired: invoke('jobcard:markNoPaymentRequired'),
    generatePdf: invoke('jobcard:generatePdf')
  },
  reports: {
    dueByBill: invoke('reports:dueByBill'),
    overdueByBill: invoke('reports:overdueByBill'),
    dueSummaryTotals: invoke('reports:dueSummaryTotals'),
    dueByCustomer: invoke('reports:dueByCustomer'),
    salesSummary: invoke('reports:salesSummary'),
    advanceOutstanding: invoke('reports:advanceOutstanding'),
    pendingJobCards: invoke('reports:pendingJobCards'),
    monthlyStatement: invoke('reports:monthlyStatement'),
    allCustomersMonthlyStatement: invoke('reports:allCustomersMonthlyStatement')
  },
  customers: {
    list: invoke('customers:list'),
    getDetail: invoke('customers:getDetail'),
    updateProfile: invoke('customers:updateProfile'),
    create: invoke('customers:create'),
    allocatePayment: invoke('customers:allocatePayment'),
    getLedger: invoke('customers:getLedger'),
    delete: invoke('customers:delete')
  },
  ledger: {
    reverseEntry: invoke('ledger:reverseEntry')
  },
  printTemplates: {
    list: invoke('printTemplates:list'),
    getById: invoke('printTemplates:getById'),
    save: invoke('printTemplates:save'),
    delete: invoke('printTemplates:delete')
  },
  backup: {
    export: invoke('backup:export'),
    restore: invoke('backup:restore')
  },
  pdfBrowser: {
    list: invoke('pdfBrowser:list'),
    open: invoke('pdfBrowser:open')
  }
});
