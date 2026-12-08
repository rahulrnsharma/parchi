async function loadShopSettingsForm() {
  const cfg = await callApi(window.api.shop.get());
  if (!cfg) return;
  cachedShopConfig = cfg;
  document.getElementById('shopName').value = cfg.shopName || '';
  document.getElementById('shopMobile').value = cfg.mobile || '';
  document.getElementById('shopAddress').value = cfg.address || '';
  document.getElementById('shopGstin').value = cfg.gstin || '';
  document.getElementById('shopBankName').value = cfg.bankName || '';
  document.getElementById('shopBankBranch').value = cfg.bankBranch || '';
  document.getElementById('shopIfsc').value = cfg.ifsc || '';
  document.getElementById('shopAccountNo').value = cfg.accountNo || '';
  document.getElementById('shopUpi').value = cfg.upiId || '';
  document.getElementById('shopShowMakingDefault').value = cfg.showMakingDefault ? 'yes' : 'no';
  const tplSelect = document.getElementById('shopDefaultTemplate');
  tplSelect.innerHTML = BILL_TEMPLATES.map((tpl) => `<option value="${tpl.id}">${t(tpl.labelKey)}</option>`).join('');
  tplSelect.value = cfg.defaultTemplate || 'classic-7x8';
  document.getElementById('shopCustomSuggestions').value = (cfg.customSuggestions || []).join('\n');
  document.getElementById('shopMinBookingAdvancePercent').value = cfg.minBookingAdvancePercent ?? 50;
  const qrPreview = document.getElementById('shopQrPreview');
  qrPreview.src = cfg.qrImageData || '';
  qrPreview.style.display = cfg.qrImageData ? 'block' : 'none';
  const logoPreview = document.getElementById('shopLogoPreview');
  logoPreview.src = cfg.logoImageData || '';
  logoPreview.style.display = cfg.logoImageData ? 'block' : 'none';
  updateProfileIcon();
  await renderCustomTemplatesList();
}

async function saveShopConfig() {
  const cfg = {
    shopName: document.getElementById('shopName').value || 'Sanwariya Jewellers',
    mobile: document.getElementById('shopMobile').value,
    address: document.getElementById('shopAddress').value,
    gstin: document.getElementById('shopGstin').value,
    bankName: document.getElementById('shopBankName').value,
    bankBranch: document.getElementById('shopBankBranch').value,
    ifsc: document.getElementById('shopIfsc').value,
    accountNo: document.getElementById('shopAccountNo').value,
    upiId: document.getElementById('shopUpi').value,
    showMakingDefault: document.getElementById('shopShowMakingDefault').value === 'yes',
    defaultTemplate: document.getElementById('shopDefaultTemplate').value,
    customSuggestions: document.getElementById('shopCustomSuggestions').value.split('\n').map((s) => s.trim()).filter(Boolean),
    minBookingAdvancePercent: parseFloat(document.getElementById('shopMinBookingAdvancePercent').value) || 50
  };
  const saved = await callApi(window.api.shop.save(cfg), 'Save failed');
  if (saved) { cachedShopConfig = saved; updateProfileIcon(); toast(currentLang === 'hi' ? 'Shop details save हो गईं' : 'Shop details saved'); }
}

async function resetShopConfigDefault() {
  if (!confirm(currentLang === 'hi' ? 'Sanwariya Jewellers की default details वापस लागू करें?' : 'Reset to default?')) return;
  const cfg = await callApi(window.api.shop.reset());
  if (cfg) { cachedShopConfig = cfg; await loadShopSettingsForm(); toast(currentLang === 'hi' ? 'Reset हो गया' : 'Reset done'); }
}

async function handleShopQrUpload() {
  const cfg = await callApi(window.api.shop.uploadQrFile());
  if (cfg) { cachedShopConfig = cfg; await loadShopSettingsForm(); toast(currentLang === 'hi' ? 'QR upload हो गया' : 'QR uploaded'); }
}
async function removeShopQr() {
  const cfg = await callApi(window.api.shop.removeQr());
  if (cfg) { cachedShopConfig = cfg; await loadShopSettingsForm(); toast(currentLang === 'hi' ? 'QR हटाया गया' : 'QR removed'); }
}

async function handleShopLogoUpload() {
  const cfg = await callApi(window.api.shop.uploadLogoFile());
  if (cfg) { cachedShopConfig = cfg; await loadShopSettingsForm(); toast(currentLang === 'hi' ? 'Logo upload हो गया' : 'Logo uploaded'); }
}
async function removeShopLogo() {
  const cfg = await callApi(window.api.shop.removeLogo());
  if (cfg) { cachedShopConfig = cfg; await loadShopSettingsForm(); toast(currentLang === 'hi' ? 'Logo हटाया गया' : 'Logo removed'); }
}

/* ---- Manage Templates (custom, variable-driven bill layouts) ---- */
const TEMPLATE_RECORD_TYPE_LABELS = { sale: 'Sale Bill', advance: 'Advance Booking', order: 'Order Receipt', oldsale: 'Old Sale Receipt', jobcard: 'Job Card' };

async function renderCustomTemplatesList() {
  const area = document.getElementById('customTemplatesListArea');
  if (!area) return;
  const templates = (await callApi(window.api.printTemplates.list())) || [];
  if (!templates.length) { area.innerHTML = `<div class="empty-note" data-i18n="no_custom_templates">No custom templates yet.</div>`; applyLang(); return; }
  area.innerHTML = `<table class="data-table"><thead><tr>
      <th data-i18n="template_name_label">Name</th><th data-i18n="template_record_type_label">Applies To</th><th></th>
    </tr></thead><tbody>${templates.map((tpl) => `
      <tr>
        <td style="text-align:left;">${escapeHtml(tpl.name)}</td>
        <td>${TEMPLATE_RECORD_TYPE_LABELS[tpl.recordType] || tpl.recordType}</td>
        <td>
          <button type="button" class="btn btn-outline btn-sm" onclick="openTemplateEditor('${tpl._id}')" data-i18n="edit_btn">Edit</button>
          <button type="button" class="btn btn-danger btn-sm" onclick="deleteCustomTemplate('${tpl._id}')" data-i18n="delete_btn">Delete</button>
        </td>
      </tr>`).join('')}</tbody></table>`;
  applyLang();
}

async function openTemplateEditor(id) {
  document.getElementById('templateEditorArea').style.display = 'block';
  if (id) {
    const tpl = await callApi(window.api.printTemplates.getById(id));
    if (!tpl) return;
    document.getElementById('tplEditId').value = tpl._id;
    document.getElementById('tplEditName').value = tpl.name;
    document.getElementById('tplEditRecordType').value = tpl.recordType;
    document.getElementById('tplEditWidth').value = tpl.widthIn;
    document.getElementById('tplEditHeight').value = tpl.heightIn;
    document.getElementById('tplEditHtml').value = tpl.htmlContent;
  } else {
    document.getElementById('tplEditId').value = '';
    document.getElementById('tplEditName').value = '';
    document.getElementById('tplEditRecordType').value = 'sale';
    document.getElementById('tplEditWidth').value = 7;
    document.getElementById('tplEditHeight').value = 8;
    document.getElementById('tplEditHtml').value = '';
  }
}

function closeTemplateEditor() {
  document.getElementById('templateEditorArea').style.display = 'none';
}

async function saveTemplateEditor() {
  const payload = {
    _id: document.getElementById('tplEditId').value || undefined,
    name: document.getElementById('tplEditName').value,
    recordType: document.getElementById('tplEditRecordType').value,
    widthIn: parseFloat(document.getElementById('tplEditWidth').value) || 7,
    heightIn: parseFloat(document.getElementById('tplEditHeight').value) || 8,
    htmlContent: document.getElementById('tplEditHtml').value
  };
  const saved = await callApi(window.api.printTemplates.save(payload), currentLang === 'hi' ? 'Template save नहीं हो पाया' : 'Could not save template');
  if (saved) {
    toast(currentLang === 'hi' ? 'Template save हो गया' : 'Template saved');
    closeTemplateEditor();
    await renderCustomTemplatesList();
  }
}

async function deleteCustomTemplate(id) {
  if (!confirm(currentLang === 'hi' ? 'इस template को delete करें?' : 'Delete this template?')) return;
  await callApi(window.api.printTemplates.delete(id), 'Delete failed');
  toast(currentLang === 'hi' ? 'Template delete हो गया' : 'Template deleted');
  await renderCustomTemplatesList();
}
