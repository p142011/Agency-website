'use strict';
/* Sirf PUBLISHABLE key. Secret / service_role key yahan KABHI na daalein. */
const CONFIG = {
  url: 'https://aqhrhplsisrcjznhzsin.supabase.co',
  publishableKey: 'sb_publishable__l7K2sRpSNDr5evXNbgY3A_rAKKZf1x'
};
const $ = s => document.querySelector(s);
/* Data hamesha text ki tarah dikhta hai, HTML ki tarah nahi */
function h(tag, props = {}, ...kids){
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids.filter(Boolean));
  return el;
}
const nice = v => String(v || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
function say(text, isError){
  $('#msg').textContent = text;
  $('#msg').classList.toggle('error', !!isError);
}
const must = ({ data, error }) => { if (error) throw error; return data; };
const db = window.supabase.createClient(CONFIG.url, CONFIG.publishableKey, {
  // Alag naam, taaki admin ka login aur editor ka login aapas mein na mile
  auth:{ storage:localStorage, storageKey:'cutline-editor', detectSessionInUrl:false }   // sign out tak login rehta hai
});

/* ===== Login page ===== */
function loginPage(){
  const params = new URLSearchParams(location.search);
  const token_hash = params.get('token_hash'), type = params.get('type');
  const show = id => ['login','confirm','password'].forEach(f => $('#' + f).hidden = f !== id);
  const on = (id, task) => $('#' + id).addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    say('');
    try { await task(e.target.elements); }
    catch (err) { say(err.message || 'Something went wrong. Try again.', true); }
    finally { btn.disabled = false; }
  });

  on('login', async f => {
    must(await db.auth.signInWithPassword({ email:f.email.value.trim(), password:f.password.value }));
    location.replace('editor.html');
  });
  // Button dabane par hi link use hota hai, taaki email scanner ise pehle kharab na kare
  on('confirm', async () => {
    const { error } = await db.auth.verifyOtp({ token_hash, type });
    if (error) { show('login'); throw new Error('This link has expired or was already used. Tap "Forgot password" and open only the newest email.'); }
    window.history.replaceState(null, '', location.pathname);
    show('password');
  });
  on('password', async f => {
    if (f.password.value !== f.again.value) throw new Error('The two passwords do not match.');
    const { error } = await db.auth.updateUser({ password:f.password.value });
    // Wahi purana password dobara daala ho to bhi theek hai
    if (error && error.code !== 'same_password') throw error;
    location.replace('editor.html');
  });
  $('#forgot').addEventListener('click', async () => {
    const email = $('#login').elements.email.value.trim();
    if (!email) return say('Write your email first, then tap Forgot password.', true);
    const { error } = await db.auth.resetPasswordForEmail(email);
    say(error ? error.message : 'If this email has an editor account, a password link has been sent.', !!error);
  });

  // Phone par galat type ya autofill pakadne ke liye
  ['login','password'].forEach(id => {
    const form = $('#' + id);
    const eye = h('button', { type:'button', className:'btn' }, 'Show password');
    eye.addEventListener('click', () => {
      const hide = eye.textContent === 'Hide password';
      form.querySelectorAll('input[name="password"], input[name="again"]').forEach(i => i.type = hide ? 'password' : 'text');
      eye.textContent = hide ? 'Show password' : 'Hide password';
    });
    form.append(eye);
  });

  if (token_hash && ['invite','recovery'].includes(type)) return show('confirm');
  db.auth.getSession().then(({ data }) => data.session ? location.replace('editor.html') : show('login'));
}

/* ===== Editor dashboard (aage ke features yahin judenge) ===== */
const STATUS = { pending:'Not started', in_progress:'In progress', review:'Waiting for review', revision:'Revision needed', completed:'Approved', cancelled:'Cancelled' };
const OPEN = ['pending','in_progress','revision'];          // in status mein editor kaam bhej sakta hai
const when = v => new Date(v).toLocaleString('en-IN', { dateStyle:'medium', timeStyle:'short' });
const link = url => /^https:\/\//.test(url || '') && h('a', { href:url, target:'_blank', rel:'noopener noreferrer' }, 'Open your last submitted link');

/* Button dabne par server function chalao, phir list dobara load karo */
async function act(button, name, args, done){
  button.disabled = true;
  say('');
  try {
    must(await db.rpc(name, args));
    await loadProjects(true);
    say(done);
  } catch (err) {
    say(err.message || 'Something went wrong. Try again.', true);
    button.disabled = false;
  }
  window.scrollTo(0, 0);
}
function renderHistory(id){
  const list = h('div');
  const box = h('details', { className:'detail' }, h('summary', {}, 'Status history'), list);
  box.addEventListener('toggle', async () => {
    if (!box.open) return;
    try {
      const rows = must(await db.rpc('get_my_project_history', { p_project:id }));
      list.replaceChildren(...rows.reverse().map(r => h('p', { className:'muted' }, `${when(r.created_at)} · ${STATUS[r.to_status] || nice(r.to_status)} · ${r.progress}%`)));
    } catch (err) { list.replaceChildren(h('p', { className:'msg error' }, err.message || 'Could not load.')); }
  });
  return box;
}
function workForms(x){
  const percent = h('input', { type:'number', min:'0', max:'100', step:'1', value:x.progress, inputMode:'numeric' });
  const save = h('button', { type:'button', className:'btn' }, 'Save progress');
  save.addEventListener('click', () => {
    const n = Number(percent.value);
    if (percent.value === '' || !Number.isInteger(n) || n < 0 || n > 100) return say('Progress must be a number from 0 to 100.', true);
    act(save, 'editor_update_progress', { p_project:x.id, p_progress:n }, 'Progress saved.');
  });
  const url = h('input', { type:'url', placeholder:'https://', maxLength:500 });
  const note = h('textarea', { maxLength:2000 });
  const send = h('button', { type:'button', className:'btn primary' }, 'Submit for review');
  send.addEventListener('click', () => {
    const value = url.value.trim();
    if (!/^https:\/\/\S+$/.test(value)) { url.focus(); return alert('Enter a link that starts with https://'); }
    if (!confirm('Submit this work for review? You cannot change it until the admin replies.')) return;
    act(send, 'editor_submit_work', { p_project:x.id, p_link:value, p_note:note.value.trim() }, 'Work submitted for review.');
  });
  return [h('label', {}, 'Progress (%)', percent), save,
    h('h3', {}, 'Submit completed work'),
    h('label', {}, 'Work link (Google Drive etc.). Give access only to Cutline Studio, not "anyone with the link".', url),
    h('label', {}, 'Note for admin (optional)', note), send];
}
const info = id => extras.projects?.[id] || { assignment:'accepted', limit:1, requests:[] };
const fresh = new Set();      // is session mein "NEW" dikhane ke liye
function respondBox(x){
  const yes = h('button', { type:'button', className:'btn primary' }, 'Accept Project');
  const no = h('button', { type:'button', className:'btn danger' }, 'Reject Project');
  const reason = h('textarea', { maxLength:1000 });
  const send = h('button', { type:'button', className:'btn danger' }, 'Send rejection');
  const why = h('div', { hidden:true }, h('label', {}, 'Why are you rejecting? (admin will see this)', reason), send);
  yes.addEventListener('click', () => { if (confirm('Accept this project?')) act(yes, 'editor_respond_assignment', { p_project:x.id, p_accept:true, p_reason:'' }, 'Project accepted.'); });
  no.addEventListener('click', () => { why.hidden = false; reason.focus(); });
  send.addEventListener('click', () => {
    const text = reason.value.trim();
    if (text.length < 5) return alert('Write a short reason.');
    if (confirm('Reject this project? It will be removed from your list.')) act(send, 'editor_respond_assignment', { p_project:x.id, p_accept:false, p_reason:text }, 'Project rejected. The admin will see your reason.');
  });
  return h('div', {}, h('p', {}, h('b', {}, 'Read the requirements above, then decide.')), h('div', { className:'actions' }, yes, no), why);
}
function revisionsBox(x){
  const { requests, limit } = info(x.id);
  requests.forEach(r => r.is_new && fresh.add(r.id));
  return h('div', {}, h('p', { className:'muted' }, `Client revisions: ${requests.length} of ${limit} used, ${Math.max(0, limit - requests.length)} left`),
    ...requests.map(r => h('div', { className:'detail' }, h('b', {}, 'Client change request · ' + x.title + ' '),
      fresh.has(r.id) && h('span', { className:'badge new' }, 'NEW'), h('br'), h('span', { className:'muted' }, when(r.created_at)), h('p', {}, r.message))));
}
function projectCard(x){
  const waiting = info(x.id).assignment === 'pending' && !['completed','cancelled'].includes(x.status);
  const overdue = OPEN.includes(x.status) && x.deadline && x.deadline < new Date().toLocaleDateString('en-CA');
  return h('div', { className:'card', id:'p-' + x.id }, h('h3', {}, x.title),
    h('span', { className:waiting ? 'badge new' : 'badge' }, waiting ? 'New: accept or reject' : STATUS[x.status] || nice(x.status)),
    h('p', { className:'muted' }, [nice(x.priority) + ' priority', x.package && nice(x.package) + ' package',
      x.deadline && 'Due ' + x.deadline + (overdue ? ' (overdue)' : ''), 'Admin corrections: ' + x.revisions_used].filter(Boolean).join(' · ')),
    h('p', {}, `Progress: ${x.progress}% `, h('progress', { max:100, value:x.progress })),
    h('div', { className:'detail' }, x.brief || 'No brief added yet.'),
    x.last_feedback && h('div', { className:'detail' }, h('b', {}, 'Admin feedback: '), x.last_feedback),
    link(x.last_link),
    revisionsBox(x),
    waiting ? respondBox(x) : null,
    ...(OPEN.includes(x.status) && !waiting ? workForms(x) : []),
    filesBox(x),
    renderHistory(x.id));
}
/* ===== Private project files (Supabase Storage) =====
   Asli suraksha Storage ke RLS policies karte hain. Yahan ke checks sirf madad ke liye hain. */
const BUCKET = 'Cutline-project-files';
const MAX_BYTES = 500 * 1024 * 1024;
const CHUNK = 6 * 1024 * 1024;                              // Supabase resumable upload ke liye zaroori size
const UPLOAD_URL = CONFIG.url.replace('.supabase.co', '.storage.supabase.co') + '/storage/v1/upload/resumable';
const TYPES = {                                             // bucket ke allowed MIME types jaisa hi
  mp4:'video/mp4', mov:'video/quicktime', webm:'video/webm',
  mp3:'audio/mpeg', wav:'audio/wav', m4a:'audio/mp4',
  jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp',
  pdf:'application/pdf'
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let editorId = null;          // server se milta hai, kabhi andaaza nahi lagate
let uploading = 0;
const panels = new Map();     // project id -> file box (list dobara bane to bhi upload chalta rahe)

addEventListener('beforeunload', e => { if (uploading) { e.preventDefault(); e.returnValue = ''; } });

async function findEditorId(profile){
  if (UUID.test(profile.editor_id || '')) return profile.editor_id;
  try {
    const { data, error } = await db.rpc('get_my_editor_id');
    return !error && UUID.test(data || '') ? data : null;
  } catch { return null; }
}
const newId = () => crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const extension = name => name.includes('.') ? name.split('.').pop().toLowerCase() : '';
const shownName = name => name.replace(/^[0-9a-f-]{36}__/i, '');
const size = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil((n || 0) / 1024) + ' KB';
const storedName = file => {
  const base = file.name.slice(0, file.name.lastIndexOf('.')).replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 60) || 'file';
  return `${newId()}__${base}.${extension(file.name)}`;
};
function fileProblem(file){
  if (!file) return 'Choose a file first.';
  if (!Object.hasOwn(TYPES, extension(file.name))) return 'This file type is not allowed. Allowed: ' + Object.keys(TYPES).join(', ');
  if (!file.size) return 'This file is empty.';
  if (file.size > MAX_BYTES) return `This file is ${size(file.size)}. The limit is 500 MB.`;
  return '';
}

/* ----- Upload: tukdon mein, taaki progress dikhe aur net tootne par wahin se chale ----- */
const sleep = ms => new Promise(done => setTimeout(done, ms));
function request(method, url, headers, body, onSent){
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open(method, url);
    Object.entries(headers).forEach(([k, v]) => x.setRequestHeader(k, v));
    x.timeout = 300000;
    if (onSent) x.upload.onprogress = e => onSent(e.loaded);
    x.onload = () => resolve(x);
    x.onerror = x.ontimeout = () => reject(Object.assign(new Error('Network problem. Check your internet and try again.'), { retry:true }));
    x.send(body || null);
  });
}
async function uploadHeaders(){
  const { session } = must(await db.auth.getSession());
  if (!session) throw new Error('Your login has expired. Sign in again.');
  return { authorization:'Bearer ' + session.access_token, apikey:CONFIG.publishableKey, 'tus-resumable':'1.0.0' };
}
function uploadError(x){
  const text = String(x.responseText || '');
  const message = x.status === 413 ? 'Supabase refused this size. The project or bucket limit is lower than this file (Free plan allows 50 MB).'
    : x.status === 401 || x.status === 403 || /row-level security/i.test(text) ? 'Permission denied. The storage rules do not allow this upload.'
    : `Upload failed (${x.status}). ${text.slice(0, 150)}`;
  return Object.assign(new Error(message), { retry:[409, 423, 429].includes(x.status) || x.status >= 500 });
}
async function uploadFile(path, file, onProgress){
  const meta = { bucketName:BUCKET, objectName:path, contentType:TYPES[extension(file.name)], cacheControl:'3600' };
  const start = await request('POST', UPLOAD_URL, { ...await uploadHeaders(), 'x-upsert':'false', 'upload-length':String(file.size),
    'upload-metadata':Object.entries(meta).map(([k, v]) => `${k} ${btoa(v)}`).join(',') });
  if (start.status !== 201) throw uploadError(start);
  const target = new URL(start.getResponseHeader('Location'), UPLOAD_URL);
  // Login token sirf Supabase ko hi bhejna hai
  if (target.protocol !== 'https:' || !target.hostname.endsWith('.supabase.co')) throw new Error('Unexpected upload address.');

  let offset = 0, fails = 0;
  while (offset < file.size) {
    try {
      const sent = await request('PATCH', target.href,
        { ...await uploadHeaders(), 'upload-offset':String(offset), 'content-type':'application/offset+octet-stream' },
        file.slice(offset, offset + CHUNK), n => onProgress((offset + n) / file.size));
      if (sent.status !== 204) throw uploadError(sent);
      const next = Number(sent.getResponseHeader('Upload-Offset'));
      if (!(next > offset)) throw new Error('Upload failed. Try again.');
      offset = next; fails = 0;
      onProgress(offset / file.size);
    } catch (err) {
      if (!err.retry || ++fails > 5) throw err;
      await sleep(2000 * fails);
      try {
        const head = await request('HEAD', target.href, await uploadHeaders());
        if (head.status === 200) offset = Number(head.getResponseHeader('Upload-Offset')) || 0;
      } catch { /* agli koshish mein dobara */ }
    }
  }
}

/* ----- List, private links, trash ----- */
async function listFiles(folder){
  const out = [];
  for (let offset = 0; ; offset += 100) {
    const data = must(await db.storage.from(BUCKET).list(folder, { limit:100, offset, sortBy:{ column:'created_at', order:'desc' } }));
    out.push(...data.filter(f => f.id && f.name !== '.emptyFolderPlaceholder'));
    if (data.length < 100) return out;
  }
}
/* Har baar naya signed URL, 60 second ke liye. Public URL kabhi nahi. */
async function openFile(path, downloadName){
  // Phone browser popup na roke, isliye tab pehle hi kholte hain
  const tab = downloadName ? null : window.open('', '_blank');
  if (tab) tab.opener = null;
  try {
    const { signedUrl } = must(await db.storage.from(BUCKET).createSignedUrl(path, 60, downloadName ? { download:downloadName } : undefined));
    if (downloadName) location.assign(signedUrl);
    else if (tab) tab.location.replace(signedUrl);
    else throw new Error('Your browser blocked the new tab. Use Download instead.');
  } catch (err) {
    tab?.close();
    throw err;
  }
}
const message = () => {
  const el = h('p', { className:'msg' });
  el.setAttribute('role', 'status');
  el.show = (text, isError) => { el.textContent = text; el.classList.toggle('error', !!isError); };
  return el;
};

function fileSection(projectId, spec){
  const note = message(), list = h('div');
  const needsId = ['working', 'trash'].includes(spec.kind);
  const folder = () => `${projectId}/${spec.kind}` + (needsId ? '/' + editorId : '');
  const box = h('section', {}, h('h3', {}, spec.title), note);
  if (needsId && !editorId) {
    note.show('Not available yet: your editor ID could not be confirmed. Please contact Cutline Studio.', true);
    return { box, load:async () => {}, setClosed:() => {} };
  }
  let latest = 0;
  async function load(){
    const mine = ++latest;
    list.replaceChildren(h('p', { className:'muted' }, 'Loading files…'));
    try {
      const files = await listFiles(folder());
      if (mine !== latest) return;
      list.replaceChildren(...(files.length ? files.map(row) : [h('p', { className:'muted' }, 'No files here.')]));
    } catch (err) {
      if (mine !== latest) return;
      list.replaceChildren(h('p', { className:'msg error' }, 'Could not load files. ' + (err.message || '')));
    }
  }
  function action(label, task){
    const b = h('button', { type:'button', className:'btn' }, label);
    b.addEventListener('click', async () => {
      b.disabled = true;
      note.show('');
      try { await task(); }
      catch (err) { note.show(err.message || 'Something went wrong. Try again.', true); }
      finally { b.disabled = false; }
    });
    return b;
  }
  function row(file){
    const path = `${folder()}/${file.name}`, name = shownName(file.name);
    return h('div', { className:'detail' }, h('b', {}, name), h('br'),
      h('span', { className:'muted' }, [size(file.metadata?.size), file.created_at && when(file.created_at)].filter(Boolean).join(' · ')),
      h('div', { className:'actions' },
        spec.view && action('View', () => openFile(path)),
        spec.download && action('Download', () => openFile(path, name)),
        spec.trash && action('Move to Trash', async () => {
          if (!confirm(`Move "${name}" to Trash? You cannot restore it yourself.`)) return;
          must(await db.storage.from(BUCKET).move(path, `${projectId}/trash/${editorId}/${file.name}`));
          note.show('Moved to Trash.');
          await Promise.all([load(), spec.onTrash()]);
        })));
  }

  let form = null;
  if (spec.upload) {
    const input = h('input', { type:'file', accept:Object.keys(TYPES).map(e => '.' + e).join(',') });
    const button = h('button', { type:'button', className:'btn primary' }, 'Upload');
    const bar = h('progress', { max:100, value:0, hidden:true });
    input.addEventListener('change', () => {
      const file = input.files[0], problem = file ? fileProblem(file) : '';
      note.show(problem || (file ? `${file.name} · ${size(file.size)}` : ''), !!problem);
    });
    button.addEventListener('click', async () => {
      const file = input.files[0], problem = fileProblem(file);
      if (problem) return note.show(problem, true);
      input.disabled = button.disabled = true;
      bar.hidden = false; bar.value = 0;
      uploading++;
      note.show('Uploading… 0%. Keep this page open.');
      try {
        await uploadFile(`${folder()}/${storedName(file)}`, file, part => {
          bar.value = Math.floor(part * 100);
          note.show(`Uploading… ${Math.floor(part * 100)}%. Keep this page open.`);
        });
        input.value = '';
        note.show(`Uploaded: ${file.name}`);
        await load();
      } catch (err) {
        note.show(err.message || 'Upload failed. Try again.', true);
      } finally {
        uploading = Math.max(0, uploading - 1);
        input.disabled = button.disabled = false;
        bar.hidden = true;
      }
    });
    form = h('div', {}, h('label', {}, 'Choose a file (500 MB or less)', input), bar, h('div', { className:'actions' }, button));
    box.append(form);
  }
  box.append(list);
  return { box, load, setClosed:closed => { if (form) form.hidden = closed; } };
}

function filesBox(x){
  let panel = panels.get(x.id);
  if (!panel) {
    const trash = fileSection(x.id, { kind:'trash', title:'Trash', view:true });
    const sections = [
      fileSection(x.id, { kind:'originals', title:'Original client files', view:true, download:true }),
      fileSection(x.id, { kind:'working', title:'My working files', view:true, download:true, upload:true, trash:true, onTrash:() => trash.load() }),
      fileSection(x.id, { kind:'finals', title:'Final deliverables', download:true, upload:true }),
      trash
    ];
    const refresh = h('button', { type:'button', className:'btn' }, 'Refresh files');
    const loadAll = () => sections.forEach(s => s.load());
    refresh.addEventListener('click', loadAll);
    const el = h('details', { className:'detail' }, h('summary', {}, 'Project files'), refresh, ...sections.map(s => s.box));
    let loaded = false;
    el.addEventListener('toggle', () => { if (el.open && !loaded) { loaded = true; loadAll(); } });
    panel = { el, sections };
    panels.set(x.id, panel);
  }
  // Approved ya cancelled project mein naya upload nahi
  panel.sections.forEach(s => s.setClosed(['completed','cancelled'].includes(x.status) || info(x.id).assignment === 'pending'));
  return panel.el;
}

const VIEWS = {
  profile(p){
    const line = (label, value) => value && h('p', {}, h('b', {}, label + ': '), value);
    return h('section', { className:'card' }, h('h2', {}, p.name), line('Email', p.email), line('Software', p.software),
      line('Skills', p.skills), line('Experience', p.experience), line('Portfolio', p.portfolio_url), line('About', p.intro));
  },
  projects(list){
    // Jin par kaam baaki hai woh upar
    const sorted = [...list].sort((a, b) => !OPEN.includes(a.status) - !OPEN.includes(b.status));
    return h('section', {}, h('h2', {}, 'My projects'), ...(sorted.length ? sorted.map(projectCard) : [h('p', { className:'muted' }, 'No projects assigned yet.')]));
  }
};
let profileView, msgBox;
let extras = { projects:{}, reviews:[] }, pushCard, signature = '', target = null;
const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);
function reviewsBox(){
  const list = extras.reviews || [];
  return h('details', { className:'card' }, h('summary', {}, `My client reviews (${list.length})`),
    ...(list.length ? list.map(r => h('div', { className:'detail' }, h('b', {}, stars(r.rating)), h('p', {}, r.comment), h('span', { className:'muted' }, when(r.created_at)))) : [h('p', { className:'muted' }, 'No published reviews yet.')]));
}
/* Editor kuch likh raha ho to auto refresh use na mitaye */
const busy = () => uploading || document.activeElement?.matches('input, textarea') ||
  [...document.querySelectorAll('#view textarea, #view input[type=url]')].some(e => e.value);
async function loadProjects(force){
  const [projects, more] = await Promise.all([db.rpc('get_my_work').then(must), db.rpc('get_my_editor_extras').then(must)]);
  // "is_new" dekhne ke baad badalta hai, use change nahi maante
  const next = JSON.stringify([projects, more], (k, v) => k === 'is_new' ? undefined : v);
  if (!force && (next === signature || busy())) return;
  signature = next; extras = more;
  for (const id of panels.keys()) if (!projects.some(x => x.id === id)) panels.delete(id);
  const reviewsOpen = document.querySelector('#view details.card')?.open;
  $('#view').replaceChildren(msgBox, pushCard, profileView, VIEWS.projects(projects), reviewsBox());
  if (reviewsOpen) document.querySelector('#view details.card').open = true;
  const seen = Object.values(extras.projects).flatMap(p => p.requests.filter(r => r.is_new).map(r => r.id));
  if (seen.length && !document.hidden) db.rpc('editor_seen_revisions', { p_ids:seen }).then(() => {});
  openTarget();
}
function openTarget(){
  const card = target && document.getElementById('p-' + target);
  if (!card) return;
  target = null; sessionStorage.removeItem('cutline-open-project');
  card.classList.add('focus');
  card.scrollIntoView({ block:'start' });
}
function wanted(url){
  const id = new URL(url, location.href).searchParams.get('project');
  if (UUID.test(id || '')) sessionStorage.setItem('cutline-open-project', id);
  target = sessionStorage.getItem('cutline-open-project');
}
async function notificationCard(){
  const text = h('p', { className:'muted' }), button = h('button', { type:'button', className:'btn' });
  const box = h('div', { className:'card' }, h('b', {}, 'Project notifications'), text, button);
  let on = false;
  const draw = () => {
    text.textContent = on ? 'On for this device.' : 'Get an alert on this phone when a new project is assigned.';
    button.textContent = on ? 'Turn off' : 'Enable notifications';
  };
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { await (on ? CutlinePush.disable(db) : CutlinePush.enable(db)); on = !on; draw(); say(''); }
    catch (err) { say(err.message || 'Could not change notifications.', true); window.scrollTo(0, 0); }
    finally { button.disabled = false; }
  });
  try { on = !!await window.CutlinePush?.isOn(db); } catch {}
  draw();
  return box;
}
async function dashboard(){
  msgBox = $('#msg');
  const out = async () => {
    if (uploading && !confirm('An upload is still running. Sign out and cancel it?')) return;
    uploading = 0;
    try { await window.CutlinePush?.disable(db); } catch {}
    await db.auth.signOut({ scope:'local' }); location.replace('editor-login.html');
  };
  $('#signout').addEventListener('click', out);
  wanted(location.href);
  try {
    const { session } = must(await db.auth.getSession());
    if (!session) return location.replace('editor-login.html');
    const profile = must(await db.rpc('get_my_profile'))[0];
    if (!profile) return say('Your editor account is not active. Please contact Cutline Studio.', true);
    profileView = VIEWS.profile(profile);
    editorId = await findEditorId(profile);
    pushCard = await notificationCard();
    await loadProjects(true);
    say('');
    const refresh = () => { if (!document.hidden) loadProjects().catch(() => {}); };
    setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    navigator.serviceWorker?.addEventListener('message', async e => {
      if (!e.data?.openUrl) return;
      wanted(e.data.openUrl);
      try { await loadProjects(); openTarget(); } catch {}
    });
  } catch (err) {
    say(err.message || 'Could not load. Refresh the page.', true);
  }
}
if (document.body.dataset.page === 'login') loginPage(); else dashboard();
