/* Скрипт 2: интерфейс. Берёт карточки из index.html, вешает события,
   запускает падающие звёзды, пасхалку и игровой цикл. */

// файлы пасхалки (картинка прописана в index.html)
const EGG_SOUND = "files/Blue lobster meme.mp3";

const el = {
  count: document.getElementById("count"),
  rate: document.getElementById("rate"),
  light: document.getElementById("light"),
  collect: document.getElementById("collect"),
  toasts: document.getElementById("toasts"),
  reset: document.getElementById("reset")
};

let mode = 1; // режим покупки: 1, 10 или "max"

function fmt(n) { return Math.floor(n).toString(); }

function fmtDec(n) {
  return String(Math.round(n * 10) / 10).replace(".", ",");
}

function fmtTime(sec) {
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = n => String(n).padStart(2, "0");
  return h > 0 ? h + " ч " + pad(m) + " мин " + pad(s) + " с"
               : m + " мин " + pad(s) + " с";
}

// ---------- карточки уже лежат в HTML, находим их по data-id ----------
function bindCards(listId) {
  const rows = {};
  document.querySelectorAll("#" + listId + " .card").forEach(card => {
    rows[card.dataset.id] = {
      item: card.querySelector(".item"),
      name: card.querySelector(".name"),
      cost: card.querySelector(".cost"),
      owned: card.querySelector(".owned")
    };
  });
  return rows;
}

const shopRows = bindCards("shop");
const starRows = bindCards("stars");
const achRows = bindCards("ach");
let revision = 0;
let saving = false;
let saveAgain = false;
let saveBlocked = false;
let ready = false;
let mayImport = false;
const recoveryKey = 'suiclick-recovery-' + Date.now() + '-' + Math.random().toString(36).slice(2);
const saveStatus = document.getElementById("save-status");
const recoveryButton = document.getElementById('export-recovery');
function recoveryKeys() { return Object.keys(localStorage).filter(key => key.startsWith('suiclick-recovery-')).sort().reverse(); }
function backupProgress() { try { localStorage.setItem(recoveryKey, JSON.stringify(Game.state)); recoveryButton.hidden = false; } catch (_) {} }

async function saveProgress() {
  if (!ready || saveBlocked) return;
  if (saving) { saveAgain = true; return; }
  saving = true;
  const state = JSON.stringify(Game.state);
  try {
    const response = await fetch('/api/progress', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, state: JSON.parse(state) }) });
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 409 || response.status === 400) { saveBlocked = true; document.getElementById('game').inert = true; }
      throw new Error(result.error || 'Ошибка сохранения');
    }
    revision = result.revision;
    saveStatus.textContent = 'Прогресс сохранён в SQLite.';
  } catch (error) {
    backupProgress();
    saveStatus.textContent = `Не удалось сохранить: ${error.message}. Резервная копия — в этом браузере, если доступна.`;
  } finally { saving = false; if (saveAgain && !saveBlocked) { saveAgain = false; saveProgress(); } }
}

async function startGame() {
  try {
    const [progressResponse, archiveResponse] = await Promise.all([fetch('/api/progress'), fetch('/api/archive')]);
    if (!progressResponse.ok || !archiveResponse.ok) throw new Error('сервер не ответил');
    const progress = await progressResponse.json();
    revision = progress.revision;
    mayImport = !progress.state || (progress.state.total === 0 && progress.state.clicks === 0 && Object.keys(progress.state.owned).length === 0 && Object.keys(progress.state.archive).length === 0);
    if (progress.state) Game.state = Object.assign(Game.fresh(), progress.state);
    showArchive(await archiveResponse.json());
    Game.starTimer = Game.rollStarTimer();
    ready = true;
    document.getElementById('game').inert = false;
    saveStatus.textContent = 'Прогресс сохраняется в SQLite.';
    try { recoveryButton.hidden = recoveryKeys().length === 0; } catch (_) {}
    render();
  } catch (error) { saveStatus.textContent = `Игра не запущена: ${error.message}. Запустите сервер и обновите страницу.`; }
}

function canImport() {
  return mayImport && Game.state.total === 0 && Game.state.clicks === 0 && Object.keys(Game.state.owned).length === 0 && Object.keys(Game.state.archive).length === 0;
}
document.getElementById('import-save').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file || !ready || saveBlocked) return;
  if (!canImport()) { alert('На сервере уже есть игровой прогресс. Импорт остановлен, чтобы не перезаписать его.'); event.target.value = ''; return; }
  try {
    const old = JSON.parse(await file.text());
    if (!old || typeof old !== 'object' || Array.isArray(old) || !['dust','total','clicks','crits','stars','light','time'].every(k => typeof old[k] === 'number' && Number.isFinite(old[k]) && old[k] >= 0) || !['owned','cons','ach'].every(k => old[k] && typeof old[k] === 'object' && !Array.isArray(old[k]))) throw new Error('invalid');
    const imported = Object.assign(Game.fresh(), old);
    if (!confirm('Импортировать старое сохранение в пустую базу? Исходный файл останется без изменений.')) return;
    if (saving) { alert('Дождитесь завершения сохранения и попробуйте снова.'); return; }
    if (!canImport()) { alert('Во время импорта появился игровой прогресс. Импорт отменён.'); return; }
    saving = true;
    document.getElementById('game').inert = true;
    try {
      const response = await fetch('/api/progress', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision, state: imported }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Ошибка импорта');
      revision = result.revision; Game.state = imported; mayImport = false;
      saveStatus.textContent = 'Старый прогресс импортирован в SQLite.';
      render();
    } finally { saving = false; document.getElementById('game').inert = saveBlocked; }
  } catch (error) { alert('Импорт не выполнен: ' + error.message); }
  event.target.value = '';
});
function downloadSave(text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = 'suiclick-save.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
document.getElementById('export-save').addEventListener('click', () => {
  if (ready) downloadSave(JSON.stringify(Game.state, null, 2));
});
recoveryButton.addEventListener('click', () => { const key = recoveryKeys()[0]; if (key) downloadSave(localStorage.getItem(key)); });

ITEMS.forEach(item => {
  shopRows[item.id].item.addEventListener("click", () => {
    if (Game.buy(item.id, mode)) render();
  });
});

STARS.forEach(c => {
  starRows[c.id].item.addEventListener("click", () => {
    if (Game.buyConstellation(c.id)) render();
  });
});

const STAT_GETTERS = {
  total:      () => fmt(Game.state.total),
  clicks:     () => fmt(Game.state.clicks),
  crits:      () => fmt(Game.state.crits),
  bought:     () => fmt(Game.bought()),
  stars:      () => fmt(Game.state.stars),
  time:       () => fmtTime(Game.state.time),
  critChance: () => fmtDec(Game.critChance() * 100) + "%",
  critMult:   () => "×" + fmtDec(Game.critMult())
};
const statCells = document.querySelectorAll("[data-stat]");

// ---------- вкладки (nav в шапке) и режим покупки ----------
const tabs = document.querySelectorAll(".tab");
tabs.forEach(tab => tab.addEventListener("click", () => {
  tabs.forEach(t => {
    const active = t === tab;
    t.classList.toggle("active", active);
    if (active) t.setAttribute("aria-current", "true"); else t.removeAttribute("aria-current");
    document.getElementById("view-" + t.dataset.tab).hidden = !active;
  });
  render();
}));

const modeButtons = document.querySelectorAll(".mode");
modeButtons.forEach(btn => btn.addEventListener("click", () => {
  mode = btn.dataset.mode === "max" ? "max" : Number(btn.dataset.mode);
  modeButtons.forEach(b => b.classList.toggle("active", b === btn));
  render();
}));

// ---------- отрисовка ----------
function render() {
  const s = Game.state;
  const text = fmt(s.dust);
  el.count.textContent = text;
  el.count.classList.toggle("long", text.length > 7);
  el.count.classList.toggle("xlong", text.length > 10);
  el.rate.textContent = fmtDec(Game.perSecond());
  el.light.textContent = s.light;

  ITEMS.forEach(item => {
    const row = shopRows[item.id];
    const qty = mode === "max" ? Math.max(1, Game.maxAffordable(item)) : mode;
    const price = Game.priceFor(item, qty);
    row.cost.textContent = (qty > 1 ? "×" + qty + " · " : "") + fmt(price);
    row.owned.textContent = "Есть: " + Game.count(item.id);
    row.item.disabled = s.dust < price;
  });

  STARS.forEach(c => {
    const row = starRows[c.id];
    const owned = Game.has(c.id);
    row.cost.textContent = owned ? "открыто" : c.cost + " ед. света";
    row.owned.textContent = owned ? "навсегда" : "";
    row.item.disabled = owned || s.light < c.cost;
    row.item.classList.toggle("done", owned);
  });

  ACHIEVEMENTS.forEach(a => {
    const done = !!s.ach[a.id];
    if (a.id === 'autoclicker') achRows[a.id].item.closest('.card').hidden = !done;
    achRows[a.id].item.classList.toggle("done", done);
    achRows[a.id].owned.textContent = done ? "получено" : "закрыто";
  });

  archiveRows.forEach(({ entry, button, content }) => {
    const opened = entry.price === 0 || !!s.archive[entry.id];
    button.hidden = opened;
    content.hidden = !opened;
    button.disabled = s.dust < entry.price;
  });

  statCells.forEach(cell => { cell.textContent = STAT_GETTERS[cell.dataset.stat](); });
  document.title = text + " · Тихая обсерватория";
}

// ---------- всплывающие числа и уведомления ----------
function floatText(text, x, y, cls) {
  const span = document.createElement("span");
  span.className = "gain" + (cls ? " " + cls : "");
  span.textContent = text;
  span.style.left = x + "px";
  span.style.top = (y - 20) + "px";
  document.body.appendChild(span);
  span.addEventListener("animationend", () => span.remove());
}

function pointOf(e, node) {
  // у клика с клавиатуры координаты нулевые — берём центр элемента
  if (e.clientX || e.clientY) return { x: e.clientX, y: e.clientY };
  const r = node.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function showToast(a) {
  const row = achRows[a.id];
  const div = document.createElement("div");
  div.className = "toast";
  div.textContent = "Достижение: " + row.name.textContent + " (" + row.cost.textContent + ")";
  el.toasts.appendChild(div);
  div.addEventListener("animationend", () => div.remove());
}

// ---------- клик по кнопке ----------
let clickFrame = null;
let clickGain = 0;
let clickCrit = false;
let clickPoint;
el.collect.addEventListener("click", e => {
  const r = Game.click(e.timeStamp);
  const unlocked = Game.checkAchievements();
  unlocked.forEach(showToast);
  if (unlocked.some(a => a.id === 'autoclicker')) saveProgress();
  clickGain += r.amount;
  clickCrit ||= r.crit;
  clickPoint = pointOf(e, el.collect);
  if (clickFrame === null) clickFrame = requestAnimationFrame(() => {
    floatText("+" + fmt(clickGain) + (clickCrit ? " · крит" : ""), clickPoint.x, clickPoint.y, clickCrit ? "crit" : "");
    clickGain = 0;
    clickCrit = false;
    clickFrame = null;
    render();
  });
});

// ---------- падающая звезда ----------
function spawnStar() {
  if (document.hidden) return;
  const star = document.createElement("button");
  star.className = "star";
  star.type = "button";
  star.setAttribute("aria-label", "Падающая звезда");
  star.style.left = (40 + Math.random() * 60) + "vw";
  document.body.appendChild(star);

  const flight = star.animate(
    [{ transform: "translate(0, -8vh)" }, { transform: "translate(-50vh, 112vh)" }],
    { duration: 7000, easing: "linear" }
  );
  flight.onfinish = () => star.remove();

  star.addEventListener("click", e => {
    const r = Game.catchStar();
    const pt = pointOf(e, star);
    floatText("+" + fmt(r.dust) + " пыли · +1 света", pt.x, pt.y, "crit");
    star.remove();
    render();
  });
}
Game.onStar = spawnStar;

el.reset.addEventListener("click", () => {
  if (!ready || saveBlocked) return;
  if (confirm("Сбросить весь прогресс?")) {
    Game.reset();
    render();
    saveProgress();
  }
});

// ---------- пасхалка: ↑ ↑ ↓ ↓ ← → ← → B A ----------
const KONAMI = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown",
                "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight",
                "KeyB", "KeyA"];
const secret = document.getElementById("secret");
let konamiPos = 0;

// звук 5 секунд, картинка просто на весь экран
const sound = new Audio(encodeURI(EGG_SOUND));
sound.preload = "auto";

function runEgg() {
  Game.gain(1000000);
  render();
  secret.hidden = false;
  try {
    sound.currentTime = 0;
    const p = sound.play();
    if (p && p.catch) p.catch(() => {});
  } catch (e) {}
  setTimeout(() => {
    sound.pause();
    sound.currentTime = 0;
    secret.hidden = true;
  }, 5000);
}

window.addEventListener("keydown", e => {
  if (!ready || saveBlocked || !secret.hidden) return;
  if (e.code === KONAMI[konamiPos]) {
    konamiPos++;
    if (konamiPos === KONAMI.length) {
      konamiPos = 0;
      runEgg();
    }
  } else {
    konamiPos = e.code === KONAMI[0] ? 1 : 0;
  }
});

// ---------- игровой цикл: 10 раз в секунду ----------
let last = performance.now();
setInterval(() => {
  if (!ready || saveBlocked) { last = performance.now(); return; }
  const now = performance.now();
  Game.tick((now - last) / 1000);
  last = now;
  Game.checkAchievements().forEach(showToast);
  render();
}, 100);

setInterval(saveProgress, 5000);
window.addEventListener('beforeunload', () => {
  if (ready) backupProgress();
});
startGame();
