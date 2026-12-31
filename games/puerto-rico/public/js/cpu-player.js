/**
 * CPU：自分のビュー（全員の島・都市・品・お金、自分の判断の材料）だけを見て選ぶ
 * 役割は「自分の得 − ほかの人の得 ＋ 役割に乗ったお金」で選ぶ。入植者は、生産の組（農園と建物）・紫の建物・石切り場の順に価値の高いところへ
 * つよい（strong）は、役割・建物・積み込みを選ぶとき、候補ごとに局面の写しを最後まで試し打ちして選ぶ。写しの農園の山は、見えている札を除いた残りを混ぜ直して作る（本当の並びと、ゲームの乱数は使わない）
 * ゆらぎ（noise）で強さを変える。random は合法な手から無作為に選ぶ（測定用）。やさしい（easy）は、1手ごとに85% は random と同じに選び、残りの15% だけふつうの判断をする
 */

import { GOODS, GOOD_PRICE, buildingOf, BUILDINGS } from './data.js';
import { createGameView } from './game-view.js';
import { createRandom, hashSeed, shuffle } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export const LEVELS = {
    easy: { noise: 0.6, others: 0.7, randomRate: 0.85 },
    normal: { noise: 0.6, others: 0.7 },
    // search：試し打ちする判断の種類。samples：山の混ぜ方を変えて繰り返す回数。win：試し打ちで勝ったときの加点
    strong: { noise: 0, others: 0.7, search: ['role', 'build', 'ship'], samples: 2, win: 10 },
    random: { random: true }
};

// 画面で選ぶ強さ
export { CPU_LEVELS };

// 旧い強さの id（hard・expert・practice など）を今の id に読み替える（保存した設定や部屋の設定を読むときに通す）
export const normalizeLevel = createNormalizeLevel();

function viewRandom(view) {
    const s = `${view.seat}|${view.round}|${view.phase}|${view.eventSeq}`;
    return createRandom(hashSeed(s));
}

const pick = (list, random) => list[Math.floor(random() * list.length)];
const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);

// 紫の建物（入植者がいるとき）の値打ち
const VIOLET = {
    smallMarket: 1.4, hacienda: 0.8, constructionHut: 0.8, smallWarehouse: 1.2, hospice: 1.3, office: 1.3, largeMarket: 1.8, largeWarehouse: 1.5,
    factory: 2.4, university: 1.4, harbor: 2.6, wharf: 2.6, guildHall: 4, residence: 4, fortress: 4, customsHouse: 4, cityHall: 4
};

const capacity = key => buildingOf(key).capacity;

function production(p, good) {
    const fields = p.island.filter(t => t.type === good && t.occupied).length;
    if (good === 'corn') return fields;
    return Math.min(fields, sum(p.city.filter(c => buildingOf(c.key).good === good), c => c.colonists));
}

// 品の値打ち（売る・積む）
const goodValue = g => 1 + GOOD_PRICE[g] * 0.6;

// ---------- 役割 ----------

function roleGain(view, seat, key, isPicker) {
    const p = view.players[seat];
    switch (key) {
        case 'settler': return p.island.length < 12 ? (isPicker ? 1.6 : 1.0) : 0;
        case 'mayor': return Math.min(3, (view.shipColonists / view.players.length) + (isPicker ? 1 : 0)) * 0.7;
        case 'builder': {
            const best = Math.max(0, ...BUILDINGS.filter(b => view.buildings[b.key] > 0 && !p.city.some(c => c.key === b.key) && b.cost - (isPicker ? 1 : 0) - Math.min(b.column, p.island.filter(t => t.type === 'quarry' && t.occupied).length) <= p.money).map(b => b.vp));
            return best ? best * 0.9 + (isPicker ? 0.8 : 0) : 0;
        }
        case 'craftsman': return sum(GOODS, g => production(p, g) * goodValue(g) * 0.5) + (isPicker && GOODS.some(g => production(p, g) > 0) ? 1 : 0);
        case 'trader': {
            const sellable = GOODS.filter(g => p.goods[g] > 0 && !view.tradingHouse.includes(g));
            if (!sellable.length || view.tradingHouse.length >= 4) return 0;
            return Math.max(...sellable.map(g => GOOD_PRICE[g])) * 0.6 + (isPicker ? 0.6 : 0);
        }
        case 'captain': {
            const goods = sum(GOODS, g => p.goods[g]);
            return Math.min(goods, 6) * 0.8 + (isPicker && goods ? 1 : 0);
        }
        case 'prospector': return isPicker ? 0.6 : 0;
        default: return 0;
    }
}

// 役割の値打ち：自分の得 − ほかの人の得 ＋ 役割に乗ったお金
function roleScore(view, r, weight) {
    const others = view.players.filter(p => p.id !== view.seat);
    const theirs = sum(others, o => roleGain(view, o.id, r.key, false)) / Math.max(1, others.length);
    return roleGain(view, view.seat, r.key, true) - theirs * weight + r.money * 0.6;
}

function chooseRole(view, cfg, random) {
    const free = view.roles.filter(r => r.taken === null);
    let best = null;
    for (const r of free) {
        const score = roleScore(view, r, cfg.others) + (random() - 0.5) * cfg.noise * 2;
        if (!best || score > best.score) best = { id: r.id, score };
    }
    return { type: 'role', role: best.id };
}

// ---------- 開拓者 ----------

function chooseSettle(view, d, cfg, random) {
    const p = view.players[view.seat];
    if (d.canHacienda && p.island.length < 11) return { type: 'hacienda' };
    if (p.island.length >= 12) return { type: 'settle', take: null };
    const buildingSlots = g => sum(p.city.filter(c => buildingOf(c.key).good === g), c => capacity(c.key)) - p.island.filter(t => t.type === g).length;
    const value = type => {
        if (type === 'quarry') return 1.5 + (view.round < 8 ? 0.8 : 0);
        if (type === 'corn') return 1.4;
        return 0.6 + GOOD_PRICE[type] * 0.35 + (buildingSlots(type) > 0 ? 1.5 : 0);
    };
    const choices = view.faceUp.map((t, i) => ({ take: i, v: value(t) }));
    if (d.canQuarry) choices.push({ take: 'quarry', v: value('quarry') });
    if (!choices.length) return { type: 'settle', take: null };
    choices.forEach(c => { c.v += (random() - 0.5) * cfg.noise; });
    return { type: 'settle', take: choices.sort((a, b) => b.v - a.v)[0].take };
}

// ---------- 市長 ----------

// 置き場の候補に値打ちを付け、高い順に入植者を置く（生産の組は農園と建物を 2 人で 1 組）
// random を渡さないとき（画面の「おまかせ」など）も、決まった乱数を使う
export function arrangeColonists(p, total, noise = 0, random = createRandom(total)) {
    const island = p.island.map(() => false);
    const city = p.city.map(() => 0);
    let left = total;
    const units = [];
    for (const g of GOODS) {
        if (g === 'corn') continue;
        const fields = p.island.map((t, i) => (t.type === g ? i : -1)).filter(i => i >= 0);
        const seats = p.city.flatMap((c, i) => (buildingOf(c.key).good === g ? Array(capacity(c.key)).fill(i) : []));
        const pairs = Math.min(fields.length, seats.length);
        for (let k = 0; k < pairs; k++) units.push({ v: 1.5 + GOOD_PRICE[g] * 0.8, island: [fields[k]], city: [seats[k]] });
        fields.slice(pairs).forEach(i => units.push({ v: 0.2, island: [i], city: [] }));
        seats.slice(pairs).forEach(i => units.push({ v: 0.2, island: [], city: [i] }));
    }
    p.island.forEach((t, i) => {
        if (t.type === 'corn') units.push({ v: 1.6, island: [i], city: [] });
        if (t.type === 'quarry') units.push({ v: 1.3, island: [i], city: [] });
    });
    p.city.forEach((c, i) => { if (VIOLET[c.key]) units.push({ v: VIOLET[c.key], island: [], city: [i] }); });
    units.forEach(u => { u.v = u.v / (u.island.length + u.city.length) + (random() - 0.5) * noise * 0.5; });
    for (const u of units.sort((a, b) => b.v - a.v)) {
        const need = u.island.length + u.city.length;
        if (need > left) continue;
        u.island.forEach(i => { island[i] = true; });
        u.city.forEach(i => { city[i]++; });
        left -= need;
    }
    // 組にできずに残った入植者は、空いたところへ
    p.island.forEach((t, i) => { if (left > 0 && !island[i]) { island[i] = true; left--; } });
    p.city.forEach((c, i) => { while (left > 0 && city[i] < capacity(c.key)) { city[i]++; left--; } });
    return { type: 'mayor', island, city };
}

// ---------- 建築家 ----------

function chooseBuild(view, cfg, random) {
    const p = view.players[view.seat];
    const o = view.options;
    let best = null;
    for (const key of o.buildable) {
        const b = buildingOf(key);
        let v = b.vp * 1.2;
        if (b.kind === 'production') {
            const fields = p.island.filter(t => t.type === b.good).length;
            const have = sum(p.city.filter(c => buildingOf(c.key).good === b.good), c => capacity(c.key));
            v += Math.min(fields - have, b.capacity) > 0 ? 1.5 + GOOD_PRICE[b.good] * 0.4 : -0.5;
        } else v += VIOLET[key] ?? 0;
        if (b.kind === 'large') v += 2;
        if (key === 'hacienda' || key === 'constructionHut') v -= view.round > 8 ? 1.5 : 0;
        v -= o.costs[key] * 0.15;
        v += (random() - 0.5) * cfg.noise;
        if (!best || v > best.v) best = { key, v };
    }
    return { type: 'build', building: best && best.v > 0.5 ? best.key : null };
}

// ---------- 船長と倉庫 ----------

function chooseShip(view, d, cfg, random) {
    const p = view.players[view.seat];
    const amount = o => (o.ship === 'wharf' ? p.goods[o.good] : Math.min(p.goods[o.good], view.ships[o.ship].size - view.ships[o.ship].count));
    const scored = d.options.map(o => ({ o, v: amount(o) - GOOD_PRICE[o.good] * 0.15 - (o.ship === 'wharf' && amount(o) < 3 ? 2 : 0) + (random() - 0.5) * cfg.noise * 0.5 }));
    const best = scored.sort((a, b) => b.v - a.v)[0];
    if (!d.mustShip && best.v < 1) return { type: 'ship', pass: true };
    return { type: 'ship', good: best.o.good, ship: best.o.ship };
}

function chooseStore(view, d) {
    const p = view.players[view.seat];
    const ranked = [...d.kinds].sort((a, b) => p.goods[b] * goodValue(b) - p.goods[a] * goodValue(a));
    const warehouse = ranked.slice(0, d.slots);
    const rest = ranked.slice(d.slots).sort((a, b) => GOOD_PRICE[b] - GOOD_PRICE[a]);
    return { type: 'store', warehouse, single: rest[0] ?? null };
}

export function chooseCommand(view, cfg = LEVELS.normal, random = viewRandom(view)) {
    const d = view.decision;
    if (!d) return null;
    if (cfg.random || (cfg.randomRate && random() < cfg.randomRate)) return randomCommand(view, random);
    const p = view.players[view.seat];
    switch (d.kind) {
        case 'role': return chooseRole(view, cfg, random);
        case 'settle': return chooseSettle(view, d, cfg, random);
        case 'mayor': return arrangeColonists(p, d.total, cfg.noise, random);
        case 'build': return chooseBuild(view, cfg, random);
        case 'privilege': return { type: 'privilege', good: [...d.goods].sort((a, b) => GOOD_PRICE[b] - GOOD_PRICE[a])[0] };
        case 'sell': {
            const best = [...view.options.sellable].sort((a, b) => view.options.prices[b] - view.options.prices[a])[0];
            return { type: 'sell', good: view.options.prices[best] > 0 || random() < 0.3 ? best : null };
        }
        case 'ship': return chooseShip(view, d, cfg, random);
        case 'store': return chooseStore(view, d);
        default: return null;
    }
}

function randomCommand(view, random) {
    const d = view.decision;
    const p = view.players[view.seat];
    switch (d.kind) {
        case 'role': return { type: 'role', role: pick(view.roles.filter(r => r.taken === null), random).id };
        case 'settle': {
            const takes = [...view.faceUp.map((_, i) => i), ...(d.canQuarry ? ['quarry'] : [])];
            return { type: 'settle', take: takes.length && p.island.length < 12 ? pick(takes, random) : null };
        }
        case 'mayor': return arrangeColonists(p, d.total, 8, random);
        case 'build': return { type: 'build', building: random() < 0.7 ? pick(view.options.buildable, random) : null };
        case 'privilege': return { type: 'privilege', good: pick(d.goods, random) };
        case 'sell': return { type: 'sell', good: pick(view.options.sellable, random) };
        case 'ship': return { type: 'ship', ...pick(d.options, random) };
        case 'store': return chooseStore(view, d);
        default: return null;
    }
}

// ---------- つよい：試し打ち ----------

// 試し打ちの中の全員の打ち方（ふつうと同じ）
const ROLLOUT = { noise: 0.6, others: 0.7 };

// ---------- 相手の見立て（つよい） ----------

// 試し打ちは、全員がふつうの CPU と同じに打つと考えて進める。そう打たない相手がいると読みが外れ、決まりの手より弱くなる
// ふつうの CPU の役割の選び方は、見えている局面だけで決まるので、記録から過去の局面を作り直して比べられる
// seat 以外に、ふつうの CPU と違う役割を選んだ人がいれば true。作り直せないときは false
export function unusualRival(game, seat) {
    try {
        const past = new game.constructor(game.players.map(p => ({ name: p.name, isCPU: p.isCPU })), game.options);
        for (const { seat: who, command } of game.commands) {
            if (command.type === 'role' && who !== seat && chooseCommand(createGameView(past, who), LEVELS.normal).role !== command.role) return true;
            if (!past.applyCommand(who, command)) return false;
            past.events.length = 0;
        }
    } catch {
        return false;
    }
    return false;
}

// 局面の値の写し（配列とただのオブジェクトは自分でたどる。structuredClone より速い）
function cloneState(value) {
    if (typeof value !== 'object' || value === null) return value;
    if (Array.isArray(value)) return value.map(cloneState);
    if (Object.getPrototypeOf(value) !== Object.prototype) return structuredClone(value);
    const copy = {};
    for (const key in value) copy[key] = cloneState(value[key]);
    return copy;
}

// 試し打ち用の写し。見えない情報（山と捨て札の分かれ方・並び・このあとの乱数）は、渡した乱数で作り直す
function imagine(game, random) {
    const copy = Object.create(Object.getPrototypeOf(game));
    for (const key of Object.keys(game)) {
        if (typeof game[key] === 'function' || ['commands', 'events', 'options', 'deck', 'discards'].includes(key)) continue; // 関数（乱数など）は写せない
        copy[key] = cloneState(game[key]);
    }
    // 山と捨て札を合わせた中身は、見えている札を除けば分かる。並びをそろえてから混ぜる
    const unseen = shuffle([...game.deck, ...game.discards].sort(), random);
    copy.deck = unseen.slice(0, game.deck.length);
    copy.discards = unseen.slice(game.deck.length);
    copy.options = {};
    copy.random = random;
    copy.commands = [];
    copy.events = [];
    return copy;
}

function playOut(game) {
    for (let steps = 0; !game.isOver() && steps < 2000; steps++) {
        const seat = game.decision.seat;
        game.events.length = 0;
        game.commands.length = 0;
        if (!game.applyCommand(seat, chooseCommand(createGameView(game, seat), ROLLOUT))) break;
    }
}

// 試し打ちの結果の良さ：ほかの人の最高点との差に、勝ちの加点を足す
function outcome(game, seat, win) {
    if (!game.isOver()) return 0;
    const totals = game.scores.map(s => s.total);
    const rival = Math.max(...totals.filter((_, i) => i !== seat));
    return totals[seat] - rival + (game.winners.includes(seat) ? win / game.winners.length : 0);
}

function candidates(view, d) {
    switch (d.kind) {
        case 'role': return view.roles.filter(r => r.taken === null).map(r => ({ type: 'role', role: r.id }));
        case 'build': return [...view.options.buildable.map(building => ({ type: 'build', building })), { type: 'build', building: null }];
        case 'ship': return [...d.options.map(o => ({ type: 'ship', good: o.good, ship: o.ship })), ...(d.mustShip ? [] : [{ type: 'ship', pass: true }])];
        default: return [];
    }
}

// その席の手を選ぶ。試し打ちをしない強さは、ビューだけで決める
function decide(game, seat, cfg) {
    const view = createGameView(game, seat, { since: game.eventSeq }); // CPU は出来事の履歴を読まないので写さない
    const base = chooseCommand(view, cfg);
    if (!cfg.search?.includes(view.decision.kind)) return base;
    const list = candidates(view, view.decision);
    if (list.length < 2 || unusualRival(game, seat)) return base;
    const same = JSON.stringify(base);
    const seed = hashSeed(`${seat}|${view.round}|${view.phase}|${view.eventSeq}`);
    const totals = list.map(c => (JSON.stringify(c) === same ? 0.5 * cfg.samples : 0));
    for (let k = 0; k < cfg.samples; k++) {
        list.forEach((command, i) => {
            const copy = imagine(game, createRandom(seed + k * 7919));
            if (!copy.applyCommand(seat, command)) { totals[i] = -Infinity; return; }
            playOut(copy);
            totals[i] += outcome(copy, seat, cfg.win);
        });
    }
    return list[totals.indexOf(Math.max(...totals))];
}

export const isCpuToAct = game => !game.isOver() && !!game.decision && game.players[game.decision.seat].isCPU;

// 決める番が CPU なら、1 手打つ。打てたら true
export function runCpuStep(game, levelOf = () => 'normal') {
    if (!isCpuToAct(game)) return false;
    const seat = game.decision.seat;
    const view = createGameView(game, seat, { since: game.eventSeq }); // CPU は出来事の履歴を読まないので写さない
    const level = levelOf(seat);
    const command = decide(game, seat, LEVELS[Object.hasOwn(LEVELS, level) ? level : normalizeLevel(level)]);
    if (command && game.applyCommand(seat, command)) return true;
    // 想定外の断りでも止めない：無作為な合法手を何度か試す
    for (let i = 0; i < 20; i++) {
        const retry = chooseCommand(view, LEVELS.random, createRandom(i * 7919 + seat));
        if (retry && game.applyCommand(seat, retry)) return true;
    }
    return false;
}

// ヒント：人の番に、CPU（いちばん強い設定）が選ぶ手を返す。CPU と同じく、その席から分かる情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (!(!game.isOver() && game.decision?.seat === seat)) return null;
    return decide(game, seat, LEVELS.strong);
}
