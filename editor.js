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
    history.replaceState(null, '', location.pathname);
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
    await loadProjects();
    say(done);
  } catch (err) {
    say(err.message || 'Something went wrong. Try again.', true);
    button.disabled = false;
  }
  window.scrollTo(0, 0);
}
function history(id){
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
function projectCard(x){
  const overdue = OPEN.includes(x.status) && x.deadline && x.deadline < new Date().toLocaleDateString('en-CA');
  return h('div', { className:'card' }, h('h3', {}, x.title),
    h('span', { className:'badge' }, STATUS[x.status] || nice(x.status)),
    h('p', { className:'muted' }, [nice(x.priority) + ' priority', x.package && nice(x.package) + ' package',
      x.deadline && 'Due ' + x.deadline + (overdue ? ' (overdue)' : ''), 'Revisions used: ' + x.revisions_used].filter(Boolean).join(' · ')),
    h('p', {}, `Progress: ${x.progress}% `, h('progress', { max:100, value:x.progress })),
    h('div', { className:'detail' }, x.brief || 'No brief added yet.'),
    x.last_feedback && h('div', { className:'detail' }, h('b', {}, 'Admin feedback: '), x.last_feedback),
    link(x.last_link),
    ...(OPEN.includes(x.status) ? workForms(x) : []),
    history(x.id));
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
async function loadProjects(){
  const projects = must(await db.rpc('get_my_work'));
  $('#view').replaceChildren(msgBox, profileView, VIEWS.projects(projects));
}
async function dashboard(){
  msgBox = $('#msg');
  const out = async () => { await db.auth.signOut({ scope:'local' }); location.replace('editor-login.html'); };
  $('#signout').addEventListener('click', out);
  try {
    const { session } = must(await db.auth.getSession());
    if (!session) return location.replace('editor-login.html');
    const profile = must(await db.rpc('get_my_profile'))[0];
    if (!profile) return say('Your editor account is not active. Please contact Cutline Studio.', true);
    profileView = VIEWS.profile(profile);
    await loadProjects();
    say('');
  } catch (err) {
    say(err.message || 'Could not load. Refresh the page.', true);
  }
}
if (document.body.dataset.page === 'login') loginPage(); else dashboard();
