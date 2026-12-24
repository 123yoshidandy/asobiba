/**
 * オンライン（同じ絵で競う）のための、間違い探しのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義と、画面（online.js）の両方が使う
 *
 * 全部見つけた人を早い順に、ほかは見つけた数の多い順に並ぶ。ヒントは使わない
 * 記録は押した所の列（'x,y'。当たりも、はずれも）
 */

import { W, H, LEVELS, createGame, applyCommand, diffAt, levelOf } from './game.js';

export const RACE_MINUTES = [3, 5, 10];

export const raceSettingsOptions = [
    { key: 'level', label: '難しさ', options: Object.entries(LEVELS).map(([id, conf]) => ({ value: id, label: conf.name })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => (measure.cleared ? '全部見つけた' : `${measure.score}/${measure.total}`);

const round = (value) => Math.round(value * 10) / 10;
const MISS_RATE = { easy: 0.3, normal: 0.15, strong: 0.05 };

const adapter = {
    order: 'clear',

    settings: {
        defaults: () => ({ level: 'normal', minutes: 5 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!Object.hasOwn(LEVELS, next.level)) throw new Error('難しさの指定が正しくありません');
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { level: next.level, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame(seed, levelOf(settings.level)),

    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = adapter.create({ seed, settings });
        for (const entry of log) {
            const match = typeof entry === 'string' ? /^(\d{1,3}(?:\.\d)?),(\d{1,3}(?:\.\d)?)$/.exec(entry) : null;
            const result = match && applyCommand(game, { type: 'tap', x: Number(match[1]), y: Number(match[2]) });
            if (!result || result.type === 'again') throw new Error('記録に正しくない操作があります');
        }
        return game;
    },

    logOf: (game) => game.log.filter(command => command.type === 'tap').map(command => `${command.x},${command.y}`),

    measure: (game) => ({
        score: game.found.length,
        done: game.phase === 'clear',
        cleared: game.phase === 'clear',
        misses: game.misses,
        total: game.scene.diffs.length
    }),

    cpu: {
        step(game, { level, random }) {
            if (game.phase !== 'play') return false;
            if (random() < (MISS_RATE[level] ?? MISS_RATE.normal)) {
                for (let i = 0; i < 20; i++) {
                    const x = round(random() * W);
                    const y = round(random() * H);
                    if (diffAt(game.scene, x, y) < 0) return Boolean(applyCommand(game, { type: 'tap', x, y }));
                }
            }
            const left = game.scene.diffs.filter((_, i) => !game.found.includes(i));
            const box = left[Math.floor(random() * left.length)].regions[0];
            const x = round(Math.min(W, Math.max(0, box.x + box.w / 2)));
            const y = round(Math.min(H, Math.max(0, box.y + box.h / 2)));
            return Boolean(applyCommand(game, { type: 'tap', x, y }));
        },
        msPerStep: (level) => ({ easy: 14000, normal: 9000, strong: 6000 }[level] ?? 9000)
    }
};

export default adapter;
