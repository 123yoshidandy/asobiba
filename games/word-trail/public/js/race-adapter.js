/**
 * オンライン（同じ盤で競う）のための、ことばなぞりのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義と、画面（online.js）の両方が使う
 *
 * 制限時間の中で、見つけた言葉の多い順に並ぶ。ヒントは使わない。記録は見つけた道の列（game.js の log）
 * CPU は、まだ見つけていない言葉を1手に1つ見つける。やさしいは短い言葉だけを、時間をかけて探す
 */

import { createGame, applyCommand, replay, normalizeSize, SIZES, SIZE_LABELS, totalOf } from './game.js';

export const RACE_MINUTES = [2, 3, 5];

export const raceSettingsOptions = [
    { key: 'size', label: '盤の大きさ', options: Object.keys(SIZES).map(value => ({ value, label: SIZE_LABELS[value] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}語`;

const adapter = {
    order: 'score',

    settings: {
        defaults: () => ({ size: 'normal', minutes: 3 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (normalizeSize(next.size) !== next.size) throw new Error('盤の大きさの指定が正しくありません');
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { size: next.size, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame({ seed, size: settings.size }),

    replay: ({ seed, settings, log }) => replay({ seed, size: settings.size, log }),

    logOf: (game) => [...game.log],

    measure: (game) => ({ score: game.found.length, done: game.done, cleared: game.found.length === totalOf(game), total: totalOf(game) }),

    cpu: {
        step(game, { level, random }) {
            if (game.done) return false;
            let left = Object.keys(game.answers).filter(key => !game.found.includes(key));
            if (level === 'easy') left = left.filter(key => key.length === 3);
            if (!left.length) return false;
            const key = left[Math.floor(random() * left.length)];
            return applyCommand(game, { type: 'find', path: game.answers[key] }).ok;
        },
        msPerStep: (level) => ({ easy: 20000, normal: 11000, strong: 6000 })[level] ?? 11000
    }
};

export default adapter;
