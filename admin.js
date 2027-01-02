'use strict';
/* Sirf PUBLISHABLE key. Secret / service_role key yahan KABHI na daalein.
   Data ki suraksha database ke Row Level Security rules karte hain. */
const CONFIG = {
  url: 'https://aqhrhplsisrcjznhzsin.supabase.co',
  publishableKey: 'sb_publishable__l7K2sRpSNDr5evXNbgY3A_rAKKZf1x'

  
};
const IDLE_MINUTES = 30;              // normal login
const TRUSTED_IDLE_MINUTES = 12 * 60; // "Trust this device"
const TRUST = 'cutline-admin-trust', ACTIVE = 'cutline-admin-active';
const trusted = () => localStorage.getItem(TRUST) === '1';
/* Trusted ho to login localStorage mein, warna sirf is tab mein */
const authStore = {
  getItem:k => sessionStorage.getItem(k) ?? (trusted() ? localStorage.getItem(k) : null),
  setItem:(k, v) => { (trusted() ? localStorage : sessionStorage).setItem(k, v); (trusted() ? sessionStorage : localStorage).removeItem(k); },
  removeItem:k => { sessionStorage.removeItem(k); localStorage.removeItem(k); }
};

const $ = s => document.querySelector(s);
/* Saara data textContent se dikhta hai, kabhi innerHTML se nahi (XSS se bachav) */
function h(tag, props = {}, ...kids){
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return el;
}
const money = n => '₹' + Number(n || 0).toLocaleString('en-IN');
const nice = v => String(v || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
const day = v => v ? new Date(v).toLocaleDateString('en-IN', {day:'numeric', month:'short', year:'numeric'}) : '';
const today = () => new Date().toLocaleDateString('en-CA');
let toastTimer;
const toastBox = document.getElementById('toast');
function toast(text){
  // A modal dialog sits above the page, so show the message inside it when open
  ($('#dlg').open ? $('#dlg') : document.body).append(toastBox);
  toastBox.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.textContent = '', 5000);
}

if (!CONFIG.publishableKey.startsWith('sb_publishable_') || !window.supabase) {
  $('#auth-msg').textContent = 'Could not start. Check your internet and the publishable key in admin.js.';
  throw new Error('config');
}
const db = window.supabase.createClient(CONFIG.url, CONFIG.publishableKey, {
  auth:{ storage:authStore, storageKey:'cutline-admin', detectSessionInUrl:false }
});

/* ===== Sign in and 2FA ===== */
let factorId = null;
function authScreen(which, text = '', isError = false){
  $('#app').hidden = true; $('#auth').hidden = false;
  $('#login').hidden = which !== 'login';
  $('#mfa').hidden = which !== 'mfa';
  $('#auth-msg').textContent = text;
  $('#auth-msg').classList.toggle('error', isError);
}
const must = ({ data, error }) => { if (error) throw error; return data; };

async function route(){
  const { session } = must(await db.auth.getSession());
  if (!session) return authScreen('login');
  if (trusted() && Date.now() - Number(localStorage.getItem(ACTIVE)) > TRUSTED_IDLE_MINUTES * 60000) {
    await db.auth.signOut({ scope:'local' });
    return authScreen('login', 'Signed out after a long break. Sign in again.');
  }
  const level = must(await db.auth.mfa.getAuthenticatorAssuranceLevel());
  if (level.currentLevel !== 'aal2') {
    // Editor account ko admin 2FA setup tak na le jaayein
    const { data:isEditor } = await db.rpc('is_editor_account');
    if (isEditor) {
      await db.auth.signOut({ scope:'local' });
      return authScreen('login', 'This account does not have admin access.', true);
    }
    return startMfa();
  }
  // Only an admin can read the settings row. Everyone else gets nothing.
  const rows = must(await db.from('settings').select('id'));
  if (!rows.length) {
    await db.auth.signOut();
    return authScreen('login', 'This account does not have admin access.', true);
  }
  $('#auth').hidden = true; $('#app').hidden = false;
  touch();
  show(current);
}
async function startMfa(){
  const factors = must(await db.auth.mfa.listFactors());
  const verified = factors.totp.find(f => f.status === 'verified');
  authScreen('mfa', verified ? 'Enter the code from your authenticator app.' : '');
  $('#enroll').hidden = !!verified;
  if (verified) { factorId = verified.id; return; }
  for (const f of factors.all.filter(f => f.status !== 'verified')) await db.auth.mfa.unenroll({ factorId:f.id });
  const made = must(await db.auth.mfa.enroll({ factorType:'totp', friendlyName:'Admin ' + Date.now() }));
  factorId = made.id;
  $('#secret').textContent = made.totp.secret;
  $('#otp-link').href = made.totp.uri;
  $('#qr').src = made.totp.qr_code;
}
async function submit(form, task){
  const btn = form.querySelector('button:not([type="button"])');
  btn.disabled = true;
  try { await task(new FormData(form)); }
  catch (err) { authScreen(form.id, err.message || 'Something went wrong. Try again.', true); }
  finally { btn.disabled = false; }
}
$('#login').addEventListener('submit', e => {
  e.preventDefault();
  submit(e.target, async f => {
    if (f.get('trust')) { localStorage.setItem(TRUST, '1'); localStorage.setItem(ACTIVE, Date.now()); }
    else localStorage.removeItem(TRUST);
    must(await db.auth.signInWithPassword({ email:f.get('email').trim(), password:f.get('password') }));
    e.target.reset();
    await route();
  });
});
$('#mfa').addEventListener('submit', e => {
  e.preventDefault();
  submit(e.target, async f => {
    must(await db.auth.mfa.challengeAndVerify({ factorId, code:f.get('code').trim() }));
    e.target.reset();
    $('#secret').textContent = ''; $('#qr').removeAttribute('src'); $('#otp-link').removeAttribute('href');
    await route();
  });
});
async function signOut(){
  if (uploading && !confirm('An upload is still running. Sign out and cancel it?')) return;
  uploading = 0;
  await db.auth.signOut({ scope:'local' });
  localStorage.removeItem(TRUST); localStorage.removeItem(ACTIVE);
  location.reload();            // clears all private data from the page
}
document.querySelectorAll('[data-signout]').forEach(b => b.addEventListener('click', signOut));

let lastActive = Date.now();
function touch(){
  lastActive = Date.now();
  if (trusted()) localStorage.setItem(ACTIVE, lastActive);
}
const idleTooLong = () => trusted()
  ? Date.now() - Number(localStorage.getItem(ACTIVE)) > TRUSTED_IDLE_MINUTES * 60000
  : Date.now() - lastActive > IDLE_MINUTES * 60000;
['pointerdown','keydown','scroll'].forEach(ev => addEventListener(ev, () => {
  if ($('#app').hidden) return;
  if (idleTooLong()) return signOut();
  touch();
}, { passive:true }));
setInterval(() => { if (!$('#app').hidden && idleTooLong()) signOut(); }, 30000);

/* ===== Data ===== */
async function all(table){
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = must(await db.from(table).select('*').order('created_at', { ascending:false }).order('id').range(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}
function explain(err){
  if (err.code === '23505') return 'This already exists (same email, or already created from this inquiry).';
  if (err.code === '23503') return 'This project has payments, so it cannot be deleted. Mark it cancelled instead.';
  if (err.code === '23514') return 'Some values were not accepted. Check lengths, amounts and that links start with https://';
  return err.message || 'Something went wrong.';
}

/* ===== Form fields: [name, label, type, options, required] ===== */
const PACKAGES = [['', 'No package'], 'basic', 'advanced', 'premium'];
const SCHEMA = {
  editors: { one:'editor', statuses:['applied','assessment','approved','paused','rejected'], fields:[
    ['name','Name','text',null,true], ['email','Email','email',null,true], ['status','Status','select',['applied','assessment','approved','paused','rejected']], ['available','Available for new projects','select',[['true','Yes'],['false','No']]],
    ['software','Software','text'], ['skills','Skills','text'], ['portfolio_url','Portfolio link (https://)','url'],
    ['rate','Rate per video (₹)','number'], ['notes','Notes','textarea']] },
  projects: { one:'project', statuses:['pending','in_progress','review','revision','completed','cancelled'], fields:[
    ['title','Title','text',null,true], ['client_name','Client name','text'], ['client_email','Client email','email'],
    ['status','Status','select',['pending','in_progress','review','revision','completed','cancelled']], ['priority','Priority','select',[['normal','Normal'],['low','Low'],['high','High'],['urgent','Urgent']]], ['package','Package','select',PACKAGES],
    ['price','Price (₹)','number'], ['deadline','Deadline','date'], ['editor_id','Editor','select','editors'],
    ['revisions_used','Revisions used','number'], ['editor_brief','Brief for editor (client ka naam, email ya phone na likhein)','textarea'], ['client_message','Message for client (client ko dikhega)','textarea'], ['notes','Private notes (only admin)','textarea']] },
  payments: { one:'payment', statuses:['pending','paid','cancelled'], fields:[
    ['project_id','Project','select','projects',true], ['direction','Type','select',[['client_in','Received from client'],['editor_out','Paid to editor']]],
    ['amount','Amount (₹)','number',null,true], ['status','Status','select',['pending','paid','cancelled']],
    ['method','Method (UPI, bank transfer…)','text'], ['reference','Reference (never a card or account number)','text'],
    ['paid_on','Paid on','date'], ['notes','Notes','textarea']] }
};

function input([name, label, type, options, required], value, lookups){
  let el;
  if (type === 'select') {
    const list = typeof options === 'string'
      ? [['', required ? 'Choose…' : 'None'], ...lookups[options].map(r => [r.id, r.name || r.title])]
      : options.map(o => Array.isArray(o) ? o : [o, nice(o)]);
    el = h('select', { name }, ...list.map(([v, t]) => h('option', { value:v }, t)));
    el.value = value ?? list[0][0];
  } else if (type === 'textarea') el = h('textarea', { name, value:value ?? '' });
  else {
    el = h('input', { name, type, value:value ?? (name === 'revisions_used' ? 0 : '') });
    if (type === 'number') { el.min = name === 'amount' ? '0.01' : '0'; el.step = name === 'revisions_used' ? '1' : '0.01'; el.inputMode = 'decimal'; }
  }
  el.required = !!required;
  return h('label', {}, label, el);
}
function values(form, fields){
  const data = new FormData(form), out = {};
  for (const [name, , type] of fields) {
    let v = String(data.get(name) ?? '').trim();
    if (type === 'number') v = v === '' ? (name === 'revisions_used' ? 0 : null) : Number(v);
    else if (v === '' && (type === 'date' || ['package','editor_id','project_id'].includes(name))) v = null;
    out[name] = v;
  }
  return out;
}

/* ===== Dialog ===== */
const dlg = $('#dlg');
function openDialog(title, fields, { onSave, onDelete, before = [], extra = [] }){
  const save = h('button', { className:'btn primary' }, 'Save');
  const form = h('form', {}, h('h2', {}, title), ...before, ...fields, h('div', { className:'actions' },
    save,
    h('button', { className:'btn', type:'button', onclick:() => dlg.close() }, 'Close'),
    ...extra,
    onDelete && h('button', { className:'btn danger', type:'button', onclick:async () => {
      if (!confirm('Delete this permanently?')) return;
      try { await onDelete(); dlg.close(); toast('Deleted'); show(current); } catch (err) { toast(explain(err)); }
    } }, 'Delete')));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    save.disabled = true;
    try { await onSave(form); dlg.close(); toast('Saved'); show(current); }
    catch (err) { toast(explain(err)); }
    finally { save.disabled = false; }
  });
  dlg.replaceChildren(form);
  if (!dlg.open) dlg.showModal();
}
async function edit(table, row = {}, afterInsert){
  try {
    const s = SCHEMA[table], lookups = {};
    for (const f of s.fields) if (typeof f[3] === 'string') lookups[f[3]] = await all(f[3]);
    let review = [];
    if (table === 'projects') {
      // Sirf approved aur available editors; jo pehle se assigned hai woh dikhta rahe
      lookups.editors = lookups.editors.filter(e => (e.status === 'approved' && e.available === true) || e.id === row.editor_id);
      if (row.id) {
        row = must(await db.from('projects').select('*').eq('id', row.id).single());
        review = await projectPanel(row);
      }
    }
    if (table === 'editors' && row.id) {
      const mine = must(await db.from('client_reviews').select('*').eq('editor_id', row.id).order('created_at', { ascending:false }));
      review = [...applicationDetails(row), h('details', { className:'detail' }, h('summary', {}, `Client reviews (${mine.length})`),
        ...mine.map(r => h('p', {}, `${stars(r.rating)} ${r.client_name}: ${r.comment}`)))];
    }
    let initial = null;
    openDialog((row.id ? 'Edit ' : 'New ') + s.one, s.fields.map(f => input(f, row[f[0]], lookups)), {
      before:review,
      extra:table === 'editors' && row.id ? reviewButtons(row) : [],
      onSave:async form => {
        const data = values(form, s.fields);
        if (table === 'payments' && data.status === 'paid' && !data.paid_on) data.paid_on = today();
        if (row.id) {
          // Sirf badli hui values bhejte hain, taaki editor ka naya update mit na jaaye
          if (table === 'projects') for (const k of Object.keys(data)) if (data[k] === initial[k]) delete data[k];
          if (!Object.keys(data).length) return;
          const done = must(await db.from(table).update(data).eq('id', row.id).select('id'));
          if (!done.length) throw new Error('Not saved. Sign in again.');
        } else {
          for (const k of ['source_inquiry_id','inquiry_id']) if (row[k]) data[k] = row[k];
          must(await db.from(table).insert(data));
          if (afterInsert) await afterInsert();
        }
      },
      onDelete:row.id ? async () => must(await db.from(table).delete().eq('id', row.id)) : null
    });
    initial = values(dlg.querySelector('form'), s.fields);
  } catch (err) { toast(explain(err)); }
}

/* ===== Private project files (Supabase Storage) ===== */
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
let uploading = 0;
const panels = new Map();     // project id -> file box (dialog band karke kholein to bhi upload dikhe)
addEventListener('beforeunload', ev => { if (uploading) { ev.preventDefault(); ev.returnValue = ''; } });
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


const when = v => new Date(v).toLocaleString('en-IN', { dateStyle:'medium', timeStyle:'short' });
/* working aur trash mein har editor ka alag folder hota hai */
async function listKind(projectId, kind){
  const base = `${projectId}/${kind}`;
  if (kind === 'originals' || kind === 'finals') return (await listFiles(base)).map(f => ({ ...f, path:`${base}/${f.name}` }));
  const folders = must(await db.storage.from(BUCKET).list(base, { limit:100 })).filter(f => !f.id);
  const lists = await Promise.all(folders.map(async d => (await listFiles(`${base}/${d.name}`)).map(f => ({ ...f, path:`${base}/${d.name}/${f.name}` }))));
  return lists.flat();
}
function fileSection(projectId, kind, title, canUpload){
  const note = message(), list = h('div');
  const button = (label, task) => {
    const b = h('button', { type:'button', className:'btn' }, label);
    b.addEventListener('click', async () => {
      b.disabled = true; note.show('');
      try { await task(); } catch (err) { note.show(err.message || 'Something went wrong. Try again.', true); }
      finally { b.disabled = false; }
    });
    return b;
  };
  async function load(){
    list.replaceChildren(h('p', { className:'muted' }, 'Loading files…'));
    try {
      const files = await listKind(projectId, kind);
      list.replaceChildren(...(files.length ? files.map(f => {
        const name = shownName(f.name);
        return h('div', { className:'detail' }, h('b', {}, name), h('br'),
          h('span', { className:'muted' }, [size(f.metadata?.size), f.created_at && when(f.created_at)].filter(Boolean).join(' · ')),
          h('div', { className:'actions' }, button('View', () => openFile(f.path)), button('Download', () => openFile(f.path, name))));
      }) : [h('p', { className:'muted' }, 'No files here.')]));
    } catch (err) { list.replaceChildren(h('p', { className:'msg error' }, 'Could not load files. ' + (err.message || ''))); }
  }
  const box = h('section', {}, h('h3', {}, title), note);
  if (canUpload) {
    const picker = h('input', { type:'file', accept:Object.keys(TYPES).map(x => '.' + x).join(',') });
    const send = h('button', { type:'button', className:'btn primary' }, 'Upload');
    const bar = h('progress', { max:100, value:0, hidden:true });
    send.addEventListener('click', async () => {
      const file = picker.files[0], problem = fileProblem(file);
      if (problem) return note.show(problem, true);
      picker.disabled = send.disabled = true; bar.hidden = false; bar.value = 0; uploading++;
      note.show('Uploading… 0%. Keep this page open.');
      try {
        await uploadFile(`${projectId}/${kind}/${storedName(file)}`, file, part => {
          touch();                              // lambe upload mein auto sign-out na ho
          bar.value = Math.floor(part * 100);
          note.show(`Uploading… ${Math.floor(part * 100)}%. Keep this page open.`);
        });
        picker.value = ''; note.show(`Uploaded: ${file.name}`);
        await load();
      } catch (err) { note.show(err.message || 'Upload failed. Try again.', true); }
      finally { uploading = Math.max(0, uploading - 1); picker.disabled = send.disabled = false; bar.hidden = true; }
    });
    box.append(h('label', {}, 'Choose a file', picker), bar, h('div', { className:'actions' }, send));
  }
  box.append(list);
  return { box, load };
}
function filesBox(projectId){
  if (!panels.has(projectId)) {
    const sections = [
      fileSection(projectId, 'originals', 'Original client files', true),
      fileSection(projectId, 'finals', 'Final deliverables', false),
      fileSection(projectId, 'working', 'Editor working files', false),
      fileSection(projectId, 'trash', 'Editor trash', false)
    ];
    const loadAll = () => sections.forEach(x => x.load());
    const refresh = h('button', { type:'button', className:'btn' }, 'Refresh files');
    refresh.addEventListener('click', loadAll);
    const el = h('details', { className:'detail' }, h('summary', {}, 'Project files'), refresh, ...sections.map(x => x.box));
    let loaded = false;
    el.addEventListener('toggle', () => { if (el.open && !loaded) { loaded = true; loadAll(); } });
    panels.set(projectId, el);
  }
  return panels.get(projectId);
}

/* ===== Project review and history ===== */
async function projectPanel(p){
  const [subs, hist, eds] = await Promise.all([
    db.from('project_submissions').select('*').eq('project_id', p.id).order('submitted_at', { ascending:false }).then(must),
    db.from('project_history').select('*').eq('project_id', p.id).order('id', { ascending:false }).limit(100).then(must),
    all('editors')
  ]);
  const names = new Map(eds.map(e => [e.id, e.name]));
  const when = v => new Date(v).toLocaleString('en-IN', { dateStyle:'medium', timeStyle:'short' });
  const [requests, responses] = await Promise.all(['revision_requests','assignment_responses'].map(t =>
    db.from(t).select('*').eq('project_id', p.id).order('created_at', { ascending:false }).then(must)));
  const link = url => /^https:\/\//.test(url) ? h('a', { href:url, target:'_blank', rel:'noopener noreferrer' }, 'Open submitted work') : h('span', {}, url);

  const submission = s => {
    const box = h('div', { className:'detail' },
      h('b', {}, `${names.get(s.editor_id) || 'Editor'} · ${nice(s.state)}`), h('br'),
      h('span', { className:'muted' }, when(s.submitted_at)), h('br'), link(s.link),
      s.note && h('p', {}, 'Editor note: ' + s.note),
      s.feedback && h('p', {}, 'Your feedback: ' + s.feedback));
    if (s.state !== 'pending' || p.status !== 'review') return box;
    const feedback = h('textarea', { maxLength:3000 });
    const decide = (label, decision, className) => {
      const b = h('button', { type:'button', className }, label);
      b.addEventListener('click', async () => {
        const text = feedback.value.trim();
        if (decision === 'revision' && text.length < 5) return toast('Write what needs to change.');
        if (!confirm(label + '?')) return;
        b.disabled = true;
        try {
          must(await db.rpc('admin_review_submission', { p_submission:s.id, p_decision:decision, p_feedback:text }));
          dlg.close(); toast(decision === 'approved' ? 'Work approved' : 'Revision requested'); show(current);
        } catch (err) { toast(explain(err)); b.disabled = false; }
      });
      return b;
    };
    box.append(h('label', {}, 'Feedback (required for revision; the editor sees this)', feedback),
      h('div', { className:'actions' }, decide('Approve work', 'approved', 'btn primary'), decide('Request revision', 'revision', 'btn danger')));
    return box;
  };

  return [
    h('p', { className:'muted' }, `${nice(p.status)} · ${nice(p.priority)} priority · Progress ${p.progress}%`),
    p.editor_id && p.assignment_status === 'pending' && h('p', {}, 'Waiting for the editor to accept.'),
    ...responses.map(r => h('div', { className:'detail' }, `${names.get(r.editor_id) || 'Editor'} ${r.response} · ${when(r.created_at)}${r.reason ? '\nReason: ' + r.reason : ''}`)),
    requests.length && h('h3', {}, `Client change requests (${requests.length})`),
    ...requests.map(r => h('div', { className:'detail' }, `${when(r.created_at)}\n${r.message}`)),
    filesBox(p.id),
    subs.length && h('h3', {}, 'Submissions'),
    ...subs.map(submission),
    hist.length && h('details', { className:'detail' }, h('summary', {}, 'Status history'),
      ...hist.map(x => h('p', { className:'muted' },
        `${when(x.created_at)} · ${x.from_status ? nice(x.from_status) + ' → ' : ''}${nice(x.to_status)} · ${x.progress}% · ${names.get(x.editor_id) || 'No editor'} · by ${x.actor}`)))
  ].filter(Boolean);
}

/* ===== Editor applications ===== */
function applicationDetails(e){
  const link = /^https:\/\//.test(e.portfolio_url || '') &&
    h('p', {}, h('a', { href:e.portfolio_url, target:'_blank', rel:'noopener noreferrer' }, 'Open portfolio'));
  return [
    h('p', { className:'muted' }, `${nice(e.status)} · Added ${day(e.created_at)}${e.reviewed_at ? ' · Reviewed ' + day(e.reviewed_at) : ''}${e.invited_at ? ' · Invited ' + day(e.invited_at) : ''}`),
    e.experience && h('p', {}, 'Experience: ' + e.experience),
    link,
    e.intro && h('div', { className:'detail' }, e.intro)
  ].filter(Boolean);
}
function reviewButtons(e){
  const make = (label, status, className) => {
    const b = h('button', { type:'button', className }, label);
    b.addEventListener('click', async () => {
      if (!confirm(`${label} ${e.name}?`)) return;
      b.disabled = true;
      try {
        const done = must(await db.from('editors').update({ status, reviewed_at:new Date().toISOString() }).eq('id', e.id).select('id'));
        if (!done.length) throw new Error('Not saved. Sign in again.');
        dlg.close(); toast(nice(status)); show(current);
      } catch (err) { toast(explain(err)); b.disabled = false; }
    });
    return b;
  };
  const invite = h('button', { type:'button', className:'btn primary' }, e.user_id ? 'Send password email' : 'Send invite');
  invite.addEventListener('click', async () => {
    if (!confirm(`Email ${e.email}?`)) return;
    invite.disabled = true;
    try {
      const { error } = await db.functions.invoke('swift-worker', { body:{ editor_id:e.id } });
      if (error) {
        const info = await error.context?.json?.().catch(() => null);
        throw new Error(info?.error || info?.message || error.message);
      }
      dlg.close(); toast('Email sent'); show(current);
    } catch (err) { toast(explain(err)); invite.disabled = false; }
  });
  return [
    e.status === 'approved' && invite,
    e.status !== 'approved' && make('Approve', 'approved', 'btn primary'),
    e.status !== 'rejected' && make('Reject', 'rejected', 'btn danger')
  ].filter(Boolean);
}

function openInquiry(q){
  const status = input(['status','Status','select',['new','contacted','quoted','approved','converted','closed','rejected']], q.status);
  const notes = input(['admin_notes','Private notes','textarea'], q.admin_notes);
  notes.querySelector('textarea').maxLength = 5000;
  const make = q.inquiry_type === 'editor'
    ? ['Make editor profile', () => edit('editors', { name:q.name, email:q.email, source_inquiry_id:q.id }, () => setInquiry(q.id, { status:'converted' }))]
    // Title editor ko dikhta hai, isliye usme client ka naam nahi
    : q.status === 'approved'
      ? ['Make project', () => edit('projects', { title:`${nice(q.package || 'video')} project · ${day(q.created_at)}`, client_name:q.name, client_email:q.email, package:q.package, inquiry_id:q.id }, () => setInquiry(q.id, { status:'converted' }))]
      : q.status !== 'converted' && ['Approve inquiry', async () => {
        if (!confirm('Approve this inquiry?')) return;
        try { await setInquiry(q.id, { status:'approved' }); toast('Approved'); openInquiry({ ...q, status:'approved' }); show(current); }
        catch (err) { toast(explain(err)); }
      }];
  openDialog(q.name, [status, notes], {
    before:[
      h('p', { className:'muted' }, `${nice(q.inquiry_type)} · ${q.package ? nice(q.package) : 'No package'} · ${new Date(q.created_at).toLocaleString('en-IN')}`),
      h('p', {}, h('a', { href:'mailto:' + encodeURIComponent(q.email).replace('%40', '@') }, q.email)),
      h('div', { className:'detail' }, q.message)],
    extra:make ? [h('button', { className:'btn', type:'button', onclick:make[1] }, make[0])] : [],
    onSave:form => setInquiry(q.id, values(form, [['status'], ['admin_notes']])),
    onDelete:q.status === 'rejected' ? async () => {
      const done = must(await db.from('inquiries').delete().eq('id', q.id).select('id'));
      if (!done.length) throw new Error('Not deleted. This inquiry is linked to a project or editor.');
    } : null
  });
}
async function setInquiry(id, data){
  const done = must(await db.from('inquiries').update(data).eq('id', id).select('id'));
  if (!done.length) throw new Error('Not saved. Sign in again.');
}

/* ===== Views ===== */
const row = (title, sub, badge, onclick) => h('button', { type:'button', className:'row', onclick },
  h('b', {}, title), h('span', { className:'muted' }, sub), h('br'), h('span', { className:'badge' }, nice(badge)));

function listView(title, items, { statuses, types, text, render, add }){
  const search = h('input', { type:'search', placeholder:'Search', ariaLabel:'Search' });
  const picker = (label, list) => h('select', { ariaLabel:label }, h('option', { value:'' }, label), ...list.map(v => h('option', { value:v }, nice(v))));
  const status = picker('All statuses', statuses), type = types && picker('All types', types);
  const box = h('div');
  const draw = () => {
    const q = search.value.toLowerCase();
    const found = items.filter(i => (!status.value || i.status === status.value) && (!type?.value || i.inquiry_type === type.value) && text(i).toLowerCase().includes(q));
    box.replaceChildren(...found.slice(0, 200).map(render),
      h('p', { className:'muted' }, found.length ? `${found.length} found${found.length > 200 ? ', showing the latest 200. Search to narrow.' : ''}` : 'Nothing here yet.'));
  };
  [search, status, type].forEach(el => el?.addEventListener('input', draw));
  draw();
  return [h('h2', {}, title), h('div', { className:'tools' }, search, status, type, add && h('button', { type:'button', className:'btn primary', onclick:add }, 'Add new')), box];
}

const VIEWS = {
  async overview(){
    const [inq, eds, pros, pays] = await Promise.all(['inquiries','editors','projects','payments'].map(all));
    const sum = (dir, st) => pays.filter(p => p.direction === dir && p.status === st).reduce((t, p) => t + Math.round(p.amount * 100), 0) / 100;
    const active = pros.filter(p => ['pending','in_progress','review','revision'].includes(p.status));
    const count = st => pros.filter(p => p.status === st).length;
    const stat = (value, label) => h('div', { className:'stat' }, h('b', {}, String(value)), h('span', {}, label));
    return [h('h2', {}, 'Overview'), h('div', { className:'stats' },
      stat(inq.filter(i => i.status === 'new').length, 'New inquiries'),
      stat(eds.filter(e => e.status === 'applied').length, 'New editor applications'),
      stat(active.length, 'Active projects'),
      stat(active.filter(p => p.deadline && p.deadline < today()).length, 'Overdue'),
      stat(eds.filter(e => e.status === 'approved').length, 'Approved editors'),
      stat(money(sum('client_in','paid')), 'Received from clients'),
      stat(money(sum('client_in','pending')), 'Pending from clients'),
      stat(money(sum('editor_out','paid')), 'Paid to editors'),
      stat(money(sum('client_in','paid') - sum('editor_out','paid')), 'Net so far')),
      h('h3', {}, 'Projects'), h('div', { className:'stats' },
      stat(pros.length, 'Total projects'),
      stat(count('pending'), 'Pending'),
      stat(count('in_progress'), 'In progress'),
      stat(count('review'), 'Waiting for review'),
      stat(count('revision'), 'In revision'),
      stat(count('completed'), 'Completed'),
      stat(active.filter(p => !p.editor_id).length, 'No editor'),
      stat(active.filter(p => p.priority === 'urgent').length, 'Urgent')),
      h('h3', {}, 'Recent inquiries'),
      ...inq.slice(0, 5).map(q => row(q.name, `${nice(q.inquiry_type)} · ${day(q.created_at)}`, q.status, () => openInquiry(q)))];
  },
  async inquiries(){
    return listView('Inquiries', await all('inquiries'), { statuses:['new','contacted','quoted','approved','converted','closed','rejected'], types:['project','editor','other'],
      text:q => `${q.name} ${q.email} ${q.message}`,
      render:q => row(q.name, `${q.email} · ${nice(q.inquiry_type)} · ${day(q.created_at)}`, q.status, () => openInquiry(q)) });
  },
  async editors(){
    return listView('Editors', await all('editors'), { statuses:SCHEMA.editors.statuses, add:() => edit('editors'),
      text:e => `${e.name} ${e.email} ${e.skills} ${e.software} ${e.experience}`,
      render:e => row(e.name, [e.status === 'approved' && !e.available && 'Unavailable', e.email, e.software, e.skills].filter(Boolean).join(' · '), e.status, () => edit('editors', e)) });
  },
  async projects(){
    const [pros, eds] = await Promise.all([all('projects'), all('editors')]);
    const names = new Map(eds.map(e => [e.id, e.name]));
    const news = must(await db.from('assignment_responses').select('*').eq('seen', false).order('created_at', { ascending:false }).limit(50));
    const titles = new Map(pros.map(p => [p.id, p.title]));
    const alerts = news.map(r => h('div', { className:'card' }, h('b', {}, `${names.get(r.editor_id) || 'Editor'} ${r.response}: ${titles.get(r.project_id) || 'project'}`),
      r.reason && h('p', {}, 'Reason: ' + r.reason),
      h('button', { type:'button', className:'btn', onclick:async () => {
        try { must(await db.from('assignment_responses').update({ seen:true }).eq('id', r.id)); show('projects'); } catch (err) { toast(explain(err)); }
      } }, 'Mark as seen')));
    const nodes = listView('Projects', pros, { statuses:SCHEMA.projects.statuses, add:() => edit('projects'),
      text:p => `${p.title} ${p.client_name} ${names.get(p.editor_id) || ''}`,
      render:p => row(p.title, [p.editor_id && p.assignment_status === 'pending' && 'Awaiting editor', p.client_name, names.get(p.editor_id) || 'No editor', nice(p.priority) + ' priority', p.progress + '%', p.deadline && 'Due ' + day(p.deadline), p.price != null && money(p.price)].filter(Boolean).join(' · '), p.status, () => edit('projects', p)) });
    return [...alerts, ...nodes];
  },
  async payments(){
    const [pays, pros] = await Promise.all([all('payments'), all('projects')]);
    const names = new Map(pros.map(p => [p.id, p.title]));
    const label = p => p.direction === 'client_in' ? 'From client' : 'To editor';
    return listView('Payments', pays, { statuses:SCHEMA.payments.statuses, add:() => edit('payments'),
      text:p => `${names.get(p.project_id)} ${p.reference} ${p.method}`,
      render:p => row(`${money(p.amount)} · ${label(p)}`, [names.get(p.project_id), day(p.paid_on || p.created_at)].join(' · '), p.status, () => edit('payments', p)) });
  },
  async reviews(){
    const [rows, eds] = await Promise.all([all('client_reviews'), all('editors')]);
    const names = new Map(eds.map(e => [e.id, e.name]));
    const groups = new Map();
    for (const r of rows) {
      if (!groups.has(r.editor_id)) groups.set(r.editor_id, []);
      groups.get(r.editor_id).push(r);
    }
    const card = r => {
      const act = (label, className, task) => {
        const b = h('button', { type:'button', className }, label);
        b.addEventListener('click', async () => {
          b.disabled = true;
          try { await task(); show('reviews'); }
          catch (err) { toast(explain(err)); b.disabled = false; }
        });
        return b;
      };
      return h('div', { className:'card' }, h('b', {}, r.client_name), h('br'),
        h('span', {}, stars(r.rating)), ' ', h('span', { className:'badge' }, r.published ? 'Published' : 'Waiting'),
        h('p', {}, r.comment),
        h('div', { className:'actions' },
          act(r.published ? 'Hide from website' : 'Publish on website', 'btn primary', async () => must(await db.from('client_reviews').update({ published:!r.published }).eq('id', r.id))),
          act('Delete', 'btn danger', async () => { if (confirm('Delete this review?')) must(await db.from('client_reviews').delete().eq('id', r.id)); })));
    };
    const group = ([id, list]) => {
      const average = (list.reduce((t, r) => t + r.rating, 0) / list.length).toFixed(1);
      const box = h('details', { className:'detail', open:openGroups.has(id) },
        h('summary', {}, `${names.get(id) || 'No editor linked'} · ${list.length} review(s) · ${average} ★`), ...list.map(card));
      box.addEventListener('toggle', () => box.open ? openGroups.add(id) : openGroups.delete(id));
      return box;
    };
    return [h('h2', {}, 'Client reviews'), ...(rows.length ? [...groups].map(group) : [h('p', { className:'muted' }, 'No reviews yet.')])];
  },
  async settings(){
    const s = must(await db.from('settings').select('*').eq('id', 1).single());
    const fields = [['business_name','Business name','text'], ['email','Contact email','email'], ['phone','Phone / WhatsApp','text'], ['hours','Working hours','text'], ['location','Location','text']];
    const card = (title, button, inputs, task, ...more) => {
      const form = h('form', { className:'card' }, h('h3', {}, title), ...inputs, h('button', { className:'btn primary' }, button), ...more);
      form.addEventListener('submit', async e => {
        e.preventDefault();
        try { await task(form); } catch (err) { toast(explain(err)); }
      });
      return form;
    };
    return [h('h2', {}, 'Settings'),
      card('Business details', 'Save', [h('p', { className:'muted' }, 'For your records. This does not change the public website yet.'), ...fields.map(f => input(f, s[f[0]]))],
        async form => { must(await db.from('settings').update(values(form, fields)).eq('id', 1)); toast('Saved'); }),
      card('Change password', 'Update password', [h('label', {}, 'New password (12+ characters)', h('input', { name:'password', type:'password', autocomplete:'new-password', minLength:12, required:true }))],
        async form => { must(await db.auth.updateUser({ password:new FormData(form).get('password') })); form.reset(); toast('Password changed'); }),
      card('Two-factor login', 'Move to a new authenticator', [h('p', { className:'muted' }, 'Two-factor login is on. Use this only when changing phone or app. You will sign in again and add a new key.')],
        async () => {
          if (!confirm('Remove the current authenticator and sign out?')) return;
          const f = must(await db.auth.mfa.listFactors());
          for (const x of f.totp) must(await db.auth.mfa.unenroll({ factorId:x.id }));
          await signOut();
        })];
  }
};

let current = 'overview', turn = 0;
const openGroups = new Set();
const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);
const view = $('#view');
$('#tabs').append(...Object.keys(VIEWS).map(k => {
  const b = h('button', { type:'button', onclick:() => show(k) }, nice(k));
  b.dataset.tab = k;
  return b;
}));
async function updateBadges(){
  if ($('#app').hidden || document.hidden) return;
  for (const [tab, table, column, value] of [['inquiries','inquiries','status','new'], ['editors','editors','status','applied'], ['projects','assignment_responses','seen',false]]) {
    const { count, error } = await db.from(table).select('id', { count:'exact', head:true }).eq(column, value);
    if (error) continue;
    const button = $(`#tabs [data-tab="${tab}"]`);
    button.replaceChildren(nice(tab), ...(count ? [h('span', { className:'count', title:`${count} new` }, String(count))] : []));
  }
}
setInterval(updateBadges, 30000);
document.addEventListener('visibilitychange', updateBadges);
async function show(name){
  current = name;
  const mine = ++turn;
  [...$('#tabs').children].forEach(b => b.setAttribute('aria-current', b.dataset.tab === name ? 'page' : 'false'));
  updateBadges();
  view.replaceChildren(h('p', { className:'muted' }, 'Loading…'));
  try {
    const nodes = await VIEWS[name]();
    if (mine === turn) view.replaceChildren(...nodes);
  } catch (err) {
    if (mine === turn) view.replaceChildren(h('p', { className:'msg error' }, explain(err)), h('button', { type:'button', className:'btn', onclick:() => show(name) }, 'Try again'));
  }
}

route().catch(err => authScreen('login', err.message, true));
