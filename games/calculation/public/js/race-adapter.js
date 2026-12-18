/**
 * オンライン（同じ配牌で上がりの早さを競う）のための、カルキュレーションのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの配牌を、制限時間のあいだ遊ぶ。上がった人を早い順に、上がれなかった人は組札に置いた札の枚数（土台の4枚は数えない）の多い順に並ぶ
 * 山札がなくなって、動かせる手がなくなったら（行き詰まり）、その枚数で確定する
 * 記録は操作の列を短い文字にした配列：'<元><先>'（元は山札 's'・控え 'w0'〜'w3'。先は組札 'f0'〜'f3'・控え 'w0'〜'w3'。'sw1'・'w2f0'。組札へは「置ける組札のうち一番小さいもの」に決まった番号で書く）
 * 山札の並びは、シードから端末で分かる（不正は防がない。docs/online-solo-race.md）
 * 解ける配置だけ・ヒント・元に戻す・今日の問題は、オンラインでは使わない（全員に同じ条件で配るため）
 * CPU は、ソルバーが最初に調べる手（firstChoice）を打つ（やさしいは 35%、ふつうは 8% の確率でできる手からでたらめに選ぶ）。山札か控えの札が減る手だけなので、そのまま止まる
 */

import { createGame, applyCommand, legalCommands, FOUNDATIONS, SUITS, RANKS } from './game.js';
import { firstChoice } from './solver.js';

export const RACE_MINUTES = [5, 10, 15];
// 組札に置く札の数（土台の4枚をのぞく。上がりは 48）
export const TOTAL_CARDS = SUITS * RANKS - FOUNDATIONS;

export const raceSettingsOptions = [
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => (measure.cleared ? `上がり（${measure.moves}手）` : `${measure.score}/${TOTAL_CARDS}枚`);

// ---- 記録の文字 ----

const MOVE_TOKEN = /^(s|w[0-3])([fw][0-3])$/;

export function encodeCommand(command) {
    return `${command.from}${command.to}`;
}

export function decodeCommand(token) {
    const match = typeof token === 'string' ? MOVE_TOKEN.exec(token) : null;
    if (!match) throw new Error('記録の形が違います');
    return { type: 'move', from: match[1], to: match[2] };
}

// 組札に置いた札の枚数（土台の4枚をのぞく）
const placedCount = (game) => game.foundations.reduce((sum, pile) => sum + pile.length, 0) - FOUNDATIONS;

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

    // 正しくない手（動かせない手・上がったあとの手・知らない文字）が混じった記録は、投げる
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

    // 進み：組札に置いた札の枚数（上がりは 48）。動かせる手がなくなったら、そこで終わり。moves は上がったときの手数の表示用
    measure: (game) => ({ score: placedCount(game), done: game.won || legalCommands(game).length === 0, cleared: game.won, moves: game.commands.length }),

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
        msPerStep: (level) => ({ easy: 1800, normal: 1100, strong: 700 })[level] ?? 1100
    }
};

export default adapter;
