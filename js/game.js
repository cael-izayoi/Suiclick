/* Скрипт 1: данные и логика игры. С DOM не работает, только считает. */

const SAVE_KEY = "quiet-observatory-blue-v2";

// Улучшения (названия и описания лежат в index.html, здесь только числа).
// kind: click и auto дают доход, crit, star и echo меняют крит, звёзды и пассивку.
const ITEMS = [
  { id: "scoop",  kind: "click", power: 1,    base: 20,     growth: 1.5 },
  { id: "net",    kind: "auto",  power: 1,    base: 15,     growth: 1.15 },
  { id: "lens",   kind: "auto",  power: 8,    base: 120,    growth: 1.15 },
  { id: "dome",   kind: "auto",  power: 47,   base: 1100,   growth: 1.15 },
  { id: "probe",  kind: "auto",  power: 260,  base: 12000,  growth: 1.15 },
  { id: "sphere", kind: "auto",  power: 1400, base: 130000, growth: 1.15 },
  { id: "luck",   kind: "crit",  base: 200,  growth: 1.6 },
  { id: "beacon", kind: "star",  base: 500,  growth: 1.7 },
  { id: "facet",  kind: "crit",  base: 1500, growth: 1.8 },
  { id: "echo",   kind: "echo",  base: 5000, growth: 1.9 }
];

// Созвездия: постоянные бонусы за звёздный свет (cost — цена в свете).
const STARS = [
  { id: "lyra",       cost: 2 },   // +50% пыли за клик
  { id: "orion",      cost: 4 },   // +25% к пассивному доходу
  { id: "cassiopeia", cost: 6 },   // +5% к шансу крита
  { id: "cygnus",     cost: 9 },   // паузы между звёздами короче на 30%
  { id: "taurus",     cost: 12 },  // сила крита +2
  { id: "draco",      cost: 16 }   // звёзды дают вдвое больше пыли
];

// Достижения: условие и награда (пыль или свет).
const ACHIEVEMENTS = [
  { id: "first",   test: s => s.clicks >= 1,               reward: { dust: 25 } },
  { id: "hundred", test: s => s.clicks >= 100,             reward: { dust: 500 } },
  { id: "lucky",   test: s => s.crits >= 10,               reward: { light: 1 } },
  { id: "catcher", test: s => s.stars >= 3,                reward: { light: 2 } },
  { id: "hoarder", test: s => s.total >= 10000,            reward: { dust: 2000 } },
  { id: "builder", test: (s, g) => g.bought() >= 25,       reward: { light: 2 } },
  { id: "mapper",  test: (s, g) => g.constellations() >= 3, reward: { dust: 25000 } },
  { id: "million", test: s => s.total >= 1000000,          reward: { light: 5 } },
  { id: "autoclicker", test: (s, g) => g.fastClicks, reward: { light: 1 } }
];

const Game = {
  state: null,
  starTimer: 0,
  onStar: null,

  fresh() {
    return { dust: 0, total: 0, clicks: 0, crits: 0, stars: 0, light: 0,
             time: 0, owned: {}, cons: {}, ach: {}, archive: {} };
  },

  init() {
    this.state = this.fresh();
    this.clickTimes = [];
    this.fastClicks = false;
    this.starTimer = 8 + Math.random() * 6;
  },

  count(id) { return this.state.owned[id] || 0; },
  has(id) { return !!this.state.cons[id]; },
  bought() { return Object.values(this.state.owned).reduce((a, b) => a + b, 0); },
  constellations() { return Object.keys(this.state.cons).length; },

  // любая добавленная пыль идёт и в кошелёк, и в «всего собрано»
  gain(n) { this.state.dust += n; this.state.total += n; },

  // ---- характеристики (улучшения и созвездия влияют на всё сразу) ----
  perClick() {
    const mult = this.has("lyra") ? 1.5 : 1;
    return Math.round((1 + this.count("scoop")) * mult);
  },

  perSecond() {
    const base = ITEMS
      .filter(i => i.kind === "auto")
      .reduce((sum, i) => sum + this.count(i.id) * i.power, 0);
    const mult = (1 + 0.05 * this.count("echo")) * (this.has("orion") ? 1.25 : 1);
    return base * mult;
  },

  critChance() {
    const c = 0.05 + 0.01 * this.count("luck") + (this.has("cassiopeia") ? 0.05 : 0);
    return Math.min(0.6, c);
  },

  critMult() {
    return 5 + 0.5 * this.count("facet") + (this.has("taurus") ? 2 : 0);
  },

  rollStarTimer() {
    let factor = Math.pow(0.94, this.count("beacon"));
    if (this.has("cygnus")) factor *= 0.7;
    return (18 + Math.random() * 17) * Math.max(0.2, factor);
  },

  // ---- действия ----
  click(now = performance.now()) {
    if (!this.state.ach.autoclicker) {
      this.clickTimes.push(now);
      while (this.clickTimes.length && this.clickTimes[0] <= now - 5000) this.clickTimes.shift();
      if (this.clickTimes.length > 150) this.fastClicks = true;
    }
    const crit = Math.random() < this.critChance();
    const amount = Math.round(this.perClick() * (crit ? this.critMult() : 1));
    this.gain(amount);
    this.state.clicks++;
    if (crit) this.state.crits++;
    return { amount: amount, crit: crit };
  },

  catchStar() {
    const base = Math.max(100, 20 * this.perSecond() + 20 * this.perClick());
    const dust = Math.round(base * (this.has("draco") ? 2 : 1));
    this.gain(dust);
    this.state.light += 1;
    this.state.stars++;
    return { dust: dust };
  },

  // цена n штук подряд (геометрическая прогрессия)
  priceFor(item, n) {
    const g = item.growth;
    return Math.floor(item.base * Math.pow(g, this.count(item.id)) * (Math.pow(g, n) - 1) / (g - 1));
  },

  maxAffordable(item) {
    let n = 0;
    while (n < 500 && this.priceFor(item, n + 1) <= this.state.dust) n++;
    return n;
  },

  // mode: 1, 10 или "max"
  buy(id, mode) {
    const item = ITEMS.find(i => i.id === id);
    const qty = mode === "max" ? this.maxAffordable(item) : mode;
    if (qty < 1) return false;
    const price = this.priceFor(item, qty);
    if (this.state.dust < price) return false;
    this.state.dust -= price;
    this.state.owned[id] = this.count(id) + qty;
    return true;
  },

  buyConstellation(id) {
    const c = STARS.find(x => x.id === id);
    if (this.has(id) || this.state.light < c.cost) return false;
    this.state.light -= c.cost;
    this.state.cons[id] = true;
    return true;
  },

  unlockArchive(entry) {
    if (!entry || entry.price <= 0 || this.state.archive[entry.id] || this.state.dust < entry.price) return false;
    this.state.dust -= entry.price;
    this.state.archive[entry.id] = true;
    return true;
  },

  checkAchievements() {
    const fresh = [];
    ACHIEVEMENTS.forEach(a => {
      if (this.state.ach[a.id] || !a.test(this.state, this)) return;
      this.state.ach[a.id] = true;
      if (a.reward.dust) this.gain(a.reward.dust);
      if (a.reward.light) this.state.light += a.reward.light;
      fresh.push(a);
    });
    return fresh;
  },

  tick(seconds) {
    this.state.time += seconds;
    this.gain(this.perSecond() * seconds);
    this.starTimer -= seconds;
    if (this.starTimer <= 0) {
      this.starTimer = this.rollStarTimer();
      if (this.onStar) this.onStar();
    }
  },

  reset() {
    this.init();
  }
};

Game.init();
