/**
 * オンライン（同じ問題で得点を競う）のための、影はどれのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義と、画面（online.js）の両方が使う
 *
 * 全員が同じ10問を解き、得点（早いほど高い）で並ぶ
 * 記録は文字列の列（答えは '<かかった刻み>:<選んだ番号>'（時間切れは -1）、次の問題へ進むのは 'n'）
 */

import { FPS, LIMIT, LEVELS, LEVEL_LABELS, QUESTIONS, createGame, applyCommand, questionOf, normalizeLevel } from './game.js';
import { CPU_RULES } from './cpu-player.js';

export const RACE_MINUTES = [3, 5];

export const raceSettingsOptions = [
    { key: 'level', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.score}点（${measure.correct}/${measure.answered}）`;

// 答える（frames は、その問題にかけた刻み）
function pick(game, frames, choice) {
    if (game.phase !== 'play' || game.stage !== 'ask') return false;
    game.frame = frames;
    return applyCommand(game, { type: 'pick', choice });
}

const adapter = {
    order: 'score',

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

    create: ({ seed, settings }) => createGame({ seed, level: normalizeLevel(settings.level), cpu: 'none' }),

    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = adapter.create({ seed, settings });
        for (const entry of log) {
            if (entry === 'n') {
                if (!applyCommand(game, { type: 'next' })) throw new Error('記録に正しくない操作があります');
                continue;
            }
            const match = typeof entry === 'string' ? /^(\d{1,4}):(-1|\d)$/.exec(entry) : null;
            const frames = Number(match?.[1]);
            const choice = Number(match?.[2]);
            // 時間切れ（-1）は制限の刻みちょうど、選んだ答えは制限より前
            if (!match || (choice < 0 ? frames !== LIMIT : frames >= LIMIT) || !pick(game, frames, choice)) throw new Error('記録に正しくない操作があります');
        }
        return game;
    },

    logOf: (game) => game.log.map(([type, frames, choice]) => (type === 'pick' ? `${frames}:${choice}` : 'n')),

    measure: (game) => ({
        score: game.score,
        done: game.phase === 'over',
        cleared: game.phase === 'over' && game.correct === QUESTIONS,
        correct: game.correct,
        answered: game.index + (game.stage === 'show' ? 1 : 0)
    }),

    cpu: {
        // 1手は1問（答えて、次へ進む）。当たる割合と時間は、ひとりで遊ぶときの CPU と同じ
        step(game, { level, random }) {
            if (game.phase !== 'play') return false;
            if (game.stage === 'ask') {
                const rule = CPU_RULES[level] ?? CPU_RULES.normal;
                const question = questionOf(game, game.index);
                const frames = Math.round((rule.seconds[0] + random() * rule.seconds[1]) * FPS);
                const right = random() < rule.accuracy;
                pick(game, frames, right ? question.answer : (question.answer + 1) % question.choices.length);
            }
            return applyCommand(game, { type: 'next' });
        },
        msPerStep: (level) => ({ easy: 10000, normal: 7000, strong: 4800 }[level] ?? 7000)
    }
};

export default adapter;
