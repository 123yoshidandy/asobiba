/**
 * オンライン（同じ5面を解いて競う）のための、solo-race-kit の adapter（DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードで選んだ5面を順に解く。解いた面の数、次に星の数で並ぶ（同じなら早い人）。解けない面は飛ばせる
 * 記録は、面ごとに「解いた線」か「飛ばした 0」の並び。サーバーは線を落とし直して、ゴールしたことを確かめる
 * 線は1点を3文字に詰め、線の間を「.」で区切った文字列にする（座標は整数なので、戻しても同じ値）。
 * いちばん長い記録（5面×12本×120点）が約21,700字で、上限と1回の送信（32KB）に収まる
 * CPU は面ごとの解ける線の例を使う（弱いほど遅く、飛ばすことがある）
 */

import { LEVELS, LEVEL_LABELS, H, stageData } from './game.js';
import { RACE_STAGES, createRaceGame, raceOver, advance, solves } from './race.js';

export const RACE_MINUTES = [3, 5];

export const raceSettingsOptions = [
    { key: 'difficulty', label: '難しさ', options: LEVELS.map(id => ({ value: id, label: LEVEL_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

export const formatMeasure = (measure) => `${measure.clears}面 ★${measure.stars}`;

// skip：飛ばす割合 / ms：1面にかける時間
const CPU = {
    easy: { skip: 0.45, ms: 50000 },
    normal: { skip: 0.2, ms: 38000 },
    strong: { skip: 0.05, ms: 26000 }
};

// 1点は x * (H + 1) + y を、64進の3文字にする
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function encodeStrokes(strokes) {
    return strokes.map(points => points.map(([x, y]) => {
        const v = x * (H + 1) + y;
        return DIGITS[v >> 12] + DIGITS[(v >> 6) & 63] + DIGITS[v & 63];
    }).join('')).join('.');
}

// 形が違えば null（座標が盤の中かは solves で確かめる）
export function decodeStrokes(text) {
    if (typeof text !== 'string' || !/^(?:[\w-]{3})+(?:\.(?:[\w-]{3})+)*$/.test(text)) return null;
    return text.split('.').map(part => part.match(/.{3}/g).map((code) => {
        const v = [...code].reduce((sum, c) => sum * 64 + DIGITS.indexOf(c), 0);
        return [Math.floor(v / (H + 1)), v % (H + 1)];
    }));
}

const adapter = {
    order: 'score',
    maxLogChars: 30000,

    settings: {
        defaults: () => ({ difficulty: 'normal', minutes: 3 }),
        validate(next) {
            if (!LEVELS.includes(next.difficulty)) throw new Error('難しさの指定が正しくありません');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { difficulty: next.difficulty, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createRaceGame(settings.difficulty, seed),

    logOf: (game) => game.race.entries.map(entry => (entry ? encodeStrokes(entry) : 0)),

    replay({ seed, settings, log }) {
        if (!Array.isArray(log) || log.length > RACE_STAGES) throw new Error('記録の形が違います');
        const game = adapter.create({ seed, settings });
        for (const code of log) {
            const entry = code === 0 ? 0 : decodeStrokes(code);
            if (entry !== 0 && !solves(game.level, game.stage, entry)) throw new Error('記録の線では解けません');
            advance(game, entry);
        }
        return game;
    },

    measure: (game) => ({
        score: game.race.clears * 100 + game.race.stars,
        clears: game.race.clears,
        stars: game.race.stars,
        done: raceOver(game),
        cleared: game.race.clears >= RACE_STAGES
    }),

    cpu: {
        step(game, { level, random }) {
            if (raceOver(game)) return false;
            const setting = CPU[level] ?? CPU.normal;
            const { solution } = stageData(game.level, game.stage);
            return advance(game, random() >= setting.skip && solves(game.level, game.stage, solution) ? solution : 0);
        },
        msPerStep: (level) => (CPU[level] ?? CPU.normal).ms
    }
};

export default adapter;
