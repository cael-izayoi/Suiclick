const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { spawn } = require('node:child_process');
const os = require('node:os');

test('архив списывает пыль один раз и сохраняет старый прогресс', () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8') + ';globalThis.game = Game;', context);
  const game = context.game;
  game.state = Object.assign(game.fresh(), { dust: 100, owned: { net: 2 } });
  assert.equal(game.unlockArchive({ id: 'event', price: 60 }), true);
  assert.equal(game.state.dust, 40);
  assert.equal(game.unlockArchive({ id: 'event', price: 60 }), false);
  assert.equal(game.unlockArchive({ id: 'other', price: 60 }), false);
  assert.equal(game.state.owned.net, 2);
});

test('секретная ачивка: строго больше 150 кликов за пять секунд', () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/game.js'), 'utf8') + ';globalThis.game = Game;', context);
  const game = context.game;
  for (let i = 0; i < 150; i++) game.click(i * 30);
  assert.equal(game.checkAchievements().some(a => a.id === 'autoclicker'), false);
  game.click(4999);
  assert.equal(game.checkAchievements().some(a => a.id === 'autoclicker'), true);
  assert.equal(game.state.ach.autoclicker, true);
  assert.equal(game.state.light, 1);
  assert.equal(game.checkAchievements().some(a => a.id === 'autoclicker'), false);
  game.reset();
  for (let i = 0; i < 150; i++) game.click(i);
  game.click(5000);
  assert.equal(game.checkAchievements().some(a => a.id === 'autoclicker'), false);
});

test('сервер хранит прогресс и отклоняет устаревшие версии', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'suiclick-test-'));
  const child = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: '0', SUICLICK_DB: path.join(dir, 'test.sqlite') }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => { child.kill(); });
  const output = await new Promise((resolve, reject) => { child.stdout.once('data', x => resolve(String(x))); child.once('error', reject); child.once('exit', code => reject(new Error(`server exited ${code}`))); });
  const base = output.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const get = async url => (await fetch(base + url)).json();
  const html = await (await fetch(base + '/')).text();
  for (const asset of html.matchAll(/(?:src|href)="((?:js|css|files)\/[^"?#]+)"/g)) {
    const response = await fetch(base + '/' + asset[1]);
    assert.equal(response.status, 200, asset[1]);
  }
  const archive = await get('/api/archive');
  assert.equal(archive[0].id, 'history-profile');
  assert.equal(archive[1].id, 'history-comet');
  assert.equal(archive.find(e => e.id === 'resource-spotify').url, 'https://open.spotify.com/artist/726WiFmWkohzodUxK3XjHX');
  assert.equal(archive.find(e => e.id === 'album-specter').branch, 'История и хронология');
  const prices = archive.filter(e => e.price > 0).map(e => e.price);
  assert.equal(prices[0], 1000);
  assert.equal(prices.at(-1), 223000);
  assert.ok(prices.every((price, i) => i === 0 || price > prices[i - 1]));
  assert.ok(archive.filter(e => e.branch === 'Внешние ресурсы').every(e => e.price === 0));
  assert.equal((await get('/api/progress')).state, null);
  const state = { dust: 42, total: 42, clicks: 1, crits: 0, stars: 0, light: 0, time: 0, owned: {}, cons: {}, ach: {}, archive: {} };
  const put = revision => fetch(base + '/api/progress', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, state }) });
  assert.equal((await put(0)).status, 200);
  assert.equal((await put(0)).status, 409);
  assert.equal((await get('/api/progress')).state.dust, 42);
  assert.equal((await fetch(base + '/api/progress', { method: 'PUT', headers: { 'Content-Type': 'application/json', Origin: 'https://example.com' }, body: '{}' })).status, 403);
});
