/**
 * オンライン（同じ盤・同じ出現で、制限時間のあいだの得点を競う）のための、ブロック崩しのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードで、ステージ 1 から遊ぶ（打ち出す向きとアイテムの出方が同じになる）。制限時間のあいだの得点で並ぶ。ライフがなくなる・全ステージをクリアしたら、その得点で確定する
 * 記録は、フレームつきの操作を短い文字にした文字列（差分送り。solo-race-kit の diffLog）。1 操作は「前の操作からのフレーム数（36 進）＋操作の文字」
 *   パドルの位置 'A'＋位置 2 文字（36 進。0〜360）・キーの向き 'M'（左）'N'（止める）'P'（右）・打ち出し 'L'・時間だけ進めた印 'S'（logOf が足す。操作のない間の進みを残す）
 *   例 '1A5k0L2P'。同じ記録を再生すれば、同じ局面になる（乱数はシード、時間はフレーム）
 * 伏せ情報はない（アイテムの出方はシードで決まるので、端末を調べれば先は分かる。不正は防がない。docs/online-solo-race.md）
 * CPU は、ボールの下へパドルを入れるボット。強さは、反応の間隔と位置のずれで変える（1 手＝ 30 フレーム＝ 0.5 秒）
 */

import {
    DIFFICULTIES, DIFFICULTY_IDS, FP, FPS, applyCommand, createGame, isOver, replay as replayGame, step
} from './game.js';

export const RACE_MINUTES = [1, 2, 3];
const MAX_X = 360;
const CPU_STEP_FRAMES = 30;
const SLACK_FRAMES = 2 * FPS;   // 制限時間のぶんの上に、時間のずれを受け入れる余り

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: DIFFICULTY_IDS.map(id => ({ value: id, label: DIFFICULTIES[id].label })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => `${new Intl.NumberFormat('ja-JP').format(measure.score)}点 ステージ${measure.stage}`;

// ---- 記録の文字 ----

const COMMAND_CHARS = { launch: 'L', sync: 'S' };
const KEY_CHARS = { '-1': 'M', 0: 'N', 1: 'P' };
const TOKEN = /([0-9a-z]+)(?:A([0-9a-z]{2})|([MNPLS]))/y;

const x36 = (x) => Math.min(MAX_X, Math.max(0, Math.round(Number(x)))).toString(36).padStart(2, '0');

function encodeEntry(entry, previousT) {
    const head = (entry.t - previousT).toString(36);
    switch (entry.type) {
        case 'aim': return `${head}A${x36(entry.x)}`;
        case 'key': return `${head}${KEY_CHARS[Math.sign(entry.dir)]}`;
        default: return `${head}${COMMAND_CHARS[entry.type]}`;
    }
}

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
        if (match[2] !== undefined) {
            const x = parseInt(match[2], 36);
            if (x > MAX_X) throw new Error('記録の形が違います');
            entries.push({ t, type: 'aim', x });
        } else if (match[3] === 'L') entries.push({ t, type: 'launch' });
        else if (match[3] === 'S') entries.push({ t, type: 'sync' });
        else entries.push({ t, type: 'key', dir: match[3] === 'M' ? -1 : match[3] === 'P' ? 1 : 0 });
    }
    if (encodeLog(entries) !== text) throw new Error('記録の形が違います');
    return entries;
}

// ---- CPU（ボットの 1 手＝ 30 フレーム）----

// 強さ：react は目標を見直す間隔（フレーム）、wobble は当てる位置のずれ（ピクセル）、wide は見当違いに動く確率
const BOT = {
    easy: { react: 9, wobble: 44, wide: 0.1 },
    normal: { react: 4, wobble: 24, wide: 0.02 },
    strong: { react: 1, wobble: 0, wide: 0 }
};
const bots = new WeakMap();

function botCommands(game, level, random) {
    let bot = bots.get(game);
    if (!bot) bot = { offset: 0, rolled: false, target: null, wait: 0, noise: 0 };
    bots.set(game, bot);
    const setting = BOT[level] ?? BOT.normal;
    if (game.phase === 'serve') return [{ type: 'launch' }];
    if (game.phase !== 'play') return [];
    let target = null;
    for (const b of game.balls) {
        if (b.lost || b.stuck) continue;
        if (!target || (b.vy > 0 && (target.vy <= 0 || b.y > target.y))) target = b;
    }
    if (!target) return [];
    if (target.vy < 0) {
        if (!bot.rolled) {
            bot.offset = random() * 1.6 - 0.8;      // パドルのどこで受けるか（角度をいろいろにする）
            bot.noise = (random() * 2 - 1) * setting.wobble + (random() < setting.wide ? (random() < 0.5 ? -1 : 1) * 90 : 0);
            bot.rolled = true;
        }
    } else bot.rolled = false;
    if (bot.wait > 0) {
        bot.wait--;
        return [];
    }
    bot.wait = setting.react - 1;
    return [{ type: 'aim', x: target.x / FP - bot.offset * 26 + bot.noise }];
}

function cpuStep(game, { level, random }) {
    if (isOver(game)) return false;
    for (let i = 0; i < CPU_STEP_FRAMES && !isOver(game); i++) {
        for (const command of botCommands(game, level, random)) applyCommand(game, command);
        step(game);
    }
    return true;
}

// ---- adapter ----

const maxFrames = (settings) => settings.minutes * 60 * FPS + SLACK_FRAMES;

const adapter = {
    order: 'score',
    diffLog: true,
    // 1 フレームに 1 操作 × 4 文字 × 3 分（10800 フレーム）＝ 43200 字に、時間の印を足した分
    maxLogChars: 48000,

    settings: {
        defaults: () => ({ difficulty: 'normal', minutes: 2 }),
        validate(next) {
            if (!DIFFICULTY_IDS.includes(next.difficulty)) throw new Error('難しさが正しくありません');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { difficulty: next.difficulty, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame(seed, settings.difficulty, { stage: 1 }),

    logOf,

    // 差分を分けて送るとき、1 操作の途中では切らない（サーバーは届いた記録を毎回再生する）
    logBoundary(log, from, to) {
        for (let p = Math.min(to, log.length); p > from; p--) {
            if ('MNPLS'.includes(log[p - 1]) || log[p - 3] === 'A') return p;
        }
        return from;
    },

    // 記録を再生する。形が違う記録・制限時間より長い記録は投げる。操作は game.js の applyCommand に通す（効かない操作は何も起こさない）
    replay({ seed, settings, log }) {
        const entries = decodeLog(log);
        const last = entries.length ? entries[entries.length - 1].t : 0;
        if (last > maxFrames(settings)) throw new Error('記録が制限時間より長いです');
        const game = replayGame(seed, settings.difficulty, entries, { stage: 1, maxFrames: last });
        game.log = entries;   // 受け取った記録そのまま（続きを足したとき、前の記録の続きになるように）
        return game;
    },

    measure: (game) => ({
        score: game.score,
        done: isOver(game),
        cleared: game.phase === 'won',
        stage: game.stage,
        lives: game.lives,
        seconds: Math.floor(game.t / FPS)
    }),

    cpu: {
        step: cpuStep,
        // 1 手は 30 フレーム（0.5 秒）。強さは手の時間ではなく、ボットの反応とずれで変える
        msPerStep: () => (CPU_STEP_FRAMES / FPS) * 1000
    }
};

export default adapter;
