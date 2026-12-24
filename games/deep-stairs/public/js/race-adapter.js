/**
 * オンライン（同じ地下迷宮で得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの迷宮を潜り、得点で並ぶ。得点は、下りた階×100＋経験値の合計。宝を取ると、さらに 1000＋（1000−手数）。倒れる・宝を取ったら確定する
 * 記録は文字列：U・R・D・Z（上右下左へ1歩）、w（足踏み）、v（下りる）、u＋番号（道具を使う）、j＋番号＋横・縦（跳びの羽の行き先）、x＋番号（捨てる）
 * CPU は、見えている範囲だけを使って、敵を倒し、道具を拾い、階段を下りる
 */

import {
    FLOORS, DIRS, ITEMS, GEAR, BAG_SIZE, W, createGame, applyCommand, findPath, visibleEnemies, visibleSet, idx, isFloor, itemAt,
    enemyAt, onStairs, wardenAlive, clearLine, nextXp
} from './game.js';

export const RACE_MINUTES = [5, 10, 15];

export const raceSettingsOptions = [
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}点 地下${measure.floor}階`;

const STEP_CHARS = 'URDZ';
const TOKEN = /([URDZwv])|([ux])([0-7])|j([0-7])([0-9a-z])([0-9a-z])/y;

function encode(command) {
    switch (command.type) {
        case 'step': return STEP_CHARS[DIRS.findIndex(([dx, dy]) => dx === command.dx && dy === command.dy)];
        case 'wait': return 'w';
        case 'descend': return 'v';
        case 'drop': return `x${command.slot}`;
        default: return Number.isInteger(command.x) && Number.isInteger(command.y)
            ? `j${command.slot}${command.x.toString(36)}${command.y.toString(36)}`
            : `u${command.slot}`;
    }
}

function decode(match) {
    const [, single, kind, slot, leapSlot, x, y] = match;
    if (single === 'w') return { type: 'wait' };
    if (single === 'v') return { type: 'descend' };
    if (single) {
        const [dx, dy] = DIRS[STEP_CHARS.indexOf(single)];
        return { type: 'step', dx, dy };
    }
    if (kind) return { type: kind === 'u' ? 'use' : 'drop', slot: Number(slot) };
    return { type: 'use', slot: Number(leapSlot), x: parseInt(x, 36), y: parseInt(y, 36) };
}

// 経験値の合計（今のレベルまでに使った分も含む）
function totalXp(player) {
    let total = player.xp;
    for (let lv = 1; lv < player.lv; lv++) total += nextXp(lv);
    return total;
}

const scoreOf = (game) => (game.floor - 1) * 100 + totalXp(game.player) + (game.phase === 'clear' ? 1000 + Math.max(0, 1000 - game.turn) : 0);

// ---- CPU（1手は操作1つ。見えている所と、歩いて知った所だけを使う）----

const near = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const stepTo = (game, to) => ({ type: 'step', dx: to.x - game.player.x, dy: to.y - game.player.y });

// いちばん近い、goal(x, y) を満たすマスへの最初の1歩
function toward(game, goal) {
    const { x, y } = game.player;
    const seen = new Set([idx(x, y)]);
    const queue = [{ x, y, first: null }];
    for (let head = 0; head < queue.length; head++) {
        const cell = queue[head];
        for (const [dx, dy] of DIRS) {
            const next = { x: cell.x + dx, y: cell.y + dy };
            const key = idx(next.x, next.y);
            if (seen.has(key) || !isFloor(game, next.x, next.y)) continue;
            seen.add(key);
            next.first = cell.first ?? next;
            if (goal(next.x, next.y)) return stepTo(game, next.first);
            // まだ知らない所の先へは進まない
            if (game.explored[key]) queue.push(next);
        }
    }
    return null;
}

function choose(game, level, random) {
    const p = game.player;
    const seen = visibleSet(game);
    const enemies = visibleEnemies(game, seen);
    const slotOf = (kind) => game.bag.indexOf(kind);
    if (level === 'easy' && random() < 0.35) {
        const [dx, dy] = DIRS[Math.floor(random() * DIRS.length)];
        return { type: 'step', dx, dy };
    }
    if (level !== 'easy') {
        const heal = slotOf('heal');
        if (heal >= 0 && p.hp <= p.maxHp * (level === 'strong' ? 0.45 : 0.3)) return { type: 'use', slot: heal };
        if (slotOf('power') >= 0) return { type: 'use', slot: slotOf('power') };
    }
    if (level === 'strong') {
        if (enemies.length >= 2 && slotOf('fire') >= 0) return { type: 'use', slot: slotOf('fire') };
        if (enemies.length >= 2 && slotOf('sleep') >= 0 && enemies.some(e => e.sleep === 0)) return { type: 'use', slot: slotOf('sleep') };
        const far = enemies.find(e => near(e, p) >= 2 && near(e, p) <= 6 && clearLine(game, p, e));
        if (far && slotOf('knife') >= 0) return { type: 'use', slot: slotOf('knife') };
    }
    const beside = enemies.find(e => near(e, p) === 1);
    if (beside) return stepTo(game, beside);
    if (onStairs(game) && (game.floor < FLOORS || !wardenAlive(game))) return { type: 'descend' };
    if (enemies.length) {
        const path = findPath(p, enemies[0], (x, y) => isFloor(game, x, y) && !enemyAt(game, x, y));
        if (path?.length) return stepTo(game, path[0]);
    }
    const wanted = (x, y) => {
        if (!seen.has(idx(x, y)) && !game.explored[idx(x, y)]) return false;
        const item = itemAt(game, x, y);
        if (!item) return false;
        const gear = GEAR[item.kind];
        return gear ? gear.value > (GEAR[p[gear.slot]]?.value ?? 0) : Boolean(ITEMS[item.kind]) && game.bag.length < BAG_SIZE;
    };
    const stairsKnown = game.explored[idx(game.stairs.x, game.stairs.y)] === 1;
    const stairs = stairsKnown && (game.floor < FLOORS || !wardenAlive(game)) ? (x, y) => x === game.stairs.x && y === game.stairs.y : null;
    return toward(game, wanted)
        ?? (stairs && level !== 'strong' ? toward(game, stairs) : null)
        ?? toward(game, (x, y) => !game.explored[idx(x, y)] || [-1, 1, -W, W].some(d => !game.explored[idx(x, y) + d] && isFloor(game, (idx(x, y) + d) % W, Math.floor((idx(x, y) + d) / W))))
        ?? (stairs ? toward(game, stairs) : null)
        ?? { type: 'wait' };
}

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    // ときどき足踏みやでたらめな1歩を混ぜて、行き来にはまらないようにする
    if (applyCommand(game, choose(game, level, random)).ok) return true;
    const [dx, dy] = DIRS[Math.floor(random() * DIRS.length)];
    return applyCommand(game, { type: 'step', dx, dy }).ok || applyCommand(game, { type: 'wait' }).ok;
}

// ---- adapter ----

const adapter = {
    order: 'score',

    settings: {
        defaults: () => ({ minutes: 10 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed }) => createGame(seed),

    logOf: (game) => game.commands.map(encode).join(''),

    replay({ seed, log }) {
        if (typeof log !== 'string') throw new Error('記録の形が違います');
        const game = createGame(seed);
        TOKEN.lastIndex = 0;
        let at = 0;
        while (at < log.length) {
            TOKEN.lastIndex = at;
            const match = TOKEN.exec(log);
            if (!match || !applyCommand(game, decode(match)).ok) throw new Error('記録に正しくない操作があります');
            at += match[0].length;
        }
        if (adapter.logOf(game) !== log) throw new Error('記録の形が違います');
        return game;
    },

    measure: (game) => ({ score: scoreOf(game), done: game.phase !== 'play', cleared: game.phase === 'clear', floor: game.floor, lv: game.player.lv }),

    cpu: {
        step: cpuStep,
        msPerStep: (level) => ({ easy: 1500, normal: 900, strong: 700 }[level] ?? 900)
    }
};

export default adapter;
