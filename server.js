const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const root = __dirname;
const dbPath = process.env.SUICLICK_DB || path.join(root, 'data', 'suiclick.sqlite');
fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
const db = new DatabaseSync(dbPath);
db.exec(`PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS progress (id INTEGER PRIMARY KEY CHECK (id=1), revision INTEGER NOT NULL, state TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS archive (id TEXT PRIMARY KEY, branch TEXT NOT NULL, title TEXT NOT NULL, price INTEGER NOT NULL, body TEXT NOT NULL, url TEXT NOT NULL, position INTEGER NOT NULL);`);
const entries = require('./archive.json');
const insert = db.prepare('INSERT INTO archive VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET branch=excluded.branch,title=excluded.title,price=excluded.price,body=excluded.body,url=excluded.url,position=excluded.position');
db.exec('BEGIN');
try { entries.forEach((e, i) => insert.run(e.id, e.branch, e.title, e.price, e.body, e.url, i)); db.exec('COMMIT'); }
catch (error) { db.exec('ROLLBACK'); throw error; }

const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/index.html': ['index.html', 'text/html; charset=utf-8'], '/css/style.css': ['css/style.css', 'text/css; charset=utf-8'], '/js/game.js': ['js/game.js', 'text/javascript; charset=utf-8'], '/js/archive.js': ['js/archive.js', 'text/javascript; charset=utf-8'], '/js/ui.js': ['js/ui.js', 'text/javascript; charset=utf-8'], '/files/small_sui.png': ['files/small_sui.png', 'image/png'], '/files/Blue lobster meme.mp3': ['files/Blue lobster meme.mp3', 'audio/mpeg'] };
function json(res, status, data) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); }
function validState(s) {
  return s && typeof s === 'object' && !Array.isArray(s) &&
    ['dust','total','clicks','crits','stars','light','time'].every(k => typeof s[k] === 'number' && Number.isFinite(s[k]) && s[k] >= 0 && s[k] <= 1e100) &&
    ['owned','cons','ach','archive'].every(k => s[k] && typeof s[k] === 'object' && !Array.isArray(s[k]) && Object.keys(s[k]).length < 1000 && Object.entries(s[k]).every(([key,v]) => /^[a-z0-9-]+$/.test(key) && (k === 'owned' ? Number.isSafeInteger(v) && v >= 0 && v <= 10000 : v === true)));
}
const server = http.createServer(async (req, res) => {
  try {
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) return json(res, 403, { error: 'Недопустимый адрес' });
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Недопустимый источник запроса' });
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    if (req.method === 'GET' && url.pathname === '/api/archive') return json(res, 200, db.prepare('SELECT id,branch,title,price,body,url FROM archive ORDER BY position').all());
    if (req.method === 'GET' && url.pathname === '/api/progress') {
      const row = db.prepare('SELECT revision,state FROM progress WHERE id=1').get();
      return json(res, 200, row ? { revision: row.revision, state: JSON.parse(row.state) } : { revision: 0, state: null });
    }
    if (req.method === 'PUT' && url.pathname === '/api/progress') {
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) return json(res, 415, { error: 'Требуется JSON' });
      let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 100000) return json(res, 413, { error: 'Сохранение слишком велико' }); }
      let input; try { input = JSON.parse(body); } catch { return json(res, 400, { error: 'Некорректный JSON' }); }
      if (!Number.isSafeInteger(input.revision) || input.revision < 0 || !validState(input.state)) return json(res, 400, { error: 'Некорректное сохранение' });
      const revision = input.revision + 1;
      const result = input.revision === 0
        ? db.prepare('INSERT INTO progress VALUES(1,?,?) ON CONFLICT(id) DO NOTHING').run(revision, JSON.stringify(input.state))
        : db.prepare('UPDATE progress SET revision=?,state=? WHERE id=1 AND revision=?').run(revision, JSON.stringify(input.state), input.revision);
      if (!result.changes) return json(res, 409, { error: 'Сохранение изменено в другой вкладке. Скачайте копию и перезагрузите страницу.' });
      return json(res, 200, { revision });
    }
    if (req.method === 'GET' && files[pathname]) {
      const [filename, type] = files[pathname];
      const stream = fs.createReadStream(path.join(root, filename));
      stream.on('error', () => { if (!res.headersSent) json(res, 404, { error: 'Файл недоступен' }); else res.destroy(); });
      stream.on('open', () => { res.writeHead(200, { 'Content-Type': type }); stream.pipe(res); });
      return;
    }
    return json(res, 404, { error: 'Не найдено' });
  } catch (error) { console.error(error); if (!res.headersSent) json(res, 500, { error: 'Ошибка сервера' }); else res.destroy(); }
});
const port = Number(process.env.PORT || 3000);
server.listen(port, '127.0.0.1', () => console.log(`Тихая обсерватория: http://127.0.0.1:${server.address().port}`));
