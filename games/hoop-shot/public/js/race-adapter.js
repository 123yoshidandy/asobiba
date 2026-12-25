/**
 * オンライン（同じ10本の場所で得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 */

import { LEVELS, LEVEL_LABELS, RULES, SPEED, SPOTS, createGame, applyCommand, step, idealPower } from './game.js';

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) }
];
export const formatMeasure = (measure) => `${measure.score}点`;

// spread：ねらいのぶれ（強さ）と向き（ラジアン）
const CPU = { easy: [0.09, 0.09], normal: [0.05, 0.05], strong: [0.025, 0.025] };

// 投げた球が落ちて、次を投げられるまで進める
const settle = (game) => { while (game.phase === 'play' && game.sub !== 'aim') step(game); };

const adapter = {
    order: 'score',
    seedless: true,     // 投げる場所は決まっていて、乱数を使わない
    maxLogChars: 4000,

    settings: {
        defaults: () => ({ difficulty: 'normal' }),
        validate(next) {
            if (!LEVELS.includes(next.difficulty)) throw new Error('難しさの指定が正しくありません');
            return { difficulty: next.difficulty };
        }
    },

    timeLimitMs: () => 180000,

    create: ({ settings }) => createGame({ level: settings.difficulty, seed: 1 }),

    // 飛んでいる球の1本は、落ちてから記録に入れる
    logOf(game) {
        const shots = game.log.map(([, power, aim]) => [power, aim]);
        return game.phase === 'play' && game.sub !== 'aim' ? shots.slice(0, -1) : shots;
    },

    replay({ settings, log }) {
        if (!Array.isArray(log) || log.length > SPOTS.length) throw new Error('記録の形が違います');
        const game = adapter.create({ settings });
        for (const shot of log) {
            if (!Array.isArray(shot) || shot.length !== 2 || !applyCommand(game, { type: 'shot', power: shot[0], aim: shot[1] })) throw new Error('記録の操作が正しくありません');
            settle(game);
        }
        return game;
    },

    measure: (game) => ({
        score: game.score[0], shots: game.shots[0].length, done: game.phase !== 'play',
        cleared: game.phase !== 'play' && game.score[0] >= RULES[game.level].target
    }),

    cpu: {
        step(game, { level, random }) {
            if (game.phase !== 'play' || game.sub !== 'aim') return false;
            const [power, aim] = CPU[level] ?? CPU.normal;
            const noise = () => random() + random() - 1;
            const p = Math.max(0, Math.min(1, idealPower(game.shot) + noise() * power * 5.5 / SPEED.range));
            applyCommand(game, { type: 'shot', power: Math.round(p * 1000), aim: Math.round(noise() * aim * 1000) });
            settle(game);
            return true;
        },
        msPerStep: (level) => (level === 'strong' ? 4000 : 5000)
    }
};

export default adapter;
