/**
 * オンライン（同じ台・同じ打ち出しのばらつきで、制限時間のあいだの得点を競う）のための、ピンボールのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードで遊ぶ（打ち出しのばらつきと、止まったボールを弾く向きが同じになる）。制限時間のあいだの得点で並ぶ。3 つのボールを使いきったら、その得点で確定する
 * 記録は、刻みつきの操作を短い文字にした文字列（差分送り。solo-race-kit の diffLog）。1 操作は「前の操作からの刻み数（36 進）＋操作の文字」（1 秒は 120 刻み）
 *   左のフリッパーを上げる 'A'・下げる 'B'、右を上げる 'C'・下げる 'D'、スプリングを引く 'E'・離す（打ち出す）'F'・引くのをやめる 'G'、時間だけ進めた印 'S'（logOf が足す）
 *   例 '1A5B3E' 。同じ記録を再生すれば、同じ局面になる（乱数はシード、時間は刻み。物理は exact-math.js で、どのエンジンでも同じ値になる）
 * 効かなかった操作（もう上がっているフリッパーを上げる、など）は、ゲームが記録に残さない。再生で効かない操作が出てきた記録は断る
 * 伏せ情報はない（打ち出しのばらつきはシードで決まるので、端末を調べれば先は分かる。不正は防がない。docs/online-solo-race.md）
 * CPU は、落ちてくるボールを見てフリッパーを上げるボット（強さで、タイミングの正確さとスプリングの引き方が変わる）。1 手＝ 6 刻み（0.05 秒）
 */

import { TICKS_PER_SECOND, applyCommand, createGame, tick } from './game.js';
import { FLIPPERS, TABLES, TABLE_IDS } from './table.js';

export const RACE_MINUTES = [1, 2, 3];
const SLACK_TICKS = 2 * TICKS_PER_SECOND;   // 制限時間のぶんの上に、時間のずれを受け入れる余り
const CPU_STEP_TICKS = 6;

export const raceSettingsOptions = [
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) },
    { key: 'table', label: '台', options: TABLE_IDS.map(id => ({ value: id, label: TABLES[id].name })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => `${new Intl.NumberFormat('ja-JP').format(measure.score)}点 ボール${measure.balls}`;

// ---- 記録の文字 ----

const TOKEN = /([0-9a-z]+)([A-GS])/y;

// 文字 ↔ 操作
const CHARS = {
    A: { type: 'flipper', side: 'left', down: true }, B: { type: 'flipper', side: 'left', down: false },
    C: { type: 'flipper', side: 'right', down: true }, D: { type: 'flipper', side: 'right', down: false },
    E: { type: 'plunger', down: true }, F: { type: 'plunger', down: false }, G: { type: 'plunger', cancel: true },
    S: { type: 'sync' }
};

function charOf(entry) {
    for (const [char, command] of Object.entries(CHARS)) {
        if (command.type !== entry.type) continue;
        if (command.type === 'flipper' && command.side === entry.side && command.down === entry.down) return char;
        if (command.type === 'plunger' && Boolean(command.cancel) === Boolean(entry.cancel) && (entry.cancel || command.down === entry.down)) return char;
        if (command.type === 'sync') return char;
    }
    throw new Error('記録にできない操作です');
}

const encodeEntry = (entry, previousT) => `${(entry.t - previousT).toString(36)}${charOf(entry)}`;

// 同じゲームの記録は、増えるたびに全部を作り直さない（毎刻み呼ばれるので）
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
    if (game.tick > last) game.log.push({ t: game.tick, type: 'sync' });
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
        entries.push({ t, ...CHARS[match[2]] });
    }
    if (encodeLog(entries) !== text) throw new Error('記録の形が違います');
    return entries;
}

// ---- CPU（ボットの 1 手＝ 6 刻み）----

// 強さ：reach はボールが何刻み先にフリッパーへ届くと見て上げ始めるか（小さいほど引きつけて打つ）、hold は上げたままの刻み数（長いと球が乗って点が伸びない）、
// miss は短く触るだけになる確率、charge はスプリングを引く刻み数の幅。実測で やさしい < ふつう < つよい になる値
const BOT = {
    easy: { reach: 24, miss: 0.05, hold: 24, charge: [45, 90] },
    normal: { reach: 18, miss: 0.2, hold: 8, charge: [60, 90] },
    strong: { reach: 8, miss: 0.02, hold: 5, charge: [80, 90] }
};
const bots = new WeakMap();
const [LEFT, RIGHT] = FLIPPERS;
const CENTER_X = (LEFT.px + RIGHT.px) / 2;
// フリッパーの上の、ボールを待ち受ける範囲
const ZONE = { top: 590, bottom: 690, leftX: [LEFT.px - 6, CENTER_X + 10], rightX: [CENTER_X - 10, RIGHT.px + 6] };

function botTick(game, setting, random) {
    let bot = bots.get(game);
    if (!bot) bot = { hold: { left: 0, right: 0 }, charge: 0, want: 0 };
    bots.set(game, bot);
    if (game.phase === 'ready') {
        if (!game.charging) {
            bot.want = Math.round(setting.charge[0] + random() * (setting.charge[1] - setting.charge[0]));
            applyCommand(game, { type: 'plunger', down: true });
        } else if (game.chargeTicks >= bot.want) applyCommand(game, { type: 'plunger', down: false });
        return;
    }
    const ball = game.world.ball;
    for (const side of ['left', 'right']) {
        if (bot.hold[side] > 0) {
            if (--bot.hold[side] === 0) applyCommand(game, { type: 'flipper', side, down: false });
            continue;
        }
        const [x0, x1] = side === 'left' ? ZONE.leftX : ZONE.rightX;
        const flipper = side === 'left' ? LEFT : RIGHT;
        const near = ball.vy > 0 && ball.x >= x0 && ball.x <= x1 && ball.y >= ZONE.top && ball.y <= ZONE.bottom
            && ball.y + ball.vy * (setting.reach / TICKS_PER_SECOND) >= flipper.py - 14;
        if (!near) continue;
        if (random() < setting.miss) bot.hold[side] = 1;   // 見逃した（短く触るだけ）
        else bot.hold[side] = setting.hold;
        applyCommand(game, { type: 'flipper', side, down: true });
    }
}

function cpuStep(game, { level, random }) {
    if (game.phase === 'over') return false;
    const setting = BOT[level] ?? BOT.normal;
    for (let i = 0; i < CPU_STEP_TICKS && game.phase !== 'over'; i++) {
        botTick(game, setting, random);
        tick(game);
    }
    return true;
}

// ---- adapter ----

const maxTicks = (settings) => settings.minutes * 60 * TICKS_PER_SECOND + SLACK_TICKS;

const adapter = {
    order: 'score',
    diffLog: true,
    // 操作は、フリッパー・スプリングの上げ下げだけ（1 秒に多くて 10 回ほど）。3 分でも 1 万字に届かない
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ minutes: 2, table: 'classic' }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            const table = next.table ?? 'classic';
            if (!TABLE_IDS.includes(table)) throw new Error('台を選び直してください');
            return { minutes, table };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame(seed, settings?.table),

    logOf,

    // 差分を分けて送るとき、1 操作の途中では切らない（サーバーは届いた記録を毎回再生する）。操作の文字は大文字なので、その後ろで切る
    logBoundary(log, from, to) {
        for (let p = Math.min(to, log.length); p > from; p--) if (/[A-GS]/.test(log[p - 1])) return p;
        return from;
    },

    // 記録を再生する。形が違う記録・制限時間より長い記録・効かない操作が入った記録は投げる。
    // 最後の操作の刻みまで進める（game.js の replay は、操作がなくなっても終わるまで進めるので、使わない）
    replay({ seed, settings, log }) {
        const entries = decodeLog(log);
        const last = entries.length ? entries[entries.length - 1].t : 0;
        if (last > maxTicks(settings)) throw new Error('記録が制限時間より長いです');
        const game = createGame(seed, settings.table);
        let next = 0;
        for (;;) {
            while (next < entries.length && entries[next].t <= game.tick) {
                const { t, ...command } = entries[next++];
                if (command.type !== 'sync' && !applyCommand(game, command)) throw new Error('効かない操作が記録に入っています');
            }
            if (game.phase === 'over' || game.tick >= last) break;
            tick(game);
        }
        // ゲームの終わりのあとに操作が続く記録は断る
        if (next < entries.length) throw new Error('ゲームが終わったあとの操作が記録に入っています');
        game.log = entries;   // 受け取った記録そのまま（続きを足したとき、前の記録の続きになるように）
        return game;
    },

    measure: (game) => ({
        score: game.score,
        done: game.phase === 'over',
        cleared: false,
        balls: game.phase === 'over' ? 0 : game.ballsLeft,
        multiplier: game.multiplier,
        seconds: Math.floor(game.tick / TICKS_PER_SECOND)
    }),

    cpu: {
        step: cpuStep,
        // 1 手は 6 刻み（0.05 秒）。強さは、見極めの正確さとスプリングの引き方で変える
        msPerStep: () => (CPU_STEP_TICKS / TICKS_PER_SECOND) * 1000
    }
};

export default adapter;
