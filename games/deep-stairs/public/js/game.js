/**
 * 奈落の石段のルール（DOM に触れない）
 *
 * 状態はそのまま JSON にできる。乱数は状態の rng（packages/random の nextRandom）だけを使うので、
 * 同じシードに同じ操作を入れれば、同じ局面になる（replay）。
 *
 * 操作（applyCommand）：
 *   { type: 'step', dx, dy }        1マス進む。敵がいれば攻撃する（上下左右だけ）
 *   { type: 'wait' }                足踏み
 *   { type: 'descend' }             階段を下りる（いちばん下の階では宝を取る）
 *   { type: 'use', slot, x, y }     道具を使う（x・y は跳びの羽の行き先）
 *   { type: 'drop', slot }          道具を捨てる（時間は進まない）
 */

import { nextRandom } from './random.js';

export const W = 24;
export const H = 28;
export const FLOORS = 8;
export const BAG_SIZE = 8;
const SECTOR_W = 8;
const SECTOR_H = 7;
const MAX_LOG = 60;
const SPAWN_EVERY = 40;
const REGEN_EVERY = 5;
export const LEAP_RANGE = 4;

export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export const ENEMIES = {
    rat: { name: '穴ねずみ', hp: 7, atk: 5, def: 0, xp: 3, floors: [1, 4] },
    bat: { name: 'はぐれこうもり', hp: 9, atk: 6, def: 0, xp: 5, floors: [2, 6], note: 'ふらふら動く' },
    beetle: { name: 'よろい虫', hp: 15, atk: 10, def: 3, xp: 10, floors: [3, 8], note: '固いが、動くのは2手に1回' },
    lizard: { name: '火ふきとかげ', hp: 17, atk: 9, def: 1, xp: 14, floors: [4, 8], note: 'まっすぐ先へ火を吹く' },
    shade: { name: 'かべぬけの影', hp: 19, atk: 12, def: 1, xp: 18, floors: [5, 8], note: '壁をすり抜ける' },
    warden: { name: '底の番人', hp: 75, atk: 15, def: 3, xp: 60, floors: [], note: '宝を守っている' }
};
export const FIRE_DAMAGE = 6;
export const FIRE_RANGE = 4;

export const ITEMS = {
    heal: { name: 'いやしの薬', text: 'HP を 25 戻す' },
    power: { name: 'ちからの実', text: '攻めの力がずっと 2 上がる' },
    knife: { name: '投げ刃', text: '見えているいちばん近い敵に当てる（6 マスまで）' },
    fire: { name: '炎の札', text: '見えている敵すべてを焼く' },
    sleep: { name: '眠りの札', text: '見えている敵を 8 手眠らせる' },
    warp: { name: '風の札', text: 'どこかの部屋へ飛ぶ' },
    map: { name: '地図の札', text: 'この階の形がすべて分かる' },
    leap: { name: '跳びの羽', text: '4 マス以内の見えている所へ跳ぶ' }
};
const ITEM_WEIGHTS = [['heal', 30], ['knife', 16], ['fire', 10], ['sleep', 10], ['warp', 8], ['leap', 10], ['map', 8], ['power', 8]];

export const GEAR = {
    dagger: { slot: 'weapon', name: '短剣', value: 2, floors: [1, 2] },
    sword: { slot: 'weapon', name: '鋼の剣', value: 4, floors: [3, 4] },
    axe: { slot: 'weapon', name: '大斧', value: 6, floors: [5, 6] },
    glow: { slot: 'weapon', name: '光の剣', value: 8, floors: [7, 8] },
    wood: { slot: 'shield', name: '木の盾', value: 1, floors: [1, 2] },
    iron: { slot: 'shield', name: '鉄の盾', value: 3, floors: [3, 6] },
    scale: { slot: 'shield', name: '竜うろこの盾', value: 5, floors: [7, 8] }
};

export const nameOf = (kind) => ITEMS[kind]?.name ?? GEAR[kind]?.name ?? ENEMIES[kind]?.name ?? kind;

// ---------- 乱数 ----------

function random(state) {
    const { value, state: next } = nextRandom(state.rng);
    state.rng = next;
    return value;
}
const randInt = (state, n) => Math.floor(random(state) * n);
const pick = (state, list) => list[randInt(state, list.length)];

// ---------- 地形 ----------

export const idx = (x, y) => y * W + x;
export const inside = (x, y) => x > 0 && y > 0 && x < W - 1 && y < H - 1;
export const isFloor = (state, x, y) => inside(x, y) && state.map[idx(x, y)] === 1;
export const roomAt = (state, x, y) => state.rooms[idx(x, y)];
export const enemyAt = (state, x, y) => state.enemies.find(e => e.x === x && e.y === y);
export const itemAt = (state, x, y) => state.items.find(i => i.x === x && i.y === y);
const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

// 部屋と通路を作る。3×4 の区画に部屋（か通路の分かれ目）を置き、全部がつながる木＋寄り道で結ぶ
function carveFloor(state) {
    const map = new Array(W * H).fill(0);
    const rooms = new Array(W * H).fill(-1);
    const cols = W / SECTOR_W;
    const rows = H / SECTOR_H;
    const nodes = [];
    const order = [...Array(cols * rows).keys()];
    for (let i = order.length - 1; i > 0; i--) {
        const j = randInt(state, i + 1);
        [order[i], order[j]] = [order[j], order[i]];
    }
    const junctions = new Set(order.slice(0, randInt(state, 4)));
    let roomCount = 0;
    for (let s = 0; s < cols * rows; s++) {
        const ox = (s % cols) * SECTOR_W;
        const oy = Math.floor(s / cols) * SECTOR_H;
        const junction = junctions.has(s);
        const w = junction ? 1 : 3 + randInt(state, 4);
        const h = junction ? 1 : 3 + randInt(state, 3);
        const x = ox + 1 + randInt(state, SECTOR_W - 1 - w);
        const y = oy + 1 + randInt(state, SECTOR_H - 1 - h);
        const id = junction ? -1 : roomCount++;
        for (let yy = y; yy < y + h; yy++) {
            for (let xx = x; xx < x + w; xx++) {
                map[idx(xx, yy)] = 1;
                rooms[idx(xx, yy)] = id;
            }
        }
        nodes.push({ x, y, w, h, id });
    }

    const edges = [];
    for (let s = 0; s < cols * rows; s++) {
        if (s % cols < cols - 1) edges.push([s, s + 1, false]);
        if (s + cols < cols * rows) edges.push([s, s + cols, true]);
    }
    for (let i = edges.length - 1; i > 0; i--) {
        const j = randInt(state, i + 1);
        [edges[i], edges[j]] = [edges[j], edges[i]];
    }
    const parent = nodes.map((_, i) => i);
    const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
    let extra = 3;
    for (const [a, b, vertical] of edges) {
        const joined = root(a) === root(b);
        if (joined && extra-- <= 0) continue;
        parent[root(a)] = root(b);
        const A = nodes[a];
        const B = nodes[b];
        const from = { x: A.x + randInt(state, A.w), y: A.y + randInt(state, A.h) };
        const to = { x: B.x + randInt(state, B.w), y: B.y + randInt(state, B.h) };
        const dig = (x, y) => { map[idx(x, y)] = 1; };
        const run = (axis, p, q, other) => {
            for (let v = Math.min(p, q); v <= Math.max(p, q); v++) axis === 'x' ? dig(v, other) : dig(other, v);
        };
        // 区画の境目で折れる
        if (vertical) {
            const mid = Math.floor(b / cols) * SECTOR_H;
            run('y', from.y, mid, from.x);
            run('x', from.x, to.x, mid);
            run('y', mid, to.y, to.x);
        } else {
            const mid = (b % cols) * SECTOR_W;
            run('x', from.x, mid, from.y);
            run('y', from.y, to.y, mid);
            run('x', mid, to.x, to.y);
        }
    }
    state.map = map;
    state.rooms = rooms;
    return nodes.filter(n => n.id >= 0);
}

function freeSpot(state, room, taken) {
    for (let tries = 0; tries < 60; tries++) {
        const x = room.x + randInt(state, room.w);
        const y = room.y + randInt(state, room.h);
        const key = idx(x, y);
        if (!taken.has(key)) { taken.add(key); return { x, y }; }
    }
    return null;
}

export const kindsOnFloor = (floor) => Object.keys(ENEMIES).filter(k => ENEMIES[k].floors.length && floor >= ENEMIES[k].floors[0] && floor <= ENEMIES[k].floors[1]);

function createEnemy(state, kind, spot) {
    return { id: state.nextId++, kind, x: spot.x, y: spot.y, hp: ENEMIES[kind].hp, sleep: 0, tx: -1, ty: -1, beat: 0 };
}

function weighted(state, table) {
    let n = random(state) * table.reduce((sum, [, w]) => sum + w, 0);
    for (const [value, w] of table) if ((n -= w) < 0) return value;
    return table[0][0];
}

function buildFloor(state) {
    const rooms = carveFloor(state);
    const start = pick(state, rooms);
    const far = rooms.filter(r => r !== start)
        .sort((a, b) => manhattan(b, start) - manhattan(a, start));
    const goal = pick(state, far.slice(0, 3));
    const taken = new Set();
    const at = freeSpot(state, start, taken);
    state.player.x = at.x;
    state.player.y = at.y;
    state.stairs = freeSpot(state, goal, taken);
    state.enemies = [];
    state.items = [];
    state.explored = new Array(W * H).fill(0);
    const floor = state.floor;
    const others = rooms.filter(r => r !== start);
    if (floor === FLOORS) state.enemies.push(createEnemy(state, 'warden', freeSpot(state, goal, taken)));
    const count = 4 + Math.floor(floor / 2);
    for (let i = 0; i < count; i++) {
        const spot = freeSpot(state, pick(state, others), taken);
        if (spot) state.enemies.push(createEnemy(state, pick(state, kindsOnFloor(floor)), spot));
    }
    const drop = (kind) => {
        const spot = freeSpot(state, pick(state, rooms), taken);
        if (spot) state.items.push({ kind, x: spot.x, y: spot.y });
    };
    drop('heal');
    for (let i = 2 + randInt(state, 3); i > 0; i--) drop(weighted(state, ITEM_WEIGHTS));
    // 武器と盾を交互に置く
    const slot = floor % 2 === 1 ? 'weapon' : 'shield';
    drop(Object.keys(GEAR).find(k => GEAR[k].slot === slot && floor >= GEAR[k].floors[0] && floor <= GEAR[k].floors[1]));
    if (floor === 1) drop('wood');
    reveal(state);
}

export function createGame(seed) {
    const state = {
        version: 1, seed: seed >>> 0, rng: seed >>> 0, floor: 1, turn: 0, nextId: 1, phase: 'play',
        player: { x: 0, y: 0, hp: 30, maxHp: 30, lv: 1, xp: 0, power: 0, weapon: null, shield: null },
        bag: ['knife', 'heal'], map: [], rooms: [], explored: [], enemies: [], items: [], stairs: null,
        log: [], commands: []
    };
    buildFloor(state);
    return state;
}

// ---------- 見える範囲 ----------

// 部屋の中にいれば部屋全体とその周り1マス。通路では周り1マス
export function visibleSet(state) {
    const { x, y } = state.player;
    const seen = new Set();
    const around = (cx, cy) => {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) seen.add(idx(cx + dx, cy + dy));
    };
    around(x, y);
    const room = roomAt(state, x, y);
    if (room >= 0) {
        for (let i = 0; i < state.rooms.length; i++) if (state.rooms[i] === room) around(i % W, Math.floor(i / W));
    }
    return seen;
}

function reveal(state) {
    for (const i of visibleSet(state)) state.explored[i] = 1;
}

export function visibleEnemies(state, seen = visibleSet(state)) {
    return state.enemies.filter(e => seen.has(idx(e.x, e.y)));
}

// 2点の間に壁がないか
export function clearLine(state, a, b) {
    const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    for (let i = 1; i < steps; i++) {
        if (!isFloor(state, Math.round(a.x + (b.x - a.x) * i / steps), Math.round(a.y + (b.y - a.y) * i / steps))) return false;
    }
    return true;
}

// 幅優先探索。pass(x, y) を通れる所として、from から goal までの道（from を含まない）を返す
export function findPath(from, goal, pass) {
    const start = idx(from.x, from.y);
    const end = idx(goal.x, goal.y);
    if (start === end) return [];
    const prev = new Map([[start, -1]]);
    const queue = [start];
    for (let head = 0; head < queue.length; head++) {
        const cur = queue[head];
        const cx = cur % W;
        const cy = Math.floor(cur / W);
        for (const [dx, dy] of DIRS) {
            const x = cx + dx;
            const y = cy + dy;
            const next = idx(x, y);
            if (!inside(x, y) || prev.has(next) || (next !== end && !pass(x, y))) continue;
            prev.set(next, cur);
            if (next === end) {
                const path = [];
                for (let n = end; n !== start; n = prev.get(n)) path.push({ x: n % W, y: Math.floor(n / W) });
                return path.reverse();
            }
            queue.push(next);
        }
    }
    return null;
}

// 押したマスまでの道。知っている床だけを通る。行けなければ null
export function planPath(state, target) {
    const known = (x, y) => state.explored[idx(x, y)] === 1 && isFloor(state, x, y);
    if (!inside(target.x, target.y) || !known(target.x, target.y)) return null;
    return findPath(state.player, target, known);
}

// ---------- 能力 ----------

export const attackOf = (p) => 4 + p.lv + p.power + (GEAR[p.weapon]?.value ?? 0);
export const defenseOf = (p) => Math.floor((p.lv - 1) / 2) + (GEAR[p.shield]?.value ?? 0);
export const nextXp = (lv) => lv * lv * 4 + 6;

function say(state, events, type, text, extra = {}) {
    state.log.push(text);
    if (state.log.length > MAX_LOG) state.log.shift();
    events.push({ type, text, ...extra });
}

function hurtEnemy(state, events, enemy, damage) {
    enemy.hp -= damage;
    enemy.sleep = 0;
    events.push({ type: 'hit', x: enemy.x, y: enemy.y, damage });
    if (enemy.hp > 0) {
        say(state, events, 'note', `${nameOf(enemy.kind)}に ${damage} の傷`);
        return;
    }
    state.enemies.splice(state.enemies.indexOf(enemy), 1);
    say(state, events, 'kill', `${nameOf(enemy.kind)}を倒した`);
    const p = state.player;
    p.xp += ENEMIES[enemy.kind].xp;
    while (p.xp >= nextXp(p.lv)) {
        p.xp -= nextXp(p.lv);
        p.lv++;
        p.maxHp += 5;
        p.hp = Math.min(p.maxHp, p.hp + 5);
        say(state, events, 'level', `レベルが ${p.lv} に上がった`);
    }
}

function hurtPlayer(state, events, damage, by) {
    const p = state.player;
    p.hp = Math.max(0, p.hp - damage);
    events.push({ type: 'hurt', x: p.x, y: p.y, damage, kind: by.kind });
    say(state, events, 'note', `${nameOf(by.kind)}から ${damage} の傷`);
    if (p.hp === 0 && state.phase === 'play') {
        state.phase = 'dead';
        state.cause = by.kind;
        say(state, events, 'dead', '力尽きた……');
    }
}

const roll = (state, atk, def) => Math.max(1, atk - def + randInt(state, 3) - 1);

function pickUp(state, events) {
    const p = state.player;
    const item = itemAt(state, p.x, p.y);
    if (!item) return;
    const gear = GEAR[item.kind];
    const take = () => state.items.splice(state.items.indexOf(item), 1);
    if (gear) {
        if (gear.value > (GEAR[p[gear.slot]]?.value ?? 0)) {
            p[gear.slot] = item.kind;
            take();
            say(state, events, 'pickup', `${gear.name}を装備した`);
        } else say(state, events, 'note', `${gear.name}があるが、今の装備のほうがよい`);
    } else if (state.bag.length < BAG_SIZE) {
        state.bag.push(item.kind);
        take();
        say(state, events, 'pickup', `${ITEMS[item.kind].name}を拾った`);
    } else say(state, events, 'note', `持ち物がいっぱいで、${ITEMS[item.kind].name}を拾えない`);
}

function useItem(state, events, command) {
    const kind = state.bag[command.slot];
    if (!kind) return false;
    const p = state.player;
    const seen = visibleSet(state);
    const targets = visibleEnemies(state, seen);
    const spend = (text) => {
        state.bag.splice(command.slot, 1);
        say(state, events, 'use', text, { item: kind });
    };
    switch (kind) {
        case 'heal':
            spend('いやしの薬を飲んだ');
            p.hp = Math.min(p.maxHp, p.hp + 25);
            return true;
        case 'power':
            spend('ちからの実を食べた。力がわく');
            p.power += 2;
            return true;
        case 'knife': {
            const target = targets.filter(e => manhattan(e, p) <= 6 && clearLine(state, p, e))
                .sort((a, b) => manhattan(a, p) - manhattan(b, p) || a.id - b.id)[0];
            if (!target) return false;
            spend('投げ刃を投げた');
            hurtEnemy(state, events, target, 12 + state.floor);
            return true;
        }
        case 'fire':
            if (!targets.length) return false;
            spend('炎の札が燃え上がった');
            for (const e of targets) hurtEnemy(state, events, e, 14 + state.floor);
            return true;
        case 'sleep':
            if (!targets.length) return false;
            spend('眠りの札を使った');
            for (const e of targets) e.sleep = 8;
            return true;
        case 'warp': {
            const spots = [];
            for (let i = 0; i < state.rooms.length; i++) {
                const x = i % W;
                const y = Math.floor(i / W);
                if (state.rooms[i] >= 0 && state.rooms[i] !== roomAt(state, p.x, p.y) && !enemyAt(state, x, y)) spots.push({ x, y });
            }
            const to = pick(state, spots);
            spend('風の札で飛んだ');
            p.x = to.x;
            p.y = to.y;
            pickUp(state, events);
            return true;
        }
        case 'map':
            spend('地図の札で、この階の形が分かった');
            state.map.forEach((v, i) => {
                if (!v) return;
                for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) state.explored[i + dy * W + dx] = 1;
            });
            return true;
        case 'leap': {
            const to = { x: command.x, y: command.y };
            if (!Number.isInteger(to.x) || !Number.isInteger(to.y) || !isFloor(state, to.x, to.y)) return false;
            if (!seen.has(idx(to.x, to.y)) || enemyAt(state, to.x, to.y)) return false;
            const d = manhattan(to, p);
            if (d < 1 || d > LEAP_RANGE) return false;
            spend('跳びの羽でひとっ跳び');
            p.x = to.x;
            p.y = to.y;
            pickUp(state, events);
            return true;
        }
        default:
            return false;
    }
}

// ---------- 敵の番 ----------

function canEnter(state, enemy, x, y) {
    if (!inside(x, y) || enemyAt(state, x, y) || (state.player.x === x && state.player.y === y)) return false;
    return enemy.kind === 'shade' || isFloor(state, x, y);
}

function moveEnemy(state, enemy) {
    const goal = { x: enemy.tx, y: enemy.ty };
    if (enemy.tx >= 0) {
        // まっすぐ向かえなければ（仲間がふさいでいる）、仲間を避けない道で寄る
        const pass = (x, y) => canEnter(state, enemy, x, y);
        const path = findPath(enemy, goal, pass)
            ?? findPath(enemy, goal, (x, y) => enemy.kind === 'shade' || isFloor(state, x, y));
        if (path?.length && canEnter(state, enemy, path[0].x, path[0].y)) {
            enemy.x = path[0].x;
            enemy.y = path[0].y;
        }
        if (enemy.x === enemy.tx && enemy.y === enemy.ty) enemy.tx = enemy.ty = -1;
        return;
    }
    wander(state, enemy);
}

function wander(state, enemy) {
    const open = DIRS.map(([dx, dy]) => ({ x: enemy.x + dx, y: enemy.y + dy })).filter(c => isFloor(state, c.x, c.y) && canEnter(state, enemy, c.x, c.y));
    if (!open.length) return;
    const to = pick(state, open);
    enemy.x = to.x;
    enemy.y = to.y;
}

function actEnemy(state, events, enemy, seen) {
    const p = state.player;
    if (enemy.sleep > 0) { enemy.sleep--; return; }
    const def = ENEMIES[enemy.kind];
    const sees = seen.has(idx(enemy.x, enemy.y));
    if (sees) { enemy.tx = p.x; enemy.ty = p.y; }
    enemy.beat ^= 1;
    if (manhattan(enemy, p) === 1) {
        if (enemy.kind !== 'beetle' || enemy.beat) hurtPlayer(state, events, roll(state, def.atk, defenseOf(p)), enemy);
        return;
    }
    if (enemy.kind === 'lizard' && sees && (enemy.x === p.x || enemy.y === p.y) && manhattan(enemy, p) <= FIRE_RANGE
        && clearLine(state, enemy, p) && enemy.beat) {
        events.push({ type: 'breath', from: { x: enemy.x, y: enemy.y }, x: p.x, y: p.y });
        hurtPlayer(state, events, Math.max(1, FIRE_DAMAGE - Math.floor(defenseOf(p) / 2)), enemy);
        return;
    }
    // 番人は持ち場を離れない（宝の部屋の中で追う）
    if (enemy.kind === 'warden' && roomAt(state, p.x, p.y) !== roomAt(state, enemy.x, enemy.y)) return;
    if (enemy.kind === 'beetle' && !enemy.beat) return;
    if (enemy.kind === 'bat' && random(state) < 0.5) { wander(state, enemy); return; }
    moveEnemy(state, enemy);
}

function passTurn(state, events) {
    state.turn++;
    reveal(state);
    const seen = visibleSet(state);
    for (const enemy of [...state.enemies]) {
        if (state.phase !== 'play') break;
        actEnemy(state, events, enemy, seen);
    }
    const p = state.player;
    if (state.phase === 'play' && state.turn % REGEN_EVERY === 0) p.hp = Math.min(p.maxHp, p.hp + 1);
    if (state.turn % SPAWN_EVERY === 0 && state.enemies.length < 5 + Math.floor(state.floor / 2)) {
        const spots = [];
        for (let i = 0; i < state.rooms.length; i++) {
            const x = i % W;
            const y = Math.floor(i / W);
            if (state.rooms[i] >= 0 && !seen.has(i) && !enemyAt(state, x, y)) spots.push({ x, y });
        }
        if (spots.length) state.enemies.push(createEnemy(state, pick(state, kindsOnFloor(state.floor)), pick(state, spots)));
    }
}

// ---------- 操作 ----------

export const onStairs = (state) => state.player.x === state.stairs.x && state.player.y === state.stairs.y;
export const wardenAlive = (state) => state.enemies.some(e => e.kind === 'warden');

function perform(state, command, events) {
    const p = state.player;
    switch (command.type) {
        case 'step': {
            const { dx, dy } = command;
            if (!DIRS.some(d => d[0] === dx && d[1] === dy)) return false;
            const x = p.x + dx;
            const y = p.y + dy;
            const enemy = enemyAt(state, x, y);
            if (enemy) {
                hurtEnemy(state, events, enemy, roll(state, attackOf(p), ENEMIES[enemy.kind].def));
                return 'turn';
            }
            if (!isFloor(state, x, y)) return false;
            p.x = x;
            p.y = y;
            events.push({ type: 'move' });
            pickUp(state, events);
            if (onStairs(state)) say(state, events, 'note', state.floor === FLOORS ? '宝の箱だ' : '下りの階段がある');
            return 'turn';
        }
        case 'wait':
            return 'turn';
        case 'descend':
            if (!onStairs(state)) return false;
            if (state.floor === FLOORS) {
                if (wardenAlive(state)) {
                    events.push({ type: 'note', text: '番人がいるかぎり、箱は開かない' });   // 記録しない操作は、状態を変えない
                    return false;
                }
                state.phase = 'clear';
                say(state, events, 'clear', '底の宝を手に入れた！');
                return 'free';
            }
            state.floor++;
            say(state, events, 'descend', `地下 ${state.floor} 階へ下りた`);
            buildFloor(state);
            return 'free';
        case 'use':
            return useItem(state, events, command) ? 'turn' : false;
        case 'drop':
            if (!state.bag[command.slot]) return false;
            say(state, events, 'note', `${ITEMS[state.bag[command.slot]].name}を捨てた`);
            state.bag.splice(command.slot, 1);
            return 'free';
        default:
            return false;
    }
}

// 戻り値：{ ok, events }。できない操作は記録しない
export function applyCommand(state, command) {
    const events = [];
    if (state.phase !== 'play') return { ok: false, events };
    const result = perform(state, command, events);
    if (!result) return { ok: false, events };
    state.commands.push({ ...command });
    if (result === 'turn') passTurn(state, events);
    else reveal(state);
    return { ok: true, events };
}

export function replay(seed, commands) {
    const state = createGame(seed);
    for (const command of commands) applyCommand(state, command);
    return state;
}

// 保存から戻す。壊れていれば null
export function restore(raw) {
    const s = raw;
    const ok = s && s.version === 1 && s.phase === 'play' && Number.isFinite(s.rng) && s.floor >= 1 && s.floor <= FLOORS
        && [s.map, s.rooms, s.explored].every(a => Array.isArray(a) && a.length === W * H)
        && [s.enemies, s.items, s.bag, s.log, s.commands].every(Array.isArray) && s.player?.hp > 0 && s.stairs
        && s.enemies.every(e => ENEMIES[e.kind]) && s.items.every(i => ITEMS[i.kind] || GEAR[i.kind]) && s.bag.every(k => ITEMS[k]);
    return ok ? s : null;
}
