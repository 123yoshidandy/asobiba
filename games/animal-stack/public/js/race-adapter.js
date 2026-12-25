/**
 * オンライン（同じ順番の動物で、たくさん積む）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシード（同じ順番の動物）で、ひとりの塔を積む。台に残った数で並び、落としたらそこで確定する（数は残る）
 * 記録は文字列で、1回の置き方が「位置,向き;」。物理は四則と平方根だけなので、端末とサーバーで同じ結果になる
 * CPU はひとり用と同じ考え方で、試す量を少なくする
 */

import { createGame, applyCommand, settle, stacked } from './game.js';
import { chooseMove, cloneGame } from './cpu-player.js';

export const RACE_MINUTES = [3, 5];

export const raceSettingsOptions = [
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}匹 ${measure.height}cm`;

const MAX_DROPS = 80;
const LOG = /^(?:(?:0|-?[1-9]\d{0,2}),(?:[0-9]|1\d|2[0-3]);)*$/;

// 始めに CPU の分をまとめて打つので、ひとり用より少なく試す
const CPU_LIMITS = {
    easy: { tries: 0, budget: 0, jitter: 0 },
    normal: { tries: 5, budget: 6000, jitter: 8 },
    strong: { tries: 12, budget: 14000, jitter: 0 }
};
const CPU_MS = 7000;

// サーバーは記録が届くたびに作り直すので、直前に作った形を覚えて、続きから落とす
const memo = new Map();
const MEMO_SIZE = 12;

function remember(key, game) {
    memo.delete(key);
    memo.set(key, cloneGame(game));
    if (memo.size > MEMO_SIZE) memo.delete(memo.keys().next().value);
}

const adapter = {
    order: 'score',
    maxLogChars: 800,

    settings: {
        defaults: () => ({ minutes: 3 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed }) => createGame({ mode: 'solo', seed }),

    logOf: (game) => game.log.map(c => `${c.x},${c.r};`).join(''),

    replay({ seed, log }) {
        if (typeof log !== 'string' || !LOG.test(log)) throw new Error('記録の形が違います');
        const drops = log.split(';').slice(0, -1);
        if (drops.length > MAX_DROPS) throw new Error('記録が長すぎます');
        let game = createGame({ mode: 'solo', seed });
        let done = 0;
        for (let n = drops.length; n > 0; n--) {
            const known = memo.get(`${game.seed}:${drops.slice(0, n).join(';')}`);
            if (!known) continue;
            game = cloneGame(known);
            done = n;
            break;
        }
        for (const drop of drops.slice(done)) {
            const [x, r] = drop.split(',').map(Number);
            if (!applyCommand(game, { type: 'drop', x, r })) throw new Error('記録に正しくない操作があります');
            settle(game);
        }
        if (drops.length) remember(`${game.seed}:${drops.join(';')}`, game);
        return game;
    },

    // 落ちている途中の1匹は、静まるまで数えない
    measure(game) {
        const count = game.moving ? game.bodies.length - 1 : stacked(game);
        return { score: count, height: Math.round(game.height / 10), done: Boolean(game.over), cleared: false };
    },

    cpu: {
        step(game, { level, random }) {
            if (game.over || game.log.length >= MAX_DROPS) return false;
            const move = chooseMove(game, level, CPU_LIMITS);
            // 席ごとに少し違う置き方にする
            const x = level === 'strong' ? move.x : move.x + Math.round((random() - 0.5) * 10) || 0;
            if (!applyCommand(game, { type: 'drop', x, r: move.r })) return false;
            settle(game);
            return true;
        },
        msPerStep: () => CPU_MS
    }
};

export default adapter;
