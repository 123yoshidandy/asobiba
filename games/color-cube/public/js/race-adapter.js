/**
 * オンライン（同じ混ぜ方の立体を、早くそろえる）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードで混ぜた形から始める。そろえた人を早い順に、そろえていない人は色のまとまり（各面のいちばん多い色の数の合計）で並べる
 * 記録は文字列で、手は U R F D L B（反対回りは小文字）、戻すは -。ヒントはオンラインでは使えない
 * CPU は完成までの手順を1手ずつ回す（弱いほど遅く、寄り道する）
 */

import Game, { LEVELS, LEVEL_LABELS } from './game.js';
import { FACES, MOVES, SIZES } from './cube.js';

export const RACE_MINUTES = [3, 5, 10];

export const raceSettingsOptions = [
    { key: 'size', label: '大きさ', options: SIZES.map(n => ({ value: n, label: `${n}×${n}×${n}` })) },
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => (measure.cleared ? `完成 ${measure.moves}手` : `${measure.score}ます ${measure.moves}手`);

const MAX_MOVES = 2000;
const LOG = /^[URFDLBurfdlb-]*$/;
const charOf = (command) => (command.type === 'undo' ? '-' : command.move.length > 1 ? command.move[0].toLowerCase() : command.move);
const commandOf = (c) => (c === '-' ? { type: 'undo' } : { type: 'turn', move: c === c.toUpperCase() ? c : `${c.toUpperCase()}'` });

// 各面で、いちばん多い色の数の合計
export function gathered(colors, n) {
    const size = n * n;
    return FACES.reduce((sum, _, f) => {
        const face = colors.slice(f * size, (f + 1) * size);
        return sum + Math.max(...FACES.map((__, c) => face.filter(v => v === c).length));
    }, 0);
}

// detour：でたらめに回す割合 / ms：1手にかける時間
const CPU = {
    easy: { detour: 0.3, ms: 7000 },
    normal: { detour: 0.12, ms: 4500 },
    strong: { detour: 0, ms: 2500 }
};

const adapter = {
    order: 'clear',
    maxLogChars: MAX_MOVES + 16,

    settings: {
        defaults: () => ({ size: 2, difficulty: 'normal', minutes: 5 }),
        validate(next) {
            const size = Number(next.size);
            const minutes = Number(next.minutes);
            if (!SIZES.includes(size)) throw new Error('大きさの指定が正しくありません');
            if (!LEVELS.includes(next.difficulty)) throw new Error('難しさの指定が正しくありません');
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { size, difficulty: next.difficulty, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => new Game({ n: settings.size, level: settings.difficulty, seed }),

    logOf: (game) => game.commands.filter(c => c.type !== 'hint').map(charOf).join(''),

    replay({ seed, settings, log }) {
        if (typeof log !== 'string' || log.length > MAX_MOVES || !LOG.test(log)) throw new Error('記録の形が違います');
        const game = adapter.create({ seed, settings });
        for (const c of log) if (!game.applyCommand(commandOf(c))) throw new Error('記録に正しくない操作があります');
        return game;
    },

    measure: (game) => ({ score: gathered(game.colors, game.n), moves: game.moves, done: game.solved, cleared: game.solved }),

    cpu: {
        step(game, { level, random }) {
            if (game.solved || game.commands.length >= MAX_MOVES) return false;
            const { detour } = CPU[level] ?? CPU.normal;
            const move = random() < detour ? MOVES[Math.floor(random() * MOVES.length)] : game.solution()[0];
            return game.applyCommand({ type: 'turn', move });
        },
        msPerStep: (level) => (CPU[level] ?? CPU.normal).ms
    }
};

export default adapter;
