/**
 * オンライン（同じ面で得点を競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 */

import { LEVELS, LEVEL_LABELS, STAGES, AIM_MAX, createGame, applyCommand, runShot, targetsLeft } from './game.js';

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'stage', label: '面', options: [{ value: 0, label: 'おまかせ' }, ...Array.from({ length: STAGES }, (_, i) => ({ value: i + 1, label: `${i + 1}` }))] }
];
export const formatMeasure = (measure) => (measure.cleared ? `${measure.score}点（クリア）` : `${measure.score}点・残り${measure.targets}`);

// CPU が1発ごとに試す向きの数
const TRIES = { easy: 2, normal: 5, strong: 12 };

const copy = (game) => ({ ...game, pegs: game.pegs.slice(), log: [] });

const adapter = {
    order: 'score',
    maxLogChars: 4000,

    settings: {
        defaults: () => ({ difficulty: 'normal', stage: 0 }),
        validate(next) {
            const stage = Number(next.stage ?? 0);
            if (!LEVELS.includes(next.difficulty)) throw new Error('難しさの指定が正しくありません');
            if (!Number.isInteger(stage) || stage < 0 || stage > STAGES) throw new Error('面の指定が正しくありません');
            return { difficulty: next.difficulty, stage };
        }
    },

    timeLimitMs: () => 300000,

    // おまかせの面は、シードで決める
    create: ({ seed, settings }) => createGame(settings.stage || (seed % STAGES) + 1, settings.difficulty),

    // 飛んでいる玉の1発は、落ちてから記録に入れる
    logOf(game) {
        const shots = game.log.map(([, aim]) => aim);
        return game.phase === 'play' && game.ball ? shots.slice(0, -1) : shots;
    },

    replay({ seed, settings, log }) {
        if (!Array.isArray(log) || log.length > 200) throw new Error('記録の形が違います');
        const game = adapter.create({ seed, settings });
        for (const aim of log) {
            if (!applyCommand(game, { type: 'shoot', aim })) throw new Error('記録の操作が正しくありません');
            runShot(game);
        }
        return game;
    },

    measure: (game) => ({ score: game.score, targets: targetsLeft(game), done: game.phase !== 'play', cleared: game.phase === 'clear' }),

    cpu: {
        step(game, { level, random }) {
            if (game.phase !== 'play' || game.ball) return false;
            let best = null;
            for (let i = 0; i < (TRIES[level] ?? TRIES.normal); i++) {
                const aim = Math.floor(random() * (AIM_MAX * 2 + 1)) - AIM_MAX;
                const next = copy(game);
                applyCommand(next, { type: 'shoot', aim });
                runShot(next);
                const value = (next.phase === 'clear' ? 1e9 : 0) + (targetsLeft(game) - targetsLeft(next)) * 100000 + next.score - game.score;
                if (!best || value > best.value) best = { aim, value };
            }
            applyCommand(game, { type: 'shoot', aim: best.aim });
            runShot(game);
            return true;
        },
        msPerStep: () => 6000
    }
};

export default adapter;
