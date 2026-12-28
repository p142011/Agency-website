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
const VIEWS = {
  profile(p){
    const line = (label, value) => value && h('p', {}, h('b', {}, label + ': '), value);
    return h('section', { className:'card' }, h('h2', {}, p.name), line('Email', p.email), line('Software', p.software),
      line('Skills', p.skills), line('Experience', p.experience), line('Portfolio', p.portfolio_url), line('About', p.intro));
  },
  projects(list){
    const card = x => h('div', { className:'card' }, h('b', {}, x.title),
      h('p', { className:'muted' }, [x.package && nice(x.package) + ' package', x.deadline && 'Due ' + x.deadline, 'Revisions used: ' + x.revisions_used].filter(Boolean).join(' · ')),
      h('span', { className:'badge' }, nice(x.status)));
    return h('section', {}, h('h2', {}, 'My projects'), ...(list.length ? list.map(card) : [h('p', { className:'muted' }, 'No projects assigned yet.')]));
  }
};
async function dashboard(){
  const out = async () => { await db.auth.signOut({ scope:'local' }); location.replace('editor-login.html'); };
  $('#signout').addEventListener('click', out);
  try {
    const { session } = must(await db.auth.getSession());
    if (!session) return location.replace('editor-login.html');
    const profile = must(await db.rpc('get_my_profile'))[0];
    if (!profile) return say('Your editor account is not active. Please contact Cutline Studio.', true);
    const projects = must(await db.rpc('get_my_projects'));
    say('');
    $('#view').replaceChildren(VIEWS.profile(profile), VIEWS.projects(projects));
  } catch (err) {
    say(err.message || 'Could not load. Refresh the page.', true);
  }
}
if (document.body.dataset.page === 'login') loginPage(); else dashboard();
