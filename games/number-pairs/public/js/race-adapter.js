/**
 * オンライン（同じ数字の並びで競う）のための、数字の組消しのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義と、画面（online.js）の両方が使う
 *
 * 全部消した人を早い順に、消せなかった人は得点の多い順に並ぶ。戻す・ヒントは使わない（手詰まりになったら、その得点で確定する）
 * 記録は文字列の列（組は 'a-b'、書き足しは '+'）
 */

import { LEVELS, LEVEL_LABELS, createGame, applyCommand, pairsOf, canAdd, stuck, removePair, normalizeLevel } from './game.js';

export const RACE_MINUTES = [3, 5, 10];

export const raceSettingsOptions = [
    { key: 'level', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => (measure.cleared ? '全部消した' : `${measure.score}点`);

const adapter = {
    order: 'clear',

    settings: {
        defaults: () => ({ level: 'normal', minutes: 5 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!LEVELS.includes(next.level)) throw new Error('難しさの指定が正しくありません');
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { level: next.level, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame({ seed, level: normalizeLevel(settings.level) }),

    // 戻す・終えるは受け付けない
    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = adapter.create({ seed, settings });
        for (const entry of log) {
            const pair = typeof entry === 'string' ? /^(\d{1,3})-(\d{1,3})$/.exec(entry) : null;
            const command = entry === '+' ? { type: 'add' } : pair && { type: 'pair', a: Number(pair[1]), b: Number(pair[2]) };
            if (!command || !applyCommand(game, command)) throw new Error('記録に正しくない操作があります');
        }
        return game;
    },

    logOf: (game) => game.log.map(([type, a, b]) => (type === 'pair' ? `${a}-${b}` : '+')),

    measure: (game) => ({ score: game.score, done: game.phase !== 'play' || stuck(game), cleared: game.won, left: game.cells.filter(Boolean).length }),

    cpu: {
        step(game, { level, random }) {
            if (game.phase !== 'play') return false;
            const pairs = pairsOf(game.cells);
            if (!pairs.length) return canAdd(game) && applyCommand(game, { type: 'add' });
            // つよいは行が消える組・組が多く残る組を選ぶ。ふつうは半分、やさしいはでたらめ
            let [a, b] = pairs[Math.floor(random() * pairs.length)];
            if (level === 'strong' || (level === 'normal' && random() < 0.5)) {
                let best = -Infinity;
                for (const [x, y] of pairs) {
                    const next = removePair(game.cells, x, y);
                    const value = next.rows * 1000 + pairsOf(next.cells).length * 10 + random();
                    if (value > best) {
                        best = value;
                        [a, b] = [x, y];
                    }
                }
            }
            return applyCommand(game, { type: 'pair', a, b });
        },
        msPerStep: (level) => ({ easy: 4500, normal: 3000, strong: 2200 }[level] ?? 3000)
    }
};

export default adapter;
