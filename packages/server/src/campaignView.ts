import type { Summary } from './stats';

export const campaignStyles = `
.sources{margin:20px 0 0;padding:0;overflow-wrap:anywhere}
.sources :is(button,select,input){font:600 15px Jost,system-ui,sans-serif;color:inherit;border:none;background:transparent;min-width:0}
.sources :is(button,select,summary){cursor:pointer}
.sources :is(button,summary):hover{color:#1e4c9a}
.sources .primary{display:flex;align-items:center;justify-content:center;gap:7px;background:#1a1a1a;color:#fff;padding:0 15px;height:42px;border-radius:5px;white-space:nowrap;font-weight:700}
.sources .primary:hover{background:#1e4c9a;color:white}
.source-bar,.source-line,.sources label,.source-link,.sources .choose,.sources summary,.scope{display:flex;align-items:center;gap:9px}
.source-bar{padding:14px 16px;gap:15px}
.sources :is(label,summary){text-transform:uppercase;font-size:12px;font-weight:700;letter-spacing:.09em}
.sources :is(select,input){border:1.5px solid;border-radius:5px;height:42px;font-size:16px;flex:1;padding:0 11px}
.sources select{max-width:320px;background:#f2f6f8;font-weight:700;text-overflow:ellipsis}
#new-link{margin-left:auto}
#new-link span{font-size:21px}
#create-link,#link-status:not(:empty){padding:12px 16px;background:#f2f6f8;border-top:1px solid #dce4e9}
#link-status{color:#1e4c9a;font-weight:600}
.source-line{margin-top:7px;flex-wrap:wrap}
.source-line input{flex:1 1 195px;background:white}
.sources details{padding:0 16px;border-top:1px solid #dce4e9}
.sources summary{padding:12px 0;list-style:none}
.sources summary::-webkit-details-marker{display:none}
.sources summary:before{content:'';width:7px;height:7px;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(-45deg);margin:0 3px}
.sources details[open] summary:before{transform:rotate(45deg);margin-bottom:4px}
.sources .source-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;padding:2px 4px 2px 8px;border-top:1px solid #dce4e9}
.sources .no-links{padding:6px 0 16px;color:#55636d;font-size:14px}
.sources .source-row:last-child{margin-bottom:7px}
.sources .selected{background:#e4f0ff;border-radius:4px;box-shadow:inset 3px 0 #1e4c9a}
.sources .choose{padding:0;text-align:left;font-size:14px;font-weight:700;min-height:44px}
.sources .choose:hover{text-decoration:underline}
.sources .selected .choose{color:#1e4c9a}
.sources .symbol{display:grid;place-items:center;width:26px;height:26px;flex:none;border-radius:6px;color:#1e4c9a;background:#e4f0ff}
.sources .instagram{background:#fce6f3;color:#c2187a}
.sources svg{width:17px;height:17px;flex:none}
.source-link{font-weight:500;gap:0;font-size:13px;color:#55636d}
.source-link b{color:#1a1a1a}
.sources :is(.copy-link,.delete-link){display:grid;place-items:center;padding:0;width:44px;height:44px;flex:none}
.source-link span{margin-right:6px}
.sources .delete-link{color:#9d2732;border-radius:5px}
.sources .delete-link:hover{color:#8a1423;background:#fbecee}
.sources dialog{color:#1a1a1a;border:2px solid;border-radius:7px;background:#fff;box-shadow:4px 4px #1a1a1a;width:min(390px,90vw);padding:20px}
.sources dialog::backdrop{background:rgba(18,27,34,.42)}
.sources dialog h3{font-size:18px;letter-spacing:0}
.sources dialog p{font-size:15px;margin:8px 0 18px}
.sources dialog .source-line{justify-content:flex-end}
.sources dialog .primary{background:#a52231}
.sources dialog .primary:hover{background:#831827}
.sources dialog #keep-link{height:44px;padding:0 12px}
.sources button:disabled{opacity:.6;cursor:wait}
.scope{justify-content:space-between;flex-wrap:wrap}
.scope span{text-transform:none;font-size:13px;letter-spacing:0;color:#1e4c9a;overflow-wrap:anywhere}
@media (max-width:700px){
 .sources .source-row{grid-template-columns:minmax(0,1fr);gap:0;padding:2px 0 3px 8px}
 .source-link{font-size:14px}
 .source-link span{margin-right:auto}
 .source-bar{display:grid;grid-template-columns:1fr auto;padding:12px;gap:10px}
 .sources select{grid-row:2;grid-column:1/-1;max-width:none;width:100%}
 .sources details{padding:0 10px}
 .sources .primary{padding:0 10px}
 .sources label{font-size:11px}
 .who small{overflow-wrap:anywhere}
}
@media (max-width:400px){.source-bar label svg{display:none}.page{padding:16px 14px 32px 10px}.logo{gap:3px}.lc{width:27px;height:38px;font-size:16px}.range{font-size:10px;letter-spacing:.05em}}
`;

export const campaignScript = `
(() => {
  const picker = document.getElementById('source');
  if (!picker) return;
  const status = document.getElementById('link-status');
  const form = document.getElementById('create-link');
  const toggle = document.getElementById('new-link');
  const input = document.getElementById('link-name');
  const drawer = document.querySelector('.sources details');
  function filter(code, created = false) {
    const url = new URL(location.href);
    if (code) url.searchParams.set('source', code);
    else url.searchParams.delete('source');
    if (created || drawer.open) url.searchParams.delete('compact');
    else url.searchParams.set('compact', '1');
    location.assign(url);
  }
  if (new URL(location.href).searchParams.has('compact')) drawer.open = false;
  picker.onchange = () => filter(picker.value);
  document.querySelectorAll('.choose').forEach(b => {
    b.onclick = () => filter(b.dataset.code === picker.value ? '' : b.dataset.code);
  });
  document.querySelectorAll('.copy-link').forEach(b => {
    b.onclick = async () => {
      const url = 'https://wheel-deal.pages.dev/' + b.dataset.code;
      try {
        await navigator.clipboard.writeText(url);
        status.textContent = 'Copied ' + url;
      } catch {
        status.textContent = 'Select and copy this link · ' + url;
      }
    };
  });
  const dialog = document.getElementById('delete-dialog');
  const confirmDelete = document.getElementById('confirm-delete');
  let target;
  document.querySelectorAll('.delete-link').forEach(button => {
    button.onclick = () => {
      target = button;
      const name = button.closest('.source-row').querySelector('.choose').textContent;
      document.getElementById('delete-title').textContent = 'Delete link for “' + name + '”?';
      dialog.showModal();
    };
  });
  document.getElementById('keep-link').onclick = () => dialog.close();
  confirmDelete.onclick = async () => {
    const code = target.dataset.code;
    dialog.close();
    target.disabled = true;
    status.textContent = 'Deleting link…';
    try {
      const response = await fetch(location.href, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      });
      if (response.status === 204 || response.status === 404) {
        filter(picker.value === code ? '' : picker.value);
        return;
      }
      throw new Error('Delete failed');
    } catch {
      status.textContent = 'Could not confirm deletion. Refresh to check your links.';
      target.disabled = false;
    }
  };
  function editing(show) {
    form.hidden = !show;
    toggle.setAttribute('aria-expanded', String(show));
    status.textContent = '';
    (show ? input : toggle).focus();
  }
  toggle.onclick = () => editing(form.hidden);
  document.getElementById('cancel-link').onclick = () => editing(false);
  form.onkeydown = e => { if (e.key === 'Escape') editing(false); };
  form.onsubmit = async e => {
    e.preventDefault();
    const submit = form.querySelector('[type=submit]');
    if (submit.disabled) return;
    submit.disabled = true;
    status.textContent = 'Creating link…';
    try {
      const result = await fetch(location.href, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: input.value })
      });
      const data = await result.json();
      if (result.ok && data.code) filter(data.code, true);
      else status.textContent = data.error || 'Could not create the link. Try again.';
    } catch {
      status.textContent = 'Could not confirm the link. Refresh the dashboard to check.';
    } finally {
      submit.disabled = false;
    }
  };
})();
`;

const icon = (path: string) => `<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" fill="none">${path}</svg>`;
const camera = icon('<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.6" r=".5"/>');
const chain = icon('<path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m3 6a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2"/>');
const copy = icon('<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h1"/>');
const trash = icon('<path d="M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7"/>');
const funnel = icon('<path d="M3 5h18l-7 8v6l-4 2v-8Z"/>');

export function campaignPanel({ campaigns, source }: Summary, esc: (text: string) => string) {
  const links = campaigns.filter(c => c.deletedAt === null);
  const options = campaigns.map(c => ({ code: c.code, name: c.deletedAt === null ? c.name : c.name + ' (deleted)' }));
  options.push({ code: 'none', name: 'Unattributed' });
  const selected = options.find(c => c.code === source)?.name ?? 'All traffic';
  const rows = links.map(c => {
    const active = c.code === source;
    const ig = /\b(ig|instagram)\b/i.test(c.name);
    return `<div class="source-row${active ? ' selected' : ''}">
      <button class="choose" data-code="${c.code}" aria-pressed="${active}"><span class="symbol${ig ? ' instagram' : ''}">${ig ? camera : chain}</span>${esc(c.name)}</button>
      <div class="source-link"><span>wheel-deal.pages.dev/<b>${c.code}</b></span>
        <button class="copy-link" data-code="${c.code}" aria-label="Copy link for ${esc(c.name)}" title="Copy link">${copy}</button>
        <button class="delete-link" data-code="${c.code}" aria-label="Delete link for ${esc(c.name)}" title="Delete link">${trash}</button>
      </div>
    </div>`;
  }).join('');
  const html = `<section class="card sources" aria-label="Campaign controls">
    <div class="source-bar">
      <label for="source">${funnel}Traffic source</label>
      <select id="source"><option value="">All traffic</option>${options.map(c => `<option value="${c.code}"${source === c.code ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      <button class="primary" id="new-link" aria-expanded="false" aria-controls="create-link"><span aria-hidden="true">+</span> New link</button>
    </div>
    <form hidden method="post" id="create-link">
      <label for="link-name">Campaign name · private</label>
      <div class="source-line"><input id="link-name" maxlength="48" required autocomplete="off" placeholder="e.g. Holiday Stories">
      <button class="primary" type="submit">Generate link</button><button type="button" id="cancel-link">Cancel</button></div>
    </form>
    <div role="status" id="link-status"></div>
    <details open><summary>Campaign links</summary>
      ${rows || '<div class="no-links">No campaign links yet. Choose New link to create one.</div>'}
    </details>
    <dialog id="delete-dialog" aria-labelledby="delete-title" aria-describedby="delete-info">
      <h3 id="delete-title"></h3>
      <p id="delete-info">The link will still open the game. New visitors won’t count toward this campaign. Existing player history and stats will stay intact.</p>
      <div class="source-line"><button id="keep-link" autofocus>Cancel</button><button id="confirm-delete" class="primary">Delete link</button></div>
    </dialog>
  </section>`;
  return { html, selected: esc(selected) };
}
