/**
 * オンライン（同じブロックの並びで、2 分間の得点を競う）のための、落ちものブロックのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 「2分アタック」（ultra）を、全員が同じシードで同時に遊ぶ（ブロックの出る順が同じ）。2 分が経った（done）か、出口がふさがれたら、その得点で確定する
 * 記録は、フレームつきの操作を短い文字にした文字列（差分送り。solo-race-kit の diffLog）。1 操作は「前の操作からのフレーム数（36 進）＋操作の文字」
 *   左 'L'・右 'R'・右回り 'C'・左回り 'W'・ソフトドロップを始める 'D'・やめる 'U'・ハードドロップ 'H'・ホールド 'K'・時間だけ進めた印 'S'（logOf が足す）
 *   例 '1L3C0H12D' のように並ぶ。同じ記録を再生すれば、同じ局面になる（乱数はシード、時間はフレーム）
 * 部屋の設定：invisible（見えないブロック）・penta（5マスのブロック）。古い部屋には無いので、無ければ今までの決まり
 * 伏せ情報はない（ブロックの出る順はシードで決まるので、端末を調べれば先は分かる。不正は防がない。docs/online-solo-race.md）
 * CPU は、置き場所を評価して 1 個ずつ置くボット（穴・高さ・でこぼこを避け、列を消す）。強さは、1 個にかける時間と選びのぶれで変える（1 手＝ブロック 1 個）
 */

import { FPS, TOTAL, ULTRA_FRAMES, applyCommand, createGame, replay as replayGame, step } from './game.js';
import { CELLS, SIZE } from './pieces.js';

const SLACK_FRAMES = 2 * FPS;   // 制限時間のぶんの上に、時間のずれを受け入れる余り
const MODE = 'ultra';

export const raceSettingsOptions = [
    { key: 'invisible', label: '置いたブロック', options: [{ value: false, label: '見えたまま' }, { value: true, label: '見えないブロック' }] },
    { key: 'penta', label: 'ブロックの形', options: [{ value: false, label: '4マス' }, { value: true, label: '5マス' }] }
];

const variantOf = (settings) => ({ penta: settings?.penta === true, invisible: settings?.invisible === true });

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => `${new Intl.NumberFormat('ja-JP').format(measure.score)}点 ${measure.lines}列`;

// ---- 記録の文字 ----

const TOKEN = /([0-9a-z]+)([LRCWDUHKS])/y;

const encodeEntry = (entry, previousT) => {
    const head = (entry.t - previousT).toString(36);
    switch (entry.type) {
        case 'move': return `${head}${entry.dir < 0 ? 'L' : 'R'}`;
        case 'rotate': return `${head}${entry.dir < 0 ? 'W' : 'C'}`;
        case 'soft': return `${head}${entry.down ? 'D' : 'U'}`;
        case 'hard': return `${head}H`;
        case 'hold': return `${head}K`;
        default: return `${head}S`;
    }
};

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

const DECODE = {
    L: { type: 'move', dir: -1 }, R: { type: 'move', dir: 1 },
    C: { type: 'rotate', dir: 1 }, W: { type: 'rotate', dir: -1 },
    D: { type: 'soft', down: true }, U: { type: 'soft', down: false },
    H: { type: 'hard' }, K: { type: 'hold' }, S: { type: 'sync' }
};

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
        entries.push({ t, ...DECODE[match[2]] });
    }
    if (encodeLog(entries) !== text) throw new Error('記録の形が違います');
    return entries;
}

// ---- CPU（ボットの 1 手＝ブロック 1 個）----

// 強さ：ms は 1 個にかける時間、noise は評価に足すぶれ（大きいほど雑）
const BOT = {
    easy: { ms: 1500, noise: 2.6 },
    normal: { ms: 950, noise: 0.9 },
    strong: { ms: 650, noise: 0 }
};

export const fitsAt = (board, type, rot, x, y) => CELLS[type][rot].every(([cx, cy]) => {
    const px = x + cx;
    const py = y + cy;
    return px >= 0 && px < board[0].length && py >= 0 && py < TOTAL && !board[py][px];
});

// 空きと埋まりが入れ替わる回数（端は壁として埋まり。縦は上の端を空きとする）
const countEdges = (cells, walled = true) => {
    let count = 0;
    let previous = walled;
    for (const cell of cells) { if (cell !== previous) count++; previous = cell; }
    return previous ? count : count + 1;
};

// 置いたあとの盤の良さ（高さ・穴・でこぼこは小さく、消えた列は多く）
export function evaluate(board, type, rot, x, y, penta) {
    const cols = board[0].length;
    const grid = board.map(row => row.map(Boolean));
    for (const [cx, cy] of CELLS[type][rot]) grid[y + cy][x + cx] = true;
    const kept = grid.filter(row => !row.every(Boolean));
    const lines = TOTAL - kept.length;
    const rows = [...Array.from({ length: lines }, () => new Array(cols).fill(false)), ...kept];
    const heights = new Array(cols).fill(0);
    let holes = 0;
    for (let c = 0; c < cols; c++) {
        let seen = false;
        for (let r = 0; r < TOTAL; r++) {
            if (rows[r][c]) {
                if (!seen) heights[c] = TOTAL - r;
                seen = true;
            } else if (seen) holes++;
        }
    }
    const aggregate = heights.reduce((a, b) => a + b, 0);
    let bumpiness = 0;
    for (let c = 1; c < cols; c++) bumpiness += Math.abs(heights[c] - heights[c - 1]);
    if (!penta) return -0.51 * aggregate + 0.76 * lines - 0.36 * holes - 0.18 * bumpiness;
    // 5 マスは形が複雑で穴ができやすいので、穴と、横・縦の切れ目を重く見る
    let edges = 0;
    for (const row of rows) if (row.some(Boolean)) edges += countEdges(row);
    for (let c = 0; c < cols; c++) edges += countEdges(rows.map(row => row[c]), false);
    return -0.51 * aggregate + 3 * lines - 2 * holes - 0.3 * bumpiness - 0.35 * edges;
}

// 今のブロックを置く場所（回転・横の位置）を選ぶ
function choose(game, noise, random) {
    const { type, y } = game.piece;
    let best = null;
    for (let rot = 0; rot < 4; rot++) {
        for (let x = 1 - SIZE[type]; x < game.cols; x++) {
            if (!fitsAt(game.board, type, rot, x, y)) continue;
            let drop = y;
            while (fitsAt(game.board, type, rot, x, drop + 1)) drop++;
            const value = evaluate(game.board, type, rot, x, drop, game.penta) + (noise ? (random() - 0.5) * 2 * noise : 0);
            if (!best || value > best.value) best = { rot, x, value };
        }
    }
    return best;
}

function cpuStep(game, { level, random }) {
    if (game.phase !== 'play') return false;
    const setting = BOT[level] ?? BOT.normal;
    if (game.piece) {
        // 見えないブロックは、覚え違いのぶんだけ、選びをぶれさせる
        const target = choose(game, setting.noise + (game.invisible ? 0.6 : 0), random);
        if (target) {
            for (let i = 0; i < target.rot; i++) applyCommand(game, { type: 'rotate', dir: 1 });
            for (let i = 0; i < game.cols + 5 && game.piece && game.piece.x !== target.x; i++) {
                const before = game.piece.x;
                applyCommand(game, { type: 'move', dir: target.x < game.piece.x ? -1 : 1 });
                if (game.piece.x === before) break;
            }
        }
        applyCommand(game, { type: 'hard' });
    }
    const frames = Math.round(setting.ms * FPS / 1000);
    for (let i = 0; i < frames && game.phase === 'play'; i++) step(game);
    return true;
}

// ---- adapter ----

const adapter = {
    order: 'score',
    diffLog: true,
    // 2 分（7200 フレーム）に、1 秒に 10 操作ほど（3 文字）でも 3 万字に届かない。上限は余りを見て
    maxLogChars: 32000,

    settings: {
        defaults: () => ({ invisible: false, penta: false }),
        validate: (next) => variantOf(next)
    },

    // 2 分アタックの 2 分に、終わるまでの余り（端末の遅れ）を足す
    timeLimitMs: () => (ULTRA_FRAMES / FPS) * 1000 + 10000,

    // オンラインの待ち（3.5 秒）で始まりを揃えるので、ゲームの 3 秒の待ちは使わない
    create: ({ seed, settings }) => createGame(seed, MODE, { countdown: 0, ...variantOf(settings) }),

    logOf,

    // 差分を分けて送るとき、1 操作の途中では切らない（サーバーは届いた記録を毎回再生する）。操作の文字は大文字なので、その後ろで切る
    logBoundary(log, from, to) {
        for (let p = Math.min(to, log.length); p > from; p--) if (/[LRCWDUHKS]/.test(log[p - 1])) return p;
        return from;
    },

    // 記録を再生する。形が違う記録・制限時間より長い記録は投げる
    replay({ seed, settings, log }) {
        const entries = decodeLog(log);
        const last = entries.length ? entries[entries.length - 1].t : 0;
        if (last > ULTRA_FRAMES + SLACK_FRAMES) throw new Error('記録が制限時間より長いです');
        const game = replayGame(seed, MODE, entries, { countdown: 0, maxFrames: last, ...variantOf(settings) });
        game.log = entries;   // 受け取った記録そのまま（続きを足したとき、前の記録の続きになるように）
        return game;
    },

    measure: (game) => ({
        score: game.score,
        done: game.phase === 'over' || game.phase === 'done',
        cleared: game.phase === 'done',
        lines: game.lines,
        level: game.level,
        seconds: Math.floor(game.t / FPS)
    }),

    cpu: {
        step: cpuStep,
        // 1 手はブロック 1 個。強さは、1 個にかける時間とぶれで変える
        msPerStep: (level) => (BOT[level] ?? BOT.normal).ms
    }
};

export default adapter;
