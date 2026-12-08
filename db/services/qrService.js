const QRCode = require('qrcode');

function buildUpiString(shopCfg, amount) {
  const params = [`pa=${encodeURIComponent(shopCfg.upiId)}`, `pn=${encodeURIComponent(shopCfg.shopName)}`, 'cu=INR'];
  if (amount > 0) params.push(`am=${Number(amount).toFixed(2)}`);
  return 'upi://pay?' + params.join('&');
}

/** Returns a base64 PNG data URI for the shop's QR — prefers an uploaded image
 *  over a UPI-ID-generated code, and returns null if neither is configured.
 *  `amount`, when given, is baked into the UPI intent (upi://...&am=<amount>)
 *  so scanning pre-fills that amount — only applies to the auto-generated
 *  code; an uploaded static image can't encode a dynamic amount. */
async function getShopQrDataUri(shopCfg, amount) {
  if (shopCfg.qrImageData) return shopCfg.qrImageData;
  if (!shopCfg.upiId) return null;
  return QRCode.toDataURL(buildUpiString(shopCfg, amount), { margin: 1, width: 200 });
}

module.exports = { buildUpiString, getShopQrDataUri };
