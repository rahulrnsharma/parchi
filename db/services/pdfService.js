const fs = require('fs');
const path = require('path');
const { jsPDF } = require('jspdf');
const { computeStatus } = require('./calc');
const { getShopQrDataUri } = require('./qrService');

function money(n) {
  return 'Rs.' + (Number(n) || 0).toFixed(2);
}
function sanitizeFilename(str) {
  return String(str || '').trim().replace(/[^a-zA-Z0-9]+/g, '').slice(0, 40) || 'NA';
}

const SUBFOLDERS = {
  estimation: 'Estimation',
  gst: 'GST',
  advance: 'Advance',
  order: 'OrderReceipts',
  oldsale: 'OldSale',
  jobcard: 'JobCard',
  payment: 'PaymentSlips'
};

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

/** Writes a jsPDF document to the correct folder and returns the absolute path. */
function writeDoc(doc, pdfRootDir, subfolderKey, filename) {
  const subDir = path.join(pdfRootDir, SUBFOLDERS[subfolderKey] || 'Misc');
  ensureDir(subDir);
  const fullPath = path.join(subDir, filename);
  const buffer = Buffer.from(doc.output('arraybuffer'));
  fs.writeFileSync(fullPath, buffer);
  return fullPath;
}

async function maybeAddQr(doc, shopCfg, x, y, size) {
  const qr = await getShopQrDataUri(shopCfg);
  if (qr) {
    try {
      doc.addImage(qr, 'PNG', x, y, size, size);
    } catch (e) {
      console.error('[pdfService] QR embed failed', e);
    }
  }
}

function newDoc(title) {
  const doc = new jsPDF({ unit: 'pt', format: [504, 576] }); // ~7x8in portrait
  doc.setProperties({ title });
  return doc;
}

async function generateSaleBillPdf(bill, shopCfg, pdfRootDir) {
  const filename = `${bill.mode === 'gst' ? 'GST' : 'Estimation'}-${bill.invoiceNo}-${sanitizeFilename(bill.custName)}-${bill.date}${bill.revision > 1 ? '-Rev' + bill.revision : ''}.pdf`;
  const doc = newDoc(filename.replace('.pdf', ''));
  let y = 30;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(shopCfg.shopName, 252, y, { align: 'center' });
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(shopCfg.address, 252, y, { align: 'center' });
  y += 16;
  doc.setFontSize(9);
  doc.text(`Invoice No: ${bill.invoiceNo}    Date: ${bill.date}`, 20, y);
  y += 14;
  doc.text(`Customer: ${bill.custName || ''}`, 20, y);
  y += 12;
  if (bill.custAddress) {
    doc.text(`Address: ${bill.custAddress}`, 20, y);
    y += 12;
  }
  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text('S.No  Description               NetWt   Rate    Making    Amount', 20, y);
  y += 10;
  doc.setFont('helvetica', 'normal');
  (bill.rows || [])
    .filter((r) => r.desc || r.amount)
    .forEach((r, i) => {
      const line = `${i + 1}. ${(r.desc || '').padEnd(24)} ${r.material === 'service' ? '-' : r.netWt}  ${r.material === 'service' ? '-' : r.rate}  ${money(r.makingAmount)}  ${money(r.amount)}`;
      doc.text(line, 20, y);
      y += 12;
    });
  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text(`Total: ${money(bill.subtotal)}`, 20, y);
  y += 12;
  if (bill.mode === 'gst') {
    doc.text(`CGST: ${money(bill.cgstAmt)}   SGST: ${money(bill.sgstAmt)}`, 20, y);
    y += 12;
  }
  if (bill.exchangeTotal > 0) {
    doc.text(`Less Old Exchange: -${money(bill.exchangeTotal)}`, 20, y);
    y += 12;
  }
  doc.text(`Grand Total: ${money(bill.grandTotal)}`, 20, y);
  y += 18;

  if (bill.isDue || bill.grandTotal < 0) {
    const totalPaid = (bill.payments || []).reduce((s, p) => s + p.amount, 0);
    const status = computeStatus(bill.grandTotal, totalPaid);
    doc.setFont('helvetica', 'normal');
    doc.text(`Status: ${status.kind.toUpperCase()}   Remaining: ${money(Math.abs(status.remaining))}`, 20, y);
    y += 14;
    (bill.payments || []).forEach((p, i) => {
      doc.text(`Payment ${i + 1}: ${p.date} - ${money(p.amount)}`, 20, y);
      y += 11;
    });
    y += 6;
  }

  await maybeAddQr(doc, shopCfg, 440, 480, 60);
  const fullPath = writeDoc(doc, pdfRootDir, bill.mode, filename);
  return { fullPath, filename };
}

async function generateAdvancePdf(rec, shopCfg, pdfRootDir) {
  const filename = `Advance-${rec.invoiceNo}-${sanitizeFilename(rec.custName)}-${rec.date}${rec.revision > 1 ? '-Rev' + rec.revision : ''}.pdf`;
  const doc = newDoc(filename.replace('.pdf', ''));
  let y = 30;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(shopCfg.shopName, 252, y, { align: 'center' });
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Receipt No: ${rec.invoiceNo}   Date: ${rec.date}`, 20, y);
  y += 14;
  doc.text(`Customer: ${rec.custName || ''}`, 20, y);
  y += 12;
  doc.text(`Item: ${rec.itemDesc || ''}`, 20, y);
  y += 14;
  (rec.payments || []).forEach((p, i) => {
    doc.text(`Payment ${i + 1}: ${p.date} - ${money(p.amount)}`, 20, y);
    y += 12;
  });
  const total = (rec.payments || []).reduce((s, p) => s + p.amount, 0);
  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text(`Total Advance: ${money(total)}`, 20, y);
  y += 16;
  await maybeAddQr(doc, shopCfg, 440, 480, 60);
  const fullPath = writeDoc(doc, pdfRootDir, 'advance', filename);
  return { fullPath, filename };
}

async function generateOrderPdf(rec, shopCfg, pdfRootDir) {
  const filename = `Order-${rec.invoiceNo}-${sanitizeFilename(rec.custName)}-${rec.date}${rec.revision > 1 ? '-Rev' + rec.revision : ''}.pdf`;
  const doc = newDoc(filename.replace('.pdf', ''));
  let y = 30;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(shopCfg.shopName, 252, y, { align: 'center' });
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Order No: ${rec.invoiceNo}   Date: ${rec.date}`, 20, y);
  y += 14;
  doc.text(`Customer: ${rec.custName || ''}`, 20, y);
  y += 12;
  doc.text(`Order: ${rec.orderDesc || ''}`, 20, y);
  y += 12;
  doc.text(`Stage: ${(rec.stage || 'estimation').toUpperCase()}`, 20, y);
  y += 14;
  const totalPaid = (rec.payments || []).reduce((s, p) => s + p.amount, 0);
  const goldApplied = (rec.metalAdvances || []).reduce((s, m) => s + m.fineWeight, 0);
  if (rec.stage === 'completed') {
    doc.text(`Final Weight: ${rec.finalWeight}g   Rate: ${money(rec.finalRate)}/g`, 20, y);
    y += 14;
    doc.text(`Total Value: ${money(rec.finalTotalValue)}`, 20, y);
    y += 12;
    doc.text(`Paid: ${money(totalPaid)}`, 20, y);
    y += 12;
    doc.setFont('helvetica', 'bold');
    doc.text(`Balance: ${money(rec.finalTotalValue - totalPaid - goldApplied * rec.finalRate)}`, 20, y);
  } else if (rec.stage === 'booked') {
    doc.text(`Booking: ${rec.bookingType === 'rate_locked' ? 'Rate Locked ' + money(rec.lockedRate) + '/g' : 'Open Rate'}`, 20, y);
    y += 14;
    doc.text(`Estimated Value: ${money(rec.estimatedValue)}`, 20, y);
    y += 12;
    doc.setFont('helvetica', 'bold');
    doc.text(`Advance Received: ${money(totalPaid)}`, 20, y);
  } else {
    doc.text(`Est. Weight: ${rec.estWeight}g   Est. Making: ${money(rec.estMakingCharge)}`, 20, y);
  }
  y += 16;
  await maybeAddQr(doc, shopCfg, 440, 480, 60);
  const fullPath = writeDoc(doc, pdfRootDir, 'order', filename);
  return { fullPath, filename };
}

async function generateOldSalePdf(rec, shopCfg, pdfRootDir) {
  const filename = `OldSale-${rec.invoiceNo}-${sanitizeFilename(rec.custName)}-${rec.date}${rec.revision > 1 ? '-Rev' + rec.revision : ''}.pdf`;
  const doc = newDoc(filename.replace('.pdf', ''));
  let y = 30;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(shopCfg.shopName, 252, y, { align: 'center' });
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Receipt No: ${rec.invoiceNo}   Date: ${rec.date}`, 20, y);
  y += 14;
  doc.text(`Seller: ${rec.custName || ''}`, 20, y);
  y += 12;
  (rec.items || []).forEach((it, i) => {
    doc.text(`${i + 1}. ${it.desc || ''}  ${it.weight}g  ${money(it.amount)}`, 20, y);
    y += 12;
  });
  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text(`Total: ${money(rec.totalAmount)}`, 20, y);
  y += 16;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  const lines = doc.splitTextToSize(rec.declarationText || '', 460);
  doc.text(lines, 20, y);
  // No QR on Old Sale — money flows shop -> customer here, nothing to collect.
  const fullPath = writeDoc(doc, pdfRootDir, 'oldsale', filename);
  return { fullPath, filename };
}

async function generateJobCardPdf(rec, shopCfg, pdfRootDir) {
  const filename = `JobCard-${rec.invoiceNo}-${sanitizeFilename(rec.custName)}-${rec.dateReceived}${rec.revision > 1 ? '-Rev' + rec.revision : ''}.pdf`;
  const doc = newDoc(filename.replace('.pdf', ''));
  let y = 30;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(shopCfg.shopName, 252, y, { align: 'center' });
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Job No: ${rec.invoiceNo}   Status: ${rec.status}`, 20, y);
  y += 14;
  doc.text(`Received: ${rec.dateReceived}   Expected: ${rec.dateExpected || '-'}`, 20, y);
  y += 14;
  doc.text(`Customer: ${rec.custName || ''}`, 20, y);
  y += 12;
  doc.text(`Item: ${rec.itemDesc || ''}`, 20, y);
  y += 12;
  doc.text(`Expected Charge: ${money(rec.charge)}`, 20, y);
  y += 16;
  if (rec.charge > 0) await maybeAddQr(doc, shopCfg, 440, 480, 60);
  const fullPath = writeDoc(doc, pdfRootDir, 'jobcard', filename);
  return { fullPath, filename };
}

async function generatePaymentPdf(bill, payRows, shopCfg, pdfRootDir, filenameHint) {
  const filename = `${filenameHint}.pdf`;
  const doc = newDoc(filenameHint);
  let y = 30;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(shopCfg.shopName, 252, y, { align: 'center' });
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Invoice: ${bill.invoiceNo}   Customer: ${bill.custName || ''}`, 20, y);
  y += 16;
  payRows.forEach((p, i) => {
    doc.text(`${i + 1}. ${p.date}  Received: ${money(p.amount)}  Balance: ${money(p.balance)}`, 20, y);
    y += 12;
  });
  await maybeAddQr(doc, shopCfg, 440, 480, 60);
  const fullPath = writeDoc(doc, pdfRootDir, 'payment', filename);
  return { fullPath, filename };
}

module.exports = {
  SUBFOLDERS,
  generateSaleBillPdf,
  generateAdvancePdf,
  generateOrderPdf,
  generateOldSalePdf,
  generateJobCardPdf,
  generatePaymentPdf
};
