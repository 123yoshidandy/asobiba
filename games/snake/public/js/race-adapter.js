/**
 * オンライン（同じ盤・同じエサの出方で、制限時間のあいだの得点を競う）のための、スネークのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードで、同じモード・同じ速さを遊ぶ（エサ・岩の場所が同じになる）。制限時間のあいだの得点で並ぶ。ぶつかる・盤がうまったら、その得点で確定する
 * 記録は、フレームつきの操作を短い文字にした文字列（差分送り。solo-race-kit の diffLog）。1 操作は「前の操作からのフレーム数（36 進）＋操作の文字」
 *   向きを変える：上 'U'・下 'D'・左 'L'・右 'R'。時間だけ進めた印 'S'（logOf が足す。操作のない間の進みを残す）。例 '1U1L1D'
 *   同じ記録を再生すれば、同じ局面になる（乱数はシード、時間はフレーム）。受け付けられなかった向き（同じ向き・引き返し）も、ゲームが記録に残すので、記録に入る
 * 伏せ情報はない（エサの出方はシードで決まるので、端末を調べれば先は分かる。不正は防がない。docs/online-solo-race.md）
 * CPU は、エサへの最短の道を探すボット（強さで、先の空きを見る・でたらめに曲がる割合が変わる）。1 手＝ 1 マス
 */

import {
    COLS, DIRS, FPS, MODES, RACE_MODE_IDS, OPPOSITE, ROWS, SPEED_IDS, SPEEDS, applyCommand, createGame, replay as replayGame, step, wrapX, wrapY
} from './game.js';

export const RACE_MINUTES = [1, 2, 3];
const SLACK_FRAMES = 2 * FPS;   // 制限時間のぶんの上に、時間のずれを受け入れる余り

export const raceSettingsOptions = [
    { key: 'mode', label: 'モード', options: RACE_MODE_IDS.map(id => ({ value: id, label: MODES[id].label })) },
    { key: 'speed', label: '速さ', options: SPEED_IDS.map(id => ({ value: id, label: SPEEDS[id].label })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => `${new Intl.NumberFormat('ja-JP').format(measure.score)}点 長さ${measure.length}`;

// ---- 記録の文字 ----

const DIR_CHARS = { up: 'U', down: 'D', left: 'L', right: 'R' };
const CHAR_DIRS = { U: 'up', D: 'down', L: 'left', R: 'right' };
const TOKEN = /([0-9a-z]+)([UDLRS])/y;

const encodeEntry = (entry, previousT) => `${(entry.t - previousT).toString(36)}${DIR_CHARS[entry.dir] ?? 'S'}`;

// 同じゲームの記録は、増えるたびに全部を作り直さない（毎フレーム呼ばれるので）
const encoded = new WeakMap();

export function encodeLog(entries) {
    let text = '';
    let previousT = 0;
    for (const entry of entries) {
        text += encodeEntry(entry, previousT);
        previousT = entry.t;
    }
    return text;
}

// 今の時刻までの進みも入れる（操作のない間の進みを残す。送る前・保存の前に呼ばれる。何度呼んでも、進んでいなければ増えない）
function logOf(game) {
    const last = game.log.length ? game.log[game.log.length - 1].t : 0;
    if (game.frame > last) game.log.push({ t: game.frame, type: 'sync' });
    let cache = encoded.get(game);
    if (!cache || cache.count > game.log.length) cache = { count: 0, text: '', t: 0 };
    for (; cache.count < game.log.length; cache.count++) {
        const entry = game.log[cache.count];
        cache.text += encodeEntry(entry, cache.t);
        cache.t = entry.t;
    }
    encoded.set(game, cache);
    return cache.text;
}

// 文字から操作の列にする。形が違えば投げる（書き方が一通りでない文字も断る）
export function decodeLog(text) {
    if (typeof text !== 'string') throw new Error('記録の形が違います');
    const entries = [];
    let t = 0;
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < text.length) {
        const match = TOKEN.exec(text);
        if (!match) throw new Error('記録の形が違います');
        t += parseInt(match[1], 36);
        entries.push(match[2] === 'S' ? { t, type: 'sync' } : { t, type: 'turn', dir: CHAR_DIRS[match[2]] });
    }
    if (encodeLog(entries) !== text) throw new Error('記録の形が違います');
    return entries;
}

// ---- CPU（ボットの 1 手＝ 1 マス）----

// look：先の空きを見る。tail：自分のしっぽへ戻れる道だけを選ぶ（閉じこめられにくい）
const BOT = {
    easy: { random: 0.22, look: false, tail: false },
    normal: { random: 0.21, look: true, tail: false },
    strong: { random: 0, look: true, tail: true }
};

const cellKey = (x, y) => y * COLS + x;

// 動ける先のマス（壁・ワープに合わせる）。壁の外なら null
function nextCell(game, x, y, dir) {
    const [dx, dy] = DIRS[dir];
    let nx = x + dx;
    let ny = y + dy;
    if (game.mode === 'warp') {
        nx = wrapX(nx);
        ny = wrapY(ny);
    } else if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) return null;
    return { x: nx, y: ny };
}

// ふさがっているマス：岩とヘビの体（しっぽは、伸びないときは空く）
function blockedCells(game) {
    const blocked = new Set(game.rocks.map(r => cellKey(r.x, r.y)));
    const length = game.grow > 0 ? game.snake.length : game.snake.length - 1;
    for (let i = 0; i < length; i++) blocked.add(cellKey(game.snake[i].x, game.snake[i].y));
    return blocked;
}

// from から、goal(x, y) が true のマスまでの、最短の歩数（行けなければ null）。blocked は通れない（ゴールのマスは、ふさがっていても着ける）
function distance(game, blocked, from, goal, limit = COLS * ROWS) {
    const seen = new Set([cellKey(from.x, from.y)]);
    let frontier = [from];
    for (let steps = 1; frontier.length && steps <= limit; steps++) {
        const next = [];
        for (const cell of frontier) {
            for (const dir of Object.keys(DIRS)) {
                const to = nextCell(game, cell.x, cell.y, dir);
                if (!to) continue;
                if (goal(to.x, to.y)) return steps;
                const key = cellKey(to.x, to.y);
                if (seen.has(key) || blocked.has(key)) continue;
                seen.add(key);
                next.push(to);
            }
        }
        frontier = next;
    }
    return null;
}

// from から行ける空きマスの数（上限 cap まで）
function openArea(game, blocked, from, cap) {
    const seen = new Set([cellKey(from.x, from.y)]);
    const stack = [from];
    while (stack.length && seen.size < cap) {
        const cell = stack.pop();
        for (const dir of Object.keys(DIRS)) {
            const to = nextCell(game, cell.x, cell.y, dir);
            if (!to) continue;
            const key = cellKey(to.x, to.y);
            if (seen.has(key) || blocked.has(key)) continue;
            seen.add(key);
            stack.push(to);
        }
    }
    return seen.size;
}

function chooseDir(game, setting, random) {
    const head = game.snake[0];
    const last = game.queue.length ? game.queue[game.queue.length - 1] : game.dir;
    const blocked = blockedCells(game);
    const safe = Object.keys(DIRS).filter((dir) => {
        if (dir === OPPOSITE[last]) return false;
        const to = nextCell(game, head.x, head.y, dir);
        return to && !blocked.has(cellKey(to.x, to.y));
    });
    if (!safe.length) return last;
    if (random() < setting.random) return safe[Math.floor(random() * safe.length)];
    const foods = game.foods.filter(f => f.kind !== 'shrink');
    const isFood = (x, y) => foods.some(f => f.x === x && f.y === y);
    let best = null;
    for (const dir of safe) {
        const to = nextCell(game, head.x, head.y, dir);
        let value;
        if (setting.look) {
            // 先の空きがヘビの長さより狭い道は避ける。そのうえで、エサまでが近い道
            const area = openArea(game, new Set([...blocked, cellKey(head.x, head.y)]), to, game.snake.length + 2);
            const toFood = isFood(to.x, to.y) ? 0 : distance(game, blocked, to, isFood);
            const tail = game.snake[game.snake.length - 2] ?? head;
            const roomy = area >= game.snake.length + 2 && (!setting.tail || (to.x === tail.x && to.y === tail.y) || distance(game, blocked, to, (x, y) => x === tail.x && y === tail.y) !== null);
            value = (roomy ? 1000 : area * 10) - (toFood ?? 500);
        } else {
            // 目の前の安全だけを見て、いちばん近いエサへ
            const near = Math.min(...foods.map(f => Math.abs(f.x - to.x) + Math.abs(f.y - to.y)), 999);
            value = -near;
        }
        if (!best || value > best.value) best = { dir, value };
    }
    return best.dir;
}

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    const setting = BOT[level] ?? BOT.normal;
    const dir = chooseDir(game, setting, random);
    if (dir !== game.dir) applyCommand(game, { type: 'turn', dir });
    // 1 マス進むまで、フレームを進める
    const head = game.snake[0];
    for (let i = 0; i < 40 && game.phase === 'play' && game.snake[0] === head; i++) step(game);
    return true;
}

// ---- adapter ----

const maxFrames = (settings) => settings.minutes * 60 * FPS + SLACK_FRAMES;

const adapter = {
    order: 'score',
    diffLog: true,
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ mode: 'classic', speed: 'normal', minutes: 2 }),
        validate(next) {
            if (!RACE_MODE_IDS.includes(next.mode)) throw new Error('モードが正しくありません');
            if (!SPEED_IDS.includes(next.speed)) throw new Error('速さが正しくありません');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { mode: next.mode, speed: next.speed, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    // オンラインの待ち（3.5 秒）で始まりを揃えるので、ゲームの 2 秒の待ちは使わない
    create: ({ seed, settings }) => createGame(seed, settings.mode, settings.speed, { countdown: 0 }),

    logOf,

    // 差分を分けて送るとき、1 操作の途中では切らない（サーバーは届いた記録を毎回再生する）。操作の文字は大文字なので、その後ろで切る
    logBoundary(log, from, to) {
        for (let p = Math.min(to, log.length); p > from; p--) if (/[UDLRS]/.test(log[p - 1])) return p;
        return from;
    },

    // 記録を再生する。形が違う記録・制限時間より長い記録は投げる
    replay({ seed, settings, log }) {
        const entries = decodeLog(log);
        const last = entries.length ? entries[entries.length - 1].t : 0;
        if (last > maxFrames(settings)) throw new Error('記録が制限時間より長いです');
        const game = replayGame(seed, settings.mode, settings.speed, entries, { countdown: 0, maxFrames: last });
        game.log = entries;   // 受け取った記録そのまま（続きを足したとき、前の記録の続きになるように）
        return game;
    },

    measure: (game) => ({
        score: game.score,
        done: game.phase === 'over' || game.phase === 'done',
        cleared: game.phase === 'done',
        length: game.snake.length,
        level: game.level,
        eaten: game.eaten,
        seconds: Math.floor(game.t / FPS)
    }),

    cpu: {
        step: cpuStep,
        // 1 手は 1 マス。ヘビの間隔はレベルが上がるごとに縮むので、はじめと最小の平均にする
        msPerStep: (level, settings) => {
            const { start, min } = SPEEDS[settings?.speed ?? 'normal'];
            return ((start + min) / 2) * 1000 / FPS;
        }
    }
};

export default adapter;
