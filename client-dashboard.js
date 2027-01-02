'use strict';
/* Cutline Studio: Client Dashboard + public reviews.
   Sirf PUBLISHABLE key. Asli suraksha Supabase ke functions aur Storage rules me hai. */
(() => {
const CONFIG = {
  url: 'https://aqhrhplsisrcjznhzsin.supabase.co',
  publishableKey: 'sb_publishable__l7K2sRpSNDr5evXNbgY3A_rAKKZf1x'
};
const el = id => document.getElementById(id);
const section = el('client-portal'), view = el('cd-view'), reviews = el('client-reviews');
if (!window.supabase || !section) return;
const db = window.supabase.createClient(CONFIG.url, CONFIG.publishableKey, {
  auth:{ storage:localStorage, storageKey:'cutline-client', flowType:'implicit', detectSessionInUrl:true }
});
function h(tag, props = {}, ...kids){
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
  return node;
}
const must = ({ data, error }) => { if (error) throw error; return data; };
const nice = v => String(v || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
const whenText = v => new Date(v).toLocaleString('en-IN', { dateStyle:'medium', timeStyle:'short' });
const STATUS = { pending:'Waiting to start', in_progress:'Editing', review:'Quality check', revision:'Improving your edit', completed:'Completed' };

/* ===== Private files: upload, list, signed URLs ===== */
const BUCKET = 'Cutline-project-files';
const MAX_BYTES = 50 * 1024 * 1024;
const CHUNK = 6 * 1024 * 1024;                              // Supabase resumable upload ke liye zaroori size
const UPLOAD_URL = CONFIG.url.replace('.supabase.co', '.storage.supabase.co') + '/storage/v1/upload/resumable';
const TYPES = {                                             // bucket ke allowed MIME types jaisa hi
  mp4:'video/mp4', mov:'video/quicktime', webm:'video/webm',
  mp3:'audio/mpeg', wav:'audio/wav', m4a:'audio/mp4',
  jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp',
  pdf:'application/pdf'
};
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
  if (file.size > MAX_BYTES) return `This file is ${size(file.size)}. The limit is 50 MB.`;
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


/* ===== Files ===== */
function say(box, text, bad){ box.textContent = text || ''; box.classList.toggle('bad', !!bad); }
const newMessage = () => { const box = h('p', { className:'cd-msg' }); box.setAttribute('role', 'status'); return box; };

function fileList(projectId, kind, canOpen){
  const list = h('div'), note = newMessage();
  async function load(){
    try {
      const files = await listFiles(`${projectId}/${kind}`);
      list.replaceChildren(...(files.length ? files.map(file => {
        const name = shownName(file.name), path = `${projectId}/${kind}/${file.name}`;
        const button = (label, download) => {
          const b = h('button', { type:'button', className:'btn btn-ghost' }, label);
          b.addEventListener('click', async () => {
            b.disabled = true; say(note, '');
            try { await openFile(path, download ? name : undefined); }
            catch (err) { say(note, err.message || 'Could not open the file.', true); }
            finally { b.disabled = false; }
          });
          return b;
        };
        return h('div', { className:'cd-file' },
          h('div', {}, h('strong', {}, name), h('span', { className:'cd-muted' }, [size(file.metadata?.size), file.created_at && whenText(file.created_at)].filter(Boolean).join(' · '))),
          h('div', {}, canOpen && button('View', false), ' ', button('Download', true)));
      }) : [h('p', { className:'cd-muted' }, 'No files yet.')]));
      say(note, '');
    } catch (err) { say(note, 'Could not load files. ' + (err.message || ''), true); }
  }
  return { box:h('div', {}, note, list), load };
}

function uploader(projectId, onDone){
  const picker = h('input', { type:'file', multiple:true, accept:Object.keys(TYPES).map(x => '.' + x).join(',') });
  const send = h('button', { type:'button', className:'btn btn-primary' }, 'Upload files');
  const bar = h('progress', { className:'cd-bar', max:100, value:0, hidden:true });
  const note = newMessage();
  send.addEventListener('click', async () => {
    const files = [...picker.files];
    if (!files.length) return say(note, 'Choose one or more files first.', true);
    picker.disabled = send.disabled = true; bar.hidden = false; uploading++;
    const done = [], failed = [];
    for (const [i, file] of files.entries()) {
      bar.value = 0;
      const label = `File ${i + 1} of ${files.length}: ${file.name}`;
      try {
        const problem = fileProblem(file);
        if (problem) throw new Error(problem);
        say(note, `${label}\nUploading… keep this page open.`);
        await uploadFile(`${projectId}/originals/${storedName(file)}`, file, part => {
          bar.value = Math.floor(part * 100);
          say(note, `${label}\n${Math.floor(part * 100)}% uploaded. Keep this page open.`);
        });
        done.push(file.name);
      } catch (err) { failed.push(`${file.name}: ${err.message || 'Upload failed.'}`); }
    }
    uploading--; picker.value = ''; picker.disabled = send.disabled = false; bar.hidden = true;
    say(note, [done.length && `Uploaded ${done.length} file(s).`, ...failed].filter(Boolean).join('\n'), failed.length > 0);
    onDone();
  });
  return h('div', {}, h('label', {}, 'Choose photos, videos, audio or PDF (up to 50 MB each). For bigger files, email us a Drive link.', picker), bar, send, note);
}

/* ===== Review ===== */
function reviewForm(p, done){
  const stars = h('fieldset', { className:'cd-stars' });
  stars.setAttribute('aria-label', 'Rating');
  for (let n = 5; n >= 1; n--) {
    const id = `star-${p.id}-${n}`;
    const label = h('label', { htmlFor:id, title:`${n} star${n > 1 ? 's' : ''}` }, '★');
    stars.append(h('input', { type:'radio', id, name:`star-${p.id}`, value:n }), label);
  }
  const text = h('textarea', { maxLength:1000, placeholder:'What did you like? What could be better?' });
  const send = h('button', { type:'button', className:'btn btn-primary' }, 'Submit review');
  const note = newMessage();
  send.addEventListener('click', async () => {
    const rating = Number(stars.querySelector('input:checked')?.value), comment = text.value.trim();
    if (!rating) return say(note, 'Choose 1 to 5 stars.', true);
    if (comment.length < 10) return say(note, 'Write at least 10 characters.', true);
    send.disabled = true;
    try { must(await db.rpc('submit_client_review', { p_project:p.id, p_rating:rating, p_comment:comment })); await done(); }
    catch (err) { say(note, err.message || 'Could not submit. Try again.', true); send.disabled = false; }
  });
  return h('div', {}, h('h4', {}, 'Review your editor'), stars, h('label', {}, 'Your feedback', text),
    h('p', { className:'cd-muted' }, 'If we publish your review, your name, rating and feedback appear on this website.'), send, note);
}

/* ===== Change requests ===== */
function revisionPanel(id){
  const root = h('div'), info = h('p', { className:'cd-muted' }), history = h('div');
  const text = h('textarea', { maxLength:2000, placeholder:'Example: at 0:12 change the caption colour' });
  const send = h('button', { type:'button', className:'btn btn-ghost' }, 'Request change');
  const note = newMessage();
  const form = h('div', { hidden:true }, h('label', {}, 'What should we change? Your editor sees this message, so do not include phone or email.', text), send);
  root.append(h('h4', {}, 'Change requests'), info, form, note, history);
  let completed = false;
  async function load(done){
    completed = done;
    try {
      const data = must(await db.rpc('get_client_revisions', { p_project:id }));
      const left = Math.max(0, data.limit - data.requests.length);
      info.textContent = `${data.requests.length} of ${data.limit} revisions used, ${left} left.`;
      form.hidden = !completed || !left;
      history.replaceChildren(...data.requests.map(r => h('p', {}, h('span', { className:'cd-muted' }, whenText(r.created_at)), r.message)));
    } catch { info.textContent = 'Change requests could not be loaded.'; }
  }
  send.addEventListener('click', async () => {
    const value = text.value.trim();
    if (value.length < 10) return say(note, 'Write at least 10 characters.', true);
    if (!confirm('Send this change request? It uses one revision.')) return;
    send.disabled = true;
    try {
      must(await db.rpc('request_client_revision', { p_project:id, p_message:value }));
      text.value = ''; say(note, 'Sent. Your project is back in editing.');
      await refreshProjects();
    } catch (err) { say(note, err.message || 'Could not send. Try again.', true); }
    finally { send.disabled = false; }
  });
  return { root, load };
}

/* ===== Project cards ===== */
let uploading = 0;
const cards = new Map();
addEventListener('beforeunload', e => { if (uploading) { e.preventDefault(); e.returnValue = ''; } });

function makeCard(id){
  const title = h('h3'), badge = h('span', { className:'cd-badge' }), facts = h('div', { className:'cd-facts' });
  const bar = h('progress', { className:'cd-bar', max:100, value:0 }), percent = h('span', { className:'cd-muted' });
  const note = h('div', { className:'cd-note', hidden:true });
  const updates = h('div'), upload = h('div'), finalBox = h('div', { hidden:true }), review = h('div');
  const changes = revisionPanel(id);
  const originals = fileList(id, 'originals', true), finals = fileList(id, 'finals', false);
  upload.append(uploader(id, originals.load));
  finalBox.append(h('h4', {}, 'Final delivery'), h('p', {}, 'Your project is completed. Download your final files below (newest first).'), finals.box);
  const refresh = h('button', { type:'button', className:'cd-link' }, 'Refresh files');
  const root = h('article', { className:'cd-card' }, title, badge, facts, h('h4', {}, 'Work progress'), bar, percent, note,
    finalBox, changes.root, h('h4', {}, 'Your original files'), upload, originals.box, refresh, h('h4', {}, 'Project updates'), updates, review);

  let lastStatus = null, lastReview = null;
  async function history(){
    try {
      const rows = must(await db.rpc('get_client_project_history', { p_project:id }));
      updates.replaceChildren(...(rows.length ? rows.map(r => h('p', { className:'cd-muted' }, `${whenText(r.created_at)} · ${STATUS[r.status] || nice(r.status)}`)) : [h('p', { className:'cd-muted' }, 'No updates yet.')]));
    } catch { updates.replaceChildren(h('p', { className:'cd-muted' }, 'Updates could not be loaded.')); }
  }
  refresh.addEventListener('click', () => { originals.load(); if (!finalBox.hidden) finals.load(); });
  originals.load();

  function update(p){
    const completed = p.status === 'completed';
    title.textContent = p.title;
    badge.textContent = STATUS[p.status] || nice(p.status);
    badge.classList.toggle('done', completed);
    const fact = (label, value) => h('div', {}, h('span', {}, label), h('strong', {}, value));
    facts.replaceChildren(fact('Package', p.package ? nice(p.package) : 'Custom'), fact('Deadline', p.deadline || 'To be confirmed'),
      fact('Your editor', p.editor_name || 'Being assigned'));
    bar.value = p.progress; percent.textContent = `${p.progress}% complete`;
    note.hidden = !p.client_message;
    note.textContent = p.client_message ? 'Message from Cutline Studio:\n' + p.client_message : '';
    upload.hidden = completed;
    finalBox.hidden = !completed;
    if (p.status !== lastStatus) { history(); changes.load(completed); if (completed) finals.load(); lastStatus = p.status; }
    // Review form ko baar baar nahi banate, warna likha hua text mit jaata
    const state = !completed ? 'none' : p.review_rating ? 'done' : 'form';
    if (state !== lastReview) {
      lastReview = state;
      review.replaceChildren(...(state === 'form' ? [reviewForm(p, refreshProjects)]
        : state === 'done' ? [h('h4', {}, 'Your review'), h('p', {}, '★'.repeat(p.review_rating) + '☆'.repeat(5 - p.review_rating)), h('p', {}, p.review_comment), h('p', { className:'cd-muted' }, 'Thank you for your feedback.')] : []));
    }
  }
  return { root, update };
}

/* ===== Login and dashboard ===== */
const wanted = () => location.hash === '#client-portal' || new URLSearchParams(location.search).has('client');
const urlError = new URLSearchParams(location.hash.slice(1)).get('error_description') || new URLSearchParams(location.search).get('error_description');
let user = null, timer = null, turn = 0;

function loginBox(){
  const email = h('input', { type:'email', autocomplete:'email', maxLength:254 });
  const send = h('button', { type:'button', className:'btn btn-primary' }, 'Email me a login link');
  const note = newMessage();
  if (urlError) say(note, 'That login link has expired or was already used. Ask for a new one.', true);
  const submit = async () => {
    const value = email.value.trim();
    if (!email.checkValidity() || !value) return say(note, 'Enter the email you used for your inquiry.', true);
    send.disabled = true;
    const { error } = await db.auth.signInWithOtp({ email:value, options:{ emailRedirectTo:location.origin + location.pathname + '?client=1', shouldCreateUser:true } });
    say(note, error ? (error.status === 429 ? 'Too many emails. Please wait and try again.' : 'Could not send the email. Please contact us.')
      : 'Check your email and open the newest login link.', !!error);
    setTimeout(() => { send.disabled = false; }, 60000);
  };
  send.addEventListener('click', submit);
  email.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  return h('div', { className:'cd-login' }, h('label', {}, 'Your email', email), send, note);
}
function signOutButton(){
  const b = h('button', { type:'button', className:'cd-link' }, `Signed in as ${user.email}. Sign out`);
  b.addEventListener('click', async () => {
    if (uploading && !confirm('An upload is still running. Sign out and cancel it?')) return;
    uploading = 0;
    await db.auth.signOut({ scope:'local' });
  });
  return b;
}
const list = h('div'), account = h('div'), status = newMessage();

async function refreshProjects(){
  if (!user) return;
  const mine = ++turn;
  try {
    const projects = must(await db.rpc('get_client_dashboard'));
    if (mine !== turn || !user) return;
    // Approved project na ho to section chhupa rahe (jab tak client ne login link khud na khola ho)
    section.hidden = !projects.length && !wanted();
    for (const [id, card] of cards) if (!projects.some(p => p.id === id)) { card.root.remove(); cards.delete(id); }
    projects.forEach((p, i) => {
      if (!cards.has(p.id)) cards.set(p.id, makeCard(p.id));
      const card = cards.get(p.id);
      card.update(p);
      if (list.children[i] !== card.root) list.insertBefore(card.root, list.children[i] || null);
    });
    say(status, projects.length ? '' : 'No approved project is linked to this email yet. Your dashboard appears once Cutline Studio approves your project. If you used a link from password login, sign out and ask for a new email link.');
  } catch (err) {
    if (mine !== turn) return;
    section.hidden = !wanted();
    say(status, 'Could not load your projects. Please try again later.', true);
  }
}
function showUser(next){
  if ((next?.id || null) === (user?.id || null) && view.childElementCount) return;
  user = next; turn++;
  clearInterval(timer); cards.clear(); list.replaceChildren();
  if (!user) {
    section.hidden = !wanted();
    view.replaceChildren(loginBox());
  } else {
    account.replaceChildren(signOutButton());
    view.replaceChildren(account, status, list);
    refreshProjects();
    // Status apne aap update: har 30 second, jab page dikh raha ho
    timer = setInterval(() => { if (!document.hidden) refreshProjects(); }, 30000);
  }
}
function reveal(){
  if (!wanted()) return;
  section.hidden = false;
  section.scrollIntoView();
}
addEventListener('hashchange', reveal);
document.addEventListener('click', e => { if (e.target.closest('a[href="#client-portal"]')) { section.hidden = false; setTimeout(() => section.scrollIntoView(), 0); } });

const startedWanted = wanted(), startHash = location.hash;
db.auth.getSession().then(({ data }) => {
  showUser(data.session?.user || null);
  if (startedWanted || startHash.includes('access_token') || urlError) { section.hidden = false; setTimeout(() => section.scrollIntoView(), 100); }
});
// setTimeout: auth callback ke andar seedha Supabase call nahi karte
db.auth.onAuthStateChange((event, session) => setTimeout(() => showUser(session?.user || null), 0));

/* ===== Public reviews (sirf admin ke published) ===== */
db.rpc('get_public_reviews').then(({ data, error }) => {
  if (error || !data?.length || !reviews) return;
  el('cd-review-list').replaceChildren(...data.map(r => {
    const rating = h('div', { className:'cd-rating' }, '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating));
    rating.setAttribute('aria-label', `${r.rating} out of 5 stars`);
    rating.setAttribute('role', 'img');
    return h('figure', { className:'cd-review' }, rating, h('p', {}, r.comment), h('figcaption', {}, h('strong', {}, r.client_name), h('span', { className:'cd-muted' }, 'Verified client')));
  }));
  reviews.hidden = false;
});
})();
