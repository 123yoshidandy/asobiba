/**
 * オンライン（同じ配牌で上がりの早さを競う）のための、カップルのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じ配牌（場46枚と山札6枚）を、制限時間のあいだ遊ぶ。全部取って上がった人を早い順に、上がれなかった人は取った札の枚数の多い順に並ぶ
 * 記録は操作の列を短い文字にした配列：場の2枚を取る 'p<小さいセル>-<大きいセル>'、今の札と場の札を取る 't<セル>'、今の札を置く 'l<セル>'（例 'p3-10'・'t5'・'l12'）
 * 配牌は、シードと難しさから決まる「必ず解ける配置」（levelSeed。どの端末でも同じ。解けない配置で詰ませない）。山札の6枚は最初から全部表向き
 * ヒント・元に戻すは、オンラインでは使わない（全員に同じ条件で配るため）
 * CPU は、ソルバーが最初に調べる手（firstChoice）を打つ（やさしいは 35%、ふつうは 8% の確率でできる手からでたらめに選ぶ）。1手ごとに札か山札が減るので、必ず止まる
 */

import { createGame, applyCommand, legalCommands, CARDS, CELLS } from './game.js';
import { firstChoice, solvableSeed, levelSeed, DIFFICULTIES, DEFAULT_DIFFICULTY } from './solver.js';

export const RACE_MINUTES = [3, 5, 10];

export const raceSettingsOptions = [
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) },
    { key: 'difficulty', label: '難しさ', options: DIFFICULTIES.map(level => ({ value: level.id, label: level.label })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => (measure.cleared ? `上がり（${measure.moves}手）` : `${measure.score}/${CARDS}枚`);

// ---- 記録の文字 ----

const CELL = '(0|[1-9]\\d?)';
const PAIR_TOKEN = new RegExp(`^p${CELL}-${CELL}$`);
const CELL_TOKEN = new RegExp(`^([tl])${CELL}$`);

export function encodeCommand(command) {
    if (command.type === 'pair') return `p${command.a}-${command.b}`;
    return `${command.type === 'take' ? 't' : 'l'}${command.cell}`;
}

export function decodeCommand(token) {
    if (typeof token !== 'string') throw new Error('記録の形が違います');
    const pair = PAIR_TOKEN.exec(token);
    if (pair) {
        const [a, b] = [Number(pair[1]), Number(pair[2])];
        if (a >= b || b >= CELLS) throw new Error('記録の形が違います');
        return { type: 'pair', a, b };
    }
    const one = CELL_TOKEN.exec(token);
    if (!one || Number(one[2]) >= CELLS) throw new Error('記録の形が違います');
    return { type: one[1] === 't' ? 'take' : 'place', cell: Number(one[2]) };
}

// 動かせる手が1つもない（取れる組も、置ける空きもない）
const isStuck = (game) => !game.won && legalCommands(game).length === 0;

// 取った札の枚数（上がりは 52）
const removedCount = (game) => CARDS - game.stock.length - game.field.filter(card => card !== null).length;

// 配牌。設定に難しさがない部屋（難しさを足す前に始めた対戦）は、難しさを問わない配置のまま
const deal = (seed, settings) => createGame({ seed: settings?.difficulty ? levelSeed(seed, settings.difficulty) : solvableSeed(seed) });

const adapter = {
    order: 'clear',
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ minutes: 5, difficulty: DEFAULT_DIFFICULTY }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            const difficulty = next.difficulty ?? DEFAULT_DIFFICULTY;
            if (!DIFFICULTIES.some(level => level.id === difficulty)) throw new Error('難しさが正しくありません');
            return { minutes, difficulty };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => deal(seed, settings),

    // 正しくない手（取れない組・置けない場所・上がったあとの手・知らない文字）が混じった記録は、投げる
    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = deal(seed, settings);
        for (const token of log) {
            const result = applyCommand(game, decodeCommand(token));
            if (!result.ok) throw new Error(`再現できない操作: ${token}（${result.error}）`);
        }
        return game;
    },

    logOf: (game) => game.commands.map(encodeCommand),

    // 進み：取った札の枚数。上がるか、動かせる手がなくなったら、そこで終わり。moves は上がったときの手数の表示用
    measure: (game) => ({ score: removedCount(game), done: game.won || isStuck(game), cleared: game.won, moves: game.commands.length }),

    cpu: {
        step(game, { level, random }) {
            if (game.won) return false;
            let command = null;
            if (random() < (({ easy: 0.35, normal: 0.08 })[level] ?? 0)) {
                const moves = legalCommands(game);
                command = moves[Math.floor(random() * moves.length)] ?? null;
            }
            command ??= firstChoice(game);
            if (!command) return false;
            return applyCommand(game, command).ok;
        },
        // 1手にかかる時間（ミリ秒）
        msPerStep: (level) => ({ easy: 7000, normal: 4500, strong: 3000 })[level] ?? 4500
    }
};

export default adapter;
