// Reads the page you are on (only after you press the button), builds a link with the job text in the URL fragment,
// and opens it in a new tab. The fragment is never sent to a server; the app reads it in your browser and clears it.
const APP = 'https://novrantatsstudio.com/app';
function grab() {
  const sel = String(getSelection() || '').trim();
  const main = document.querySelector('main, article, [role="main"]');
  const text = (sel.length > 80 ? sel : ((main && main.innerText) || document.body.innerText || '')).replace(/\n{3,}/g, '\n\n').trim();
  const og = document.querySelector('meta[property="og:site_name"]');
  return { t: (document.querySelector('h1') || {}).innerText || document.title || '', c: (og && og.content) || location.hostname.replace(/^www\./, ''), j: text.slice(0, 20000) };
}
document.getElementById('go').onclick = async () => {
  const m = document.getElementById('m');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: grab });
    if (!result || result.j.length < 80) { m.innerHTML = '<small>Could not find a job description here. Select the text and try again.</small>'; return; }
    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify({ t: result.t.slice(0, 120), c: result.c.slice(0, 120), j: result.j })))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await chrome.tabs.create({ url: APP + '#jd=' + b64 });
    window.close();
  } catch (e) { m.innerHTML = '<small>This page cannot be read (browser pages and some stores block extensions). Copy the text instead.</small>'; }
};
