/**
 * オンライン（同じ配牌で上がりの早さを競う）のための、モンテカルロのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの配牌を、制限時間のあいだ遊ぶ。上がった人を早い順に、上がれなかった人は取った札の枚数の多い順に並ぶ
 * 取れる組がなくなったら（行き詰まり）、その枚数で確定する（measure.done は上がりだけ。確定は端末が race.finish() で送る）
 * 記録は操作の列を短い文字にした配列：2枚を取る '<場の番号 a><場の番号 b>'（番号 0〜24 を a〜y の1字にして、小さいほうを先に。'ab'・'fg'）
 * 山札の並びは、シードから端末で分かる（不正は防がない。docs/online-solo-race.md）
 * 解ける配置だけ・ヒント・元に戻す・今日の問題は、オンラインでは使わない（全員に同じ条件で配るため）
 * CPU は、ソルバーが最初に調べる手（firstChoice）を打つ（やさしいは 35%、ふつうは 8% の確率でできる手からでたらめに選ぶ）。1手で2枚減るので、そのまま止まる
 */

import { createGame, applyCommand, legalCommands, removedCount, DECK, SLOTS } from './game.js';
import { firstChoice } from './solver.js';

export const RACE_MINUTES = [5, 10, 15];

export const raceSettingsOptions = [
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => (measure.cleared ? `上がり（${measure.moves}手）` : `${measure.score}/${DECK}枚`);

// ---- 記録の文字 ----

const LETTERS = 'abcdefghijklmnopqrstuvwxy'; // 場の番号 0〜24
const TOKEN = /^[a-y]{2}$/;

export function encodeCommand(command) {
    return `${LETTERS[command.a]}${LETTERS[command.b]}`;
}

// 小さいほうを先にした形だけを受ける（同じ手の書き方を1つにする）
export function decodeCommand(token) {
    if (typeof token !== 'string' || !TOKEN.test(token)) throw new Error('記録の形が違います');
    const a = LETTERS.indexOf(token[0]);
    const b = LETTERS.indexOf(token[1]);
    if (a >= b || b >= SLOTS) throw new Error('記録の形が違います');
    return { type: 'remove', a, b };
}

const adapter = {
    order: 'clear',
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ minutes: 10 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed }) => createGame({ seed }),

    // 正しくない手（取れない組・上がったあとの手・知らない文字）が混じった記録は、投げる
    replay({ seed, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = createGame({ seed });
        for (const token of log) {
            const result = applyCommand(game, decodeCommand(token));
            if (!result.ok) throw new Error(`再現できない操作: ${token}（${result.error}）`);
        }
        return game;
    },

    logOf: (game) => game.commands.map(encodeCommand),

    // 進み：取った札の枚数（上がりは 52）。done は上がりだけ。取れる組がなくなったら、画面が race.finish() で確定を送る（ui.js）。moves は上がったときの手数の表示用
    measure: (game) => ({ score: removedCount(game), done: game.won, cleared: game.won, moves: game.commands.length }),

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
        // 1手にかかる時間（ミリ秒）。取れる組を探す時間がかかる
        msPerStep: (level) => ({ easy: 2400, normal: 1600, strong: 1000 })[level] ?? 1600
    }
};

export default adapter;
