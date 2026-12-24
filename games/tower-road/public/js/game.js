/**
 * 道の塔まもりのルール（DOM に触れない）
 *
 * 時間は 30 分の 1 秒の「刻み」で進む。波が来ている間だけ進み、準備の間は止まっている
 * 乱数は使わない。同じ面・同じ難しさで、同じ刻みに同じ操作を入れれば、同じ結果になる
 *
 * 操作は applyCommand(state, command) の1つ。受け付けたら true、断ったら false にして state.lastError に理由を入れる
 *   { type: 'build', x, y, kind }  { type: 'upgrade', x, y }  { type: 'sell', x, y }  { type: 'start' }
 * 受け付けた操作は state.log に [刻み, 操作] で残り、replay で同じ状態を作り直せる
 */

import { MAPS, mapById, pathOf, pointAt, inBoard, isRoad, COLS, ROWS } from './maps.js';

export const TPS = 30;
export const MAX_LEVEL = 3;
export const SELL_RATE = 0.7;
export const SLOW_TICKS = 36;

export const DIFFICULTIES = ['easy', 'normal', 'hard'];
export const DIFFICULTY_LABELS = { easy: 'やさしい', normal: 'ふつう', hard: 'むずかしい' };
export const RULES = {
    easy: { gold: 240, lives: 25, hp: 0.75 },
    normal: { gold: 200, lives: 20, hp: 1 },
    hard: { gold: 180, lives: 15, hp: 1.25 }
};

// 塔：cost・up は建てる値段と強くする値段。あとの配列は段（1〜3）ごとの値。cd は撃つ間隔（刻み）、range はマス
export const TOWERS = {
    rapid: { name: 'まめ矢', trait: '速い', cost: 50, up: [45, 80], dmg: [7, 11, 17], cd: [10, 9, 8], range: [2, 2.2, 2.4] },
    splash: { name: 'どかん筒', trait: '範囲', cost: 80, up: [70, 110], dmg: [24, 42, 70], cd: [39, 36, 33], range: [2.1, 2.3, 2.5], radius: [1, 1.15, 1.3] },
    slow: { name: 'こおり花', trait: '遅くする', cost: 60, up: [50, 80], dmg: [2, 4, 7], cd: [24, 24, 22], range: [1.6, 1.9, 2.2], slow: [0.6, 0.5, 0.4] },
    far: { name: '遠見やぐら', trait: '遠い', cost: 100, up: [90, 140], dmg: [46, 82, 135], cd: [60, 56, 52], range: [3.3, 3.8, 4.3] }
};
export const TOWER_KINDS = Object.keys(TOWERS);

// 敵：speed は 1 秒に進むマス。armor は 1 発ごとに減らせる傷。lives は通したときに減る体力
export const ENEMIES = {
    grunt: { name: 'てくてく', note: 'ふつう', hp: 40, speed: 1, armor: 0, reward: 6, lives: 1 },
    runner: { name: 'かけあし', note: '足が速い', hp: 28, speed: 1.8, armor: 0, reward: 5, lives: 1 },
    swarm: { name: 'こつぶ', note: '数が多い', hp: 18, speed: 1.15, armor: 0, reward: 3, lives: 1 },
    armor: { name: 'よろい', note: '固い', hp: 95, speed: 0.75, armor: 5, reward: 10, lives: 2 },
    boss: { name: 'おおもの', note: 'とても固い', hp: 620, speed: 0.6, armor: 2, reward: 70, lives: 6 }
};

// 波：[敵, 数, 出る間隔（刻み）, 出はじめ（刻み）]
export const WAVES = [
    [['grunt', 10, 30, 0]],
    [['grunt', 10, 28, 0], ['runner', 5, 22, 240]],
    [['swarm', 22, 12, 0]],
    [['grunt', 10, 26, 0], ['armor', 5, 60, 150]],
    [['grunt', 10, 26, 0], ['boss', 1, 1, 200]],
    [['runner', 16, 18, 0], ['armor', 5, 55, 120]],
    [['swarm', 34, 10, 0], ['grunt', 10, 24, 200]],
    [['armor', 12, 36, 0], ['runner', 10, 20, 250]],
    [['grunt', 14, 20, 0], ['swarm', 24, 10, 200], ['armor', 8, 40, 330]],
    [['armor', 8, 40, 0], ['runner', 12, 18, 200], ['boss', 2, 150, 360]]
];
export const WAVE_COUNT = WAVES.length;
// 波ごとの体力の倍率
export const HP_SCALE = [1,1.3,1.75,2.3,3,3.8,4.7,5.8,7.2,8.8];

export const waveBonus = (wave) => 20 + wave * 5;

export function createGame(mapId = MAPS[0].id, level = 'normal') {
    const rule = RULES[level] ?? RULES.normal;
    return {
        v: 1,
        map: mapById(mapId).id,
        level: RULES[level] ? level : 'normal',
        phase: 'build',
        wave: 0,          // 終わった波の数
        tick: 0,
        waveTick: 0,
        gold: rule.gold,
        lives: rule.lives,
        towers: [],
        enemies: [],
        queue: [],        // この波でこれから出る敵 [出る刻み, 敵]
        nextId: 1,
        kills: 0,
        leaked: 0,
        log: [],
        lastError: null
    };
}

export const isOver = (state) => state.phase === 'won' || state.phase === 'lost';

export const towerAt = (state, x, y) => state.towers.find((t) => t.x === x && t.y === y) ?? null;

export const towerStats = (kind, lv) => {
    const t = TOWERS[kind];
    const i = lv - 1;
    return { dmg: t.dmg[i], cd: t.cd[i], range: t.range[i], radius: t.radius?.[i] ?? 0, slow: t.slow?.[i] ?? 0 };
};

export const upgradeCost = (tower) => (tower.lv < MAX_LEVEL ? TOWERS[tower.kind].up[tower.lv - 1] : null);
export const sellValue = (tower) => Math.floor(tower.spent * SELL_RATE);

// 次の波の中身（先に見せる）。[{ type, count }]。全部終わっていれば空
export function waveSummary(index) {
    const counts = new Map();
    for (const [type, count] of WAVES[index] ?? []) counts.set(type, (counts.get(type) ?? 0) + count);
    return [...counts].map(([type, count]) => ({ type, count }));
}

export const enemyHp = (state, type) => Math.round(ENEMIES[type].hp * HP_SCALE[state.wave] * RULES[state.level].hp);

function check(state, command) {
    if (isOver(state)) return 'ゲームは終わりました';
    const { type, x, y } = command ?? {};
    if (type === 'start') return state.phase === 'build' ? null : '波が来ています';
    if (!inBoard(x, y)) return '盤の外です';
    const tower = towerAt(state, x, y);
    if (type === 'build') {
        const spec = TOWERS[command.kind];
        if (!spec || !Object.hasOwn(TOWERS, command.kind)) return '知らない塔です';
        if (isRoad(state.map, x, y)) return '道には置けません';
        if (tower) return 'もう塔があります';
        return state.gold >= spec.cost ? null : 'お金が足りません';
    }
    if (!tower) return '塔がありません';
    if (type === 'upgrade') {
        const cost = upgradeCost(tower);
        if (cost === null) return 'これ以上は強くできません';
        return state.gold >= cost ? null : 'お金が足りません';
    }
    return type === 'sell' ? null : '知らない操作です';
}

export function applyCommand(state, command, emit) {
    const error = check(state, command);
    if (error) {
        state.lastError = error;
        return false;
    }
    state.lastError = null;
    const { type, x, y, kind } = command;
    if (type === 'start') {
        state.phase = 'wave';
        state.waveTick = 0;
        state.queue = [];
        for (const [enemy, count, gap, start] of WAVES[state.wave]) {
            for (let i = 0; i < count; i++) state.queue.push([start + i * gap, enemy]);
        }
        state.queue.sort((a, b) => a[0] - b[0]);
        state.log.push([state.tick, { type }]);
        emit?.({ type: 'wave', wave: state.wave + 1 });
        return true;
    }
    if (type === 'build') {
        state.gold -= TOWERS[kind].cost;
        state.towers.push({ x, y, kind, lv: 1, cd: 0, spent: TOWERS[kind].cost });
        state.log.push([state.tick, { type, x, y, kind }]);
    } else if (type === 'upgrade') {
        const tower = towerAt(state, x, y);
        const cost = upgradeCost(tower);
        state.gold -= cost;
        tower.spent += cost;
        tower.lv++;
        state.log.push([state.tick, { type, x, y }]);
    } else {
        const tower = towerAt(state, x, y);
        state.gold += sellValue(tower);
        state.towers.splice(state.towers.indexOf(tower), 1);
        state.log.push([state.tick, { type, x, y }]);
    }
    emit?.({ type, x, y });
    return true;
}

function hurt(state, enemy, dmg) {
    if (enemy.hp <= 0) return;
    enemy.hp -= Math.max(1, dmg - ENEMIES[enemy.type].armor);
}

function fire(state, tower, emit) {
    const stats = towerStats(tower.kind, tower.lv);
    const cx = tower.x + 0.5;
    const cy = tower.y + 0.5;
    const near = [];
    let target = null;
    for (const enemy of state.enemies) {
        if (enemy.hp <= 0) continue;
        const p = pointAt(state.map, enemy.d);
        // 道に入る前（盤の外）の敵は撃たない
        if (p.x < 0 || p.y < 0 || p.x > COLS || p.y > ROWS) continue;
        if ((p.x - cx) ** 2 + (p.y - cy) ** 2 > stats.range ** 2) continue;
        near.push({ enemy, p });
        // いちばん先へ進んでいる敵を狙う
        if (!target || enemy.d > target.enemy.d) target = { enemy, p };
    }
    if (!target) return false;
    if (tower.kind === 'slow') {
        for (const { enemy } of near) {
            const factor = enemy.type === 'boss' ? 1 - (1 - stats.slow) / 2 : stats.slow;
            enemy.slow = enemy.slowLeft > 0 ? Math.min(enemy.slow, factor) : factor;
            enemy.slowLeft = SLOW_TICKS;
            hurt(state, enemy, stats.dmg);
        }
    } else if (tower.kind === 'splash') {
        for (const enemy of state.enemies) {
            const p = pointAt(state.map, enemy.d);
            if ((p.x - target.p.x) ** 2 + (p.y - target.p.y) ** 2 <= stats.radius ** 2) hurt(state, enemy, stats.dmg);
        }
    } else {
        hurt(state, target.enemy, stats.dmg);
    }
    emit?.({ type: 'shot', kind: tower.kind, x: cx, y: cy, tx: target.p.x, ty: target.p.y, radius: tower.kind === 'slow' ? stats.range : stats.radius });
    return true;
}

// 1 刻み進める（波が来ている間だけ）
export function step(state, emit) {
    if (state.phase !== 'wave') return;
    state.tick++;
    while (state.queue.length && state.queue[0][0] <= state.waveTick) {
        const [, type] = state.queue.shift();
        const hp = enemyHp(state, type);
        state.enemies.push({ id: state.nextId++, type, hp, max: hp, d: 0, slow: 1, slowLeft: 0 });
    }
    state.waveTick++;

    const { length } = pathOf(state.map);
    for (const enemy of state.enemies) {
        const factor = enemy.slowLeft > 0 ? enemy.slow : 1;
        if (enemy.slowLeft > 0) enemy.slowLeft--;
        enemy.d += (ENEMIES[enemy.type].speed * factor) / TPS;
        if (enemy.d >= length) {
            enemy.gone = true;
            state.leaked++;
            state.lives = Math.max(0, state.lives - ENEMIES[enemy.type].lives);
            emit?.({ type: 'leak', enemy: enemy.type });
        }
    }
    state.enemies = state.enemies.filter((enemy) => !enemy.gone);

    for (const tower of state.towers) {
        if (tower.cd > 0) tower.cd--;
        if (tower.cd === 0 && fire(state, tower, emit)) tower.cd = towerStats(tower.kind, tower.lv).cd;
    }

    state.enemies = state.enemies.filter((enemy) => {
        if (enemy.hp > 0) return true;
        state.gold += ENEMIES[enemy.type].reward;
        state.kills++;
        if (emit) {
            const p = pointAt(state.map, enemy.d);
            emit({ type: 'kill', enemy: enemy.type, x: p.x, y: p.y });
        }
        return false;
    });

    if (state.lives <= 0) {
        state.phase = 'lost';
        emit?.({ type: 'lost' });
    } else if (!state.queue.length && !state.enemies.length) {
        state.wave++;
        if (state.wave >= WAVE_COUNT) {
            state.phase = 'won';
            emit?.({ type: 'won' });
        } else {
            const bonus = waveBonus(state.wave);
            state.gold += bonus;
            state.phase = 'build';
            for (const tower of state.towers) tower.cd = 0;
            emit?.({ type: 'clear', wave: state.wave, bonus });
        }
    }
}

// 記録から作り直す。ticks まで進める
export function replay(mapId, level, log, { ticks = 0 } = {}) {
    const state = createGame(mapId, level);
    for (const [tick, command] of log) {
        while (state.tick < tick && state.phase === 'wave') step(state);
        applyCommand(state, command);
    }
    while (state.tick < ticks && state.phase === 'wave') step(state);
    return state;
}

// 保存した状態を確かめて、写しを返す。使えなければ null
export function restore(raw) {
    if (!raw || raw.v !== 1 || !RULES[raw.level] || !MAPS.some((m) => m.id === raw.map)) return null;
    if (raw.phase !== 'build' && raw.phase !== 'wave') return null;
    if (!Number.isInteger(raw.wave) || raw.wave < 0 || raw.wave >= WAVE_COUNT) return null;
    if (![raw.tick, raw.waveTick, raw.gold, raw.lives, raw.nextId, raw.kills, raw.leaked].every((n) => Number.isFinite(n) && n >= 0)) return null;
    if (![raw.towers, raw.enemies, raw.queue, raw.log].every(Array.isArray)) return null;
    if (!raw.towers.every((t) => Object.hasOwn(TOWERS, t?.kind) && inBoard(t.x, t.y) && t.lv >= 1 && t.lv <= MAX_LEVEL)) return null;
    if (!raw.enemies.every((e) => Object.hasOwn(ENEMIES, e?.type) && Number.isFinite(e.d) && Number.isFinite(e.hp))) return null;
    if (!raw.queue.every((q) => Array.isArray(q) && Object.hasOwn(ENEMIES, q[1]))) return null;
    return JSON.parse(JSON.stringify(raw));
}
