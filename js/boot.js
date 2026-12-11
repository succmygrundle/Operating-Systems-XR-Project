// Keep the menu and vulnerability list usable when WebGL is unavailable.
const listMode = new URLSearchParams(location.search).get('view') === 'list';
try {
  if (listMode) await (await import('./list.js')).startList();
  else await import('./app.js');
} catch (error) {
  console.warn('CyberOS 3D view unavailable:', error);
  try { await (await import('./list.js')).startList('3D is unavailable in this browser. You can still explore the CVE list below.'); }
  catch {
    document.body.classList.add('list-mode');
    const view = document.getElementById('listView'); view.hidden = false;
    view.textContent = 'CyberOS could not load. Check that the complete cyber folder was uploaded, then refresh.';
    document.getElementById('pillText').textContent = 'Unable to load';
    document.getElementById('micBtn').disabled = true;
  }
}
