const OldSaleReceipt = require('../models/OldSaleReceipt');
const { getNextInvoiceNumber, peekNextInvoiceNumber } = require('../models/Counter');
const { round2 } = require('./calc');
const customerService = require('./customerService');

async function safeUpsertCustomer(data) {
  try {
    await customerService.upsertFromBill({ custMobile: data.custMobile, custName: data.custName, custAddress: data.custAddress });
  } catch (e) {
    console.error('[oldSaleService] customer upsert failed', e);
  }
}

async function peekNextInvoice() {
  return peekNextInvoiceNumber('oldsale');
}

/**
 * Legal declaration template — references Indian Contract Act 1872 (ss.124-125,
 * indemnity), Sale of Goods Act 1930 (incl. s.27, title transfer), and the
 * Bharatiya Nyaya Sanhita 2023 (stolen property), with Jaipur/Rajasthan
 * jurisdiction. This is a GENERAL TEMPLATE ONLY — have it reviewed by a
 * Jaipur advocate before relying on it in production.
 */
function buildDeclarationText(lang) {
  if (lang === 'en') {
    return `Declaration & Indemnity: I, the undersigned, declare that I am the lawful owner/authorised seller of the gold/silver items described above, that no third party holds any claim, lien or ownership interest in these items beyond mine, and that these items are not derived from theft or any unlawful source. I am selling them of my own free will, without coercion, and confirm that I have received full and final payment. In line with the general concept of indemnity under Sections 124-125 of the Indian Contract Act, 1872, should any third party assert a claim regarding the ownership/legality of these items in future, I shall be liable to indemnify the shop for any resulting loss. Ownership is deemed to pass entirely to the shop in accordance with the Sale of Goods Act, 1930 (including Section 27). This declaration does not override or remove the provisions of the Bharatiya Nyaya Sanhita, 2023 concerning stolen property, nor any statutory duty of the shop, and a private receipt cannot transfer criminal liability. Jurisdiction: Subject to applicable law, courts of competent jurisdiction at Jaipur, Rajasthan shall have jurisdiction. (Note: this is a general template; have it reviewed by a Jaipur advocate before production use.)`;
  }
  return `घोषणा एवं क्षतिपूर्ति: मैं, नीचे हस्ताक्षरकर्ता, घोषणा करता/करती हूँ कि मैं उपरोक्त वर्णित सोना/चांदी की वस्तुओं का वैध स्वामी/अधिकृत विक्रेता हूँ, तथा इन वस्तुओं पर मेरे अतिरिक्त किसी तीसरे पक्ष का कोई दावा, बंधक (lien) या स्वामित्व नहीं है, और ये वस्तुएं किसी चोरी या अवैध स्रोत से प्राप्त नहीं हैं। मैं इन्हें अपनी स्वतंत्र इच्छा से, बिना किसी दबाव के, विक्रय कर रहा/रही हूँ, और इसका पूर्ण एवं अंतिम भुगतान (Full & Final Payment) प्राप्त हो चुका है। भारतीय संविदा अधिनियम, 1872 की धारा 124-125 के अंतर्गत क्षतिपूर्ति (Indemnity) की सामान्य अवधारणा के अनुसार, यदि भविष्य में इन वस्तुओं के स्वामित्व/वैधता को लेकर कोई तीसरा पक्ष दावा करता है, तो मैं दुकान को होने वाली किसी भी हानि की क्षतिपूर्ति करने हेतु उत्तरदायी रहूँगा/रहूँगी। माल विक्रय अधिनियम, 1930 (विशेषतः धारा 27) के प्रावधानों के अनुसार स्वामित्व अब पूर्णतः दुकान को हस्तांतरित माना जाएगा। भारतीय न्याय संहिता, 2023 (Bharatiya Nyaya Sanhita, 2023) के अंतर्गत चोरी की संपत्ति से संबंधित प्रावधानों या दुकान के वैधानिक कर्तव्यों को यह घोषणा समाप्त या अधिक्रमित नहीं करती, और किसी निजी रसीद से आपराधिक दायित्व स्थानांतरित नहीं होता। क्षेत्राधिकार / Jurisdiction: Subject to applicable law, courts of competent jurisdiction at Jaipur, Rajasthan shall have jurisdiction. (सूचना: यह एक सामान्य template है; उत्पादन उपयोग से पहले जयपुर के किसी अधिवक्ता से इसकी समीक्षा अवश्य करवाएं।)`;
}

async function save(payload, lang) {
  const totalAmount = round2((payload.items || []).reduce((s, it) => s + (Number(it.amount) || 0), 0));
  const isNew = !payload._id;
  const data = {
    date: payload.date,
    custName: (payload.custName || '').trim(),
    custMobile: payload.custMobile || '',
    custAddress: (payload.custAddress || '').trim(),
    idProof: payload.idProof || '',
    items: (payload.items || []).map((it) => ({
      desc: it.desc || '',
      weight: Number(it.weight) || 0,
      amount: Number(it.amount) || 0
    })),
    totalAmount,
    declarationText: buildDeclarationText(lang),
    signedAck: !!payload.signedAck
  };
  if (isNew) {
    data.invoiceNo = await getNextInvoiceNumber('oldsale');
    const doc = new OldSaleReceipt(data);
    await doc.save();
    await safeUpsertCustomer(data);
    return doc.toObject();
  }
  const existing = await OldSaleReceipt.findById(payload._id);
  if (!existing) throw new Error('NOT_FOUND');
  data.invoiceNo = existing.invoiceNo;
  data.revision = existing.everPrinted ? existing.revision + 1 : existing.revision;
  data.everPrinted = existing.everPrinted;
  Object.assign(existing, data);
  await existing.save();
  await safeUpsertCustomer(data);
  return existing.toObject();
}

async function markPrinted(id) {
  const doc = await OldSaleReceipt.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  doc.everPrinted = true;
  await doc.save();
  return doc.toObject();
}

/** "Mark Completed — No Payment Due" (Part D) — plain closure flag; an Old
 *  Sale Receipt is a one-time buy record with no partial-due concept. */
async function markNoPaymentRequired(id) {
  const doc = await OldSaleReceipt.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  doc.noPaymentRequired = true;
  await doc.save();
  return doc.toObject();
}

async function getById(id) {
  const doc = await OldSaleReceipt.findById(id);
  return doc ? doc.toObject() : null;
}

async function list(filters = {}) {
  const q = {};
  if (filters.invoiceNo) q.invoiceNo = { $regex: filters.invoiceNo, $options: 'i' };
  if (filters.custName) q.custName = { $regex: filters.custName, $options: 'i' };
  if (filters.date) q.date = filters.date;
  return OldSaleReceipt.find(q).sort({ createdAt: -1 }).lean();
}

async function deleteOne(id) {
  await OldSaleReceipt.findByIdAndDelete(id);
}

module.exports = { peekNextInvoice, buildDeclarationText, save, markPrinted, markNoPaymentRequired, getById, list, deleteOne };
