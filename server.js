/* Récupère les matchs sur football-data.org et les range dans Supabase. */
const http = require('http');
const FD_KEY = process.env.FOOTBALL_DATA_KEY || '';
const SB = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SB_SECRET = process.env.SUPABASE_SECRET_KEY || '';
const SECRET = process.env.SYNC_SECRET || '';
const COMPS = process.env.COMPETITIONS || 'FL1,CL,PL,PD,SA,BL1';
const PORT = process.env.PORT || 3000;
let running = false;

async function sync() {
  if (!FD_KEY || !SB || !SB_SECRET) throw new Error('Variables d’environnement manquantes.');
  const d = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const r = await fetch(`https://api.football-data.org/v4/matches?dateFrom=${d(-2)}&dateTo=${d(7)}&competitions=${COMPS}`, { headers: { 'X-Auth-Token': FD_KEY } });
  if (!r.ok) throw new Error('football-data ' + r.status);
  const { matches = [] } = await r.json();
  const rows = matches.map(m => ({
    id: m.id, competition: m.competition.name,
    home_team: (m.homeTeam.shortName || m.homeTeam.name || '?'), away_team: (m.awayTeam.shortName || m.awayTeam.name || '?'),
    home_crest: m.homeTeam.crest || null, away_crest: m.awayTeam.crest || null,
    utc_date: m.utcDate, status: m.status,
    home_score: m.score && m.score.fullTime ? m.score.fullTime.home : null,
    away_score: m.score && m.score.fullTime ? m.score.fullTime.away : null,
    updated_at: new Date().toISOString()
  }));
  if (!rows.length) return 0;
  const u = await fetch(`${SB}/rest/v1/matches?on_conflict=id`, {
    method: 'POST',
    headers: { apikey: SB_SECRET, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(rows)
  });
  if (!u.ok) throw new Error('supabase ' + u.status + ' ' + (await u.text()).slice(0, 200));
  return rows.length;
}
async function safeSync() {
  if (running) return { skipped: true };
  running = true;
  try { const n = await sync(); console.log('Sync ok :', n, 'matchs'); return { ok: true, matches: n }; }
  catch (e) { console.log('Sync erreur :', e.message); return { ok: false, error: e.message }; }
  finally { running = false; }
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (u.pathname === '/sync') {
    if (!SECRET || u.searchParams.get('key') !== SECRET) { res.writeHead(403); return res.end('{"error":"Refusé"}'); }
    return res.end(JSON.stringify(await safeSync()));
  }
  res.end('{"service":"tribune-sync","ok":true}');
}).listen(PORT, () => {
  console.log('Serveur prêt sur le port ' + PORT);
  safeSync(); setInterval(safeSync, 10 * 60 * 1000);
});
