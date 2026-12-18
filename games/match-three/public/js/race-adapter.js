/**
 * オンライン（同じ盤で競う）のための、ジュエルパズルのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの盤・同じ新しい宝石の出かたで、スコアアタック（30手）を遊び、30手を終えるか、制限時間まで進み、
 * そのときの得点の多い順に並ぶ。タイムアタック（端末の時計が記録に入る）とミッションは使わない
 * 記録は入れ替えの列（文字列 'x1y1x2y2'。0〜7 の4桁）。元に戻った手（何も消えない入れ替え）は記録に入らない
 * CPU は、消せる入れ替えのうち、ヒントと同じ評価（たくさん消える・特別な宝石ができる）で選ぶ（やさしいはでたらめが多い）
 */

import { createGame, applyCommand, findMoves, suggest, SIZE } from './game.js';

export const RACE_MINUTES = [3, 5, 10];

export const raceSettingsOptions = [
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => `${measure.score.toLocaleString('ja-JP')}点・${measure.moves}手`;

const MOVE_PATTERN = new RegExp(`^[0-${SIZE - 1}]{4}$`);

const adapter = {
    order: 'score',

    settings: {
        defaults: () => ({ minutes: 5 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed }) => createGame({ seed, mode: 'score' }),

    // 入れ替えの列だけを受ける。形が違う文字・隣り合わない入れ替え・何も消えない入れ替え・終わったあとの手は断る
    replay({ seed, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = createGame({ seed, mode: 'score' });
        for (const item of log) {
            if (typeof item !== 'string' || !MOVE_PATTERN.test(item)) throw new Error('知らない操作が含まれています');
            const [x1, y1, x2, y2] = item.split('').map(Number);
            if (!applyCommand(game, { type: 'move', x1, y1, x2, y2, t: null }).ok) throw new Error('記録に正しくない操作があります');
        }
        return game;
    },

    logOf: (game) => game.log.map(({ x1, y1, x2, y2 }) => `${x1}${y1}${x2}${y2}`),

    // 終わりは、決めた手数を使い切ったとき
    measure: (game) => ({ score: game.score, done: game.over, cleared: false, moves: game.moves, chain: game.maxChain }),

    cpu: {
        step(game, { level, random }) {
            if (game.over) return false;
            const moves = findMoves(game.board);
            if (!moves.length) return false;
            const pickRandom = () => moves[Math.floor(random() * moves.length)];
            const sloppy = level === 'easy' ? 0.6 : level === 'normal' ? 0.25 : 0;
            const move = random() < sloppy ? pickRandom() : (suggest(game) ?? pickRandom());
            return applyCommand(game, { type: 'move', ...move, t: null }).ok;
        },
        // 1手（入れ替えと、消える・落ちるのあとの次の手）にかかる時間（ミリ秒）
        msPerStep: (level) => ({ easy: 4200, normal: 3000, strong: 2200 })[level] ?? 3000
    }
};

export default adapter;
