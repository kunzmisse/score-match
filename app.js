const sb = supabase.createClient(TRIBUNE_CONFIG.url, TRIBUNE_CONFIG.key);
const $ = id => document.getElementById(id);
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
let me = null, prof = null, names = {}, matches = [], preds = {}, cards = {}, signup = false, chatMatch = null, subscribed = false;
const isAdmin = () => prof && prof.role === 'admin';
const okUser = () => prof && (prof.status === 'approved' || isAdmin());
const fmt = d => new Date(d).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function toast(m, err) {
  const t = $('toast'); t.textContent = m; t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.className = 'toast', 4500);
}
function show(v) {
  document.querySelectorAll('[data-view]').forEach(s => s.hidden = s.dataset.view !== v);
  if (v === 'matches') loadMatches();
  if (v === 'board') loadBoard();
  if (v === 'admin') renderAdmin();
}
async function loadProfile() {
  const { data: { session } } = await sb.auth.getSession();
  me = session ? session.user : null; prof = null;
  if (me) { const r = await sb.from('profiles').select('*').eq('id', me.id).single(); prof = r.data; }
  $('who').textContent = prof ? prof.pseudo + (isAdmin() ? ' (admin)' : '') : '';
  $('n-in').hidden = !!me; $('n-out').hidden = !me;
  ['n-m', 'n-c', 'n-b'].forEach(i => $(i).hidden = !okUser());
  $('n-adm').hidden = !isAdmin();
}
async function loadNames() {
  const { data } = await sb.from('public_profiles').select('id,pseudo');
  (data || []).forEach(x => names[x.id] = x.pseudo);
}
function home() {
  if (!me) return show('auth');
  if (!okUser()) { $('pend-msg').textContent = prof && prof.status === 'rejected' ? 'Ta demande a été refusée par l’administrateur.' : 'Ton compte doit être validé par l’administrateur. Reviens un peu plus tard.'; return show('pending'); }
  subscribe(); show('matches');
}

/* ---------- Matchs et pronostics ---------- */
const STATE = { FINISHED: 'Terminé', IN_PLAY: 'En cours', PAUSED: 'Mi-temps', POSTPONED: 'Reporté', CANCELLED: 'Annulé' };
async function loadMatches() {
  const since = new Date(Date.now() - 3 * 864e5).toISOString();
  const [m, p] = await Promise.all([
    sb.from('matches').select('*').gte('utc_date', since).order('utc_date'),
    sb.from('predictions').select('*').eq('user_id', me.id)
  ]);
  if (m.error) return toast(m.error.message, true);
  matches = m.data; preds = {}; cards = {}; (p.data || []).forEach(x => preds[x.match_id] = x);
  const box = $('m-list'); box.replaceChildren();
  $('m-empty').hidden = matches.length > 0;
  matches.forEach(x => {
    const c = el('div', 'card match');
    c.appendChild(el('span', 'badge', x.competition));
    const t = el('div', 'teams');
    const side = (name, crest) => { const s = el('div', 'team'); if (crest) { const i = el('img'); i.alt = ''; i.src = crest; s.appendChild(i); } s.appendChild(el('span', '', name)); return s; };
    t.appendChild(side(x.home_team, x.home_crest));
    const sc = el('div', 'score', scoreText(x)); t.appendChild(sc);
    t.appendChild(side(x.away_team, x.away_crest));
    c.appendChild(t);
    const wh = el('div', 'when', whenText(x)); c.appendChild(wh); cards[x.id] = { sc, wh };
    const open = new Date(x.utc_date) > new Date();
    const pr = preds[x.id];
    if (open) {
      const row = el('div', 'pred');
      const a = el('input'), b = el('input');
      [a, b].forEach(i => { i.type = 'number'; i.min = 0; i.max = 20; i.setAttribute('aria-label', 'Score'); });
      if (pr) { a.value = pr.home_pred; b.value = pr.away_pred; }
      const s = el('button', 'btn small gold', 'Pronostiquer'); s.type = 'button';
      s.addEventListener('click', async () => {
        const h = parseInt(a.value, 10), w = parseInt(b.value, 10);
        if (isNaN(h) || isNaN(w) || h < 0 || w < 0 || h > 20 || w > 20) return toast('Donne deux scores entre 0 et 20.', true);
        const r = await sb.from('predictions').upsert({ user_id: me.id, match_id: x.id, home_pred: h, away_pred: w }, { onConflict: 'user_id,match_id' });
        if (r.error) return toast(r.error.message, true);
        toast('Pronostic enregistré.');
      });
      row.append(a, el('span', '', '-'), b, s); c.appendChild(row);
    } else if (pr) c.appendChild(el('div', 'when', 'Ton pronostic : ' + pr.home_pred + ' - ' + pr.away_pred));
    const ch = el('button', 'btn small ghost', 'Chat du match'); ch.type = 'button';
    ch.addEventListener('click', () => openChat(x.id));
    c.appendChild(ch); box.appendChild(c);
  });
}

/* ---------- Classement ---------- */
async function loadBoard() {
  const { data, error } = await sb.rpc('leaderboard');
  if (error) return toast(error.message, true);
  const box = $('board'); box.replaceChildren();
  if (!data.length) box.appendChild(el('p', 'intro', 'Pas encore de points.'));
  data.forEach((r, i) => {
    const l = el('div', 'rank');
    l.appendChild(el('span', '', (i + 1) + '. ' + r.pseudo));
    l.appendChild(el('b', '', r.points + ' pts · ' + r.played + ' match(s)'));
    box.appendChild(l);
  });
}

/* ---------- Chat ---------- */
function drawMsg(m) {
  const d = el('div', 'msg');
  d.dataset.id = m.id;
  d.appendChild(el('b', '', (names[m.user_id] || '?') + ' : '));
  d.appendChild(document.createTextNode(m.body));
  if (isAdmin() || m.user_id === me.id) {
    const x = el('button', 'x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Supprimer');
    x.addEventListener('click', async () => { const r = await sb.from('messages').delete().eq('id', m.id); if (r.error) toast(r.error.message, true); else d.remove(); });
    d.appendChild(x);
  }
  const box = $('chatbox'); box.appendChild(d); box.scrollTop = box.scrollHeight;
}
async function openChat(id) {
  chatMatch = id;
  const mt = matches.find(x => x.id === id);
  $('chat-title').textContent = mt ? mt.home_team + ' - ' + mt.away_team : 'Salon général';
  show('chat'); subscribe();
  await loadNames();
  let q = sb.from('messages').select('*').order('created_at', { ascending: false }).limit(60);
  q = id === null ? q.is('match_id', null) : q.eq('match_id', id);
  const { data, error } = await q;
  if (error) return toast(error.message, true);
  $('chatbox').replaceChildren(); data.reverse().forEach(drawMsg);
}
function subscribe() {
  if (subscribed) return; subscribed = true;
  watchMatches();
  sb.channel('msgs').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, async p => {
    const m = p.new;
    if (m.match_id !== chatMatch || document.querySelector('[data-view=chat]').hidden || document.querySelector('[data-id="' + m.id + '"]')) return;
    if (!names[m.user_id]) await loadNames();
    drawMsg(m);
  }).subscribe();
}
async function sendMsg() {
  const body = $('chat-in').value.trim(); if (!body) return;
  const { data, error } = await sb.from('messages').insert({ user_id: me.id, match_id: chatMatch, body }).select().single();
  if (error) return toast(error.message, true);
  $('chat-in').value = ''; names[me.id] = prof.pseudo;
  if (!document.querySelector('[data-id="' + data.id + '"]')) drawMsg(data);
}
$('chat-send').addEventListener('click', sendMsg);
$('chat-in').addEventListener('keydown', e => { if (e.key === 'Enter') sendMsg(); });

/* ---------- Admin ---------- */
async function renderAdmin() {
  if (!isAdmin()) return home();
  const [s, u] = await Promise.all([sb.rpc('admin_stats'), sb.from('profiles').select('id,pseudo,role,status').order('created_at', { ascending: false })]);
  if (s.error) return toast(s.error.message, true);
  const st = $('stats'); st.replaceChildren();
  [['users', 'Membres'], ['pending', 'En attente'], ['approved', 'Validés'], ['predictions', 'Pronostics'], ['messages', 'Messages']].forEach(([k, l]) => {
    const d = el('div', 'stat'); d.appendChild(el('b', '', String(s.data[k]))); d.appendChild(el('span', 'who', l)); st.appendChild(d);
  });
  const box = $('users'); box.replaceChildren();
  const LAB = { pending: 'en attente', approved: 'validé', rejected: 'refusé' };
  (u.data || []).forEach(x => {
    const l = el('div', 'line');
    l.appendChild(el('span', '', x.pseudo + ' · ' + LAB[x.status] + (x.role === 'admin' ? ' · admin' : '')));
    if (x.role !== 'admin') {
      const act = el('div');
      [['approved', 'Valider', 'btn gold'], ['rejected', 'Refuser', 'btn ghost']].forEach(([v, t, c]) => {
        if (x.status === v) return;
        const b = el('button', c, t); b.type = 'button'; b.style.marginLeft = '.4rem';
        b.addEventListener('click', async () => { const r = await sb.rpc('admin_set_status', { target: x.id, new_status: v }); if (r.error) return toast(r.error.message, true); renderAdmin(); });
        act.appendChild(b);
      });
      l.appendChild(act);
    }
    box.appendChild(l);
  });
}

/* ---------- Connexion ---------- */
function setMode(s) {
  signup = s;
  $('a-title').textContent = s ? 'Créer un compte' : 'Connexion';
  $('a-go').textContent = s ? 'S’inscrire' : 'Se connecter';
  $('a-switch').textContent = s ? 'J’ai déjà un compte' : 'Créer un compte';
  $('a-pseudo-box').hidden = !s;
}
$('a-switch').addEventListener('click', () => setMode(!signup));
$('a-form').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('a-mail').value.trim(), password = $('a-pass').value;
  if (signup) {
    const pseudo = $('a-pseudo').value.trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(pseudo)) return toast('Pseudo : 3 à 20 lettres, chiffres ou _.', true);
    if (password.length < 8) return toast('Mot de passe : 8 caractères minimum.', true);
    const { data, error } = await sb.auth.signUp({ email, password, options: { data: { pseudo } } });
    if (error) return toast(error.message, true);
    if (!data.session) return toast('Compte créé. Confirme ton e-mail puis connecte-toi.');
  } else {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return toast('E-mail ou mot de passe incorrect.', true);
  }
  await loadProfile(); await loadNames(); home();
});
$('pend-reload').addEventListener('click', async () => { await loadProfile(); home(); });

/* ---------- Navigation et menu ---------- */
$('n-m').addEventListener('click', () => show('matches'));
$('n-c').addEventListener('click', () => openChat(null));
$('n-b').addEventListener('click', () => show('board'));
$('n-adm').addEventListener('click', () => show('admin'));
$('n-in').addEventListener('click', () => { setMode(false); show('auth'); });
$('n-out').addEventListener('click', async () => { await sb.auth.signOut(); await loadProfile(); home(); });
function menu(open) {
  document.body.classList.toggle('menu-open', open);
  $('burger').setAttribute('aria-expanded', String(open));
  $('burger').setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
}
$('burger').addEventListener('click', () => menu(!document.body.classList.contains('menu-open')));
$('scrim').addEventListener('click', () => menu(false));
document.addEventListener('keydown', e => { if (e.key === 'Escape') menu(false); });
$('drawer').addEventListener('click', e => { if (e.target.closest('button, a')) menu(false); });

loadProfile().then(async () => { if (me) await loadNames(); home(); });

/* ---------- Scores mis à jour automatiquement ---------- */
function scoreText(x) { return x.home_score != null ? x.home_score + ' - ' + x.away_score : 'vs'; }
function whenText(x) { return (STATE[x.status] ? STATE[x.status] + ' · ' : '') + fmt(x.utc_date); }
function watchMatches() {
  sb.channel('matches-live').on('postgres_changes', { event: '*', schema: 'public', table: 'matches' }, p => {
    const x = p.new; if (!x || !x.id) return;
    const i = matches.findIndex(m => m.id === x.id);
    if (i >= 0) matches[i] = x; else matches.push(x);
    const c = cards[x.id];
    if (c) { c.sc.textContent = scoreText(x); c.wh.textContent = whenText(x); }
    else if (!document.querySelector('[data-view=matches]').hidden && !(document.activeElement && document.activeElement.closest('#m-list'))) loadMatches();
  }).subscribe();
}
