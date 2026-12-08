async function exportBackupNow() {
  const result = await callApi(window.api.backup.export());
  if (!result) return; // user cancelled the save dialog, or a real error was already toasted
  toast(currentLang === 'hi' ? `Backup बन गया: ${result.recordCount} records` : `Backup created: ${result.recordCount} records`);
}
async function restoreBackupNow() {
  if (!confirm(currentLang === 'hi' ? 'यह मौजूदा सारा data overwrite कर देगा। जारी रखें?' : 'This will overwrite all current data. Continue?')) return;
  const result = await callApi(window.api.backup.restore());
  if (!result) return;
  toast(currentLang === 'hi' ? 'Restore हो गया' : 'Restore complete');
  // Reload everything so the UI reflects the restored data.
  await initSaleBillTab();
  await loadShopSettingsForm();
  refreshSavedRecords();
}
