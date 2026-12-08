let _pdfBrowserList = [];

async function renderPdfBrowser() {
  const list = document.getElementById('pdfBrowserList');
  list.innerHTML = `<div class="empty-note">Loading...</div>`;
  const all = (await callApi(window.api.pdfBrowser.list())) || [];
  _pdfBrowserList = all;
  applyPdfBrowserFilter();
}
function applyPdfBrowserFilter() {
  const q = document.getElementById('pdfSearchBox').value.toLowerCase().trim();
  const folderFilter = document.getElementById('pdfFolderFilter').value;
  const filtered = _pdfBrowserList.filter((item) => {
    if (folderFilter !== 'all' && item.folder !== folderFilter) return false;
    if (q && !item.name.toLowerCase().includes(q)) return false;
    return true;
  });
  const list = document.getElementById('pdfBrowserList');
  if (!filtered.length) { list.innerHTML = `<div class="empty-note">${currentLang === 'hi' ? 'कोई PDF नहीं मिली' : 'No PDFs found'}</div>`; return; }
  list.innerHTML = filtered.map((item, i) => `
    <div class="pdf-row" onclick="openPdfFile(${i})">
      <span><span class="pdf-folder-tag">${item.folder}</span>${escapeHtml(item.name)}</span>
      <span style="color:var(--gray);font-size:11px;">${new Date(item.mtime).toLocaleString()}</span>
    </div>`).join('');
  window._pdfBrowserFiltered = filtered;
}
async function openPdfFile(idx) {
  const item = (window._pdfBrowserFiltered || [])[idx];
  if (!item) return;
  await callApi(window.api.pdfBrowser.open(item.fullPath));
}
