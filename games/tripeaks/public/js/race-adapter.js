/**
 * オンライン（同じ配牌で得点を競う）のための、トライピークスのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの配牌を、制限時間のあいだ遊ぶ。得点（連続・頂点・残りの山札のボーナス）の高い順に並ぶ（同じ得点なら先にその得点になった人が上）
 * 上がったとき、山札がなくなって取れる札もなくなったとき（行き詰まり）は、その得点で確定する
 * 記録は操作の列を短い文字にした配列：山札をめくる 'd'、場札を取る 't<番号>'（'t0'〜't27'）
 * 山札の並びは、シードから端末で分かる（不正は防がない。docs/online-solo-race.md）
 * 解ける配置だけ・ヒント・元に戻す・今日の問題は、オンラインでは使わない（全員に同じ条件で配るため）
 * CPU は、ソルバーが最初に調べる手（firstChoice）を打つ（やさしいは 35%、ふつうは 8% の確率でできる手からでたらめに選ぶ）。手は有限（取るかめくるたびに札が減る）なので、そのまま止まる
 */

import { createGame, applyCommand, legalCommands, isStuck, removedCount, SLOTS } from './game.js';
import { firstChoice } from './solver.js';

export const RACE_MINUTES = [3, 5, 10];

export const raceSettingsOptions = [
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => `${measure.score}点${measure.cleared ? '（上がり）' : ''}`;

// ---- 記録の文字 ----

const TAKE_TOKEN = /^t(0|[1-9]\d?)$/;

export function encodeCommand(command) {
    return command.type === 'draw' ? 'd' : `t${command.index}`;
}

export function decodeCommand(token) {
    if (token === 'd') return { type: 'draw' };
    const match = typeof token === 'string' ? TAKE_TOKEN.exec(token) : null;
    if (!match || Number(match[1]) >= SLOTS) throw new Error('記録の形が違います');
    return { type: 'take', index: Number(match[1]) };
}

const adapter = {
    order: 'score',
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ minutes: 5 }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed }) => createGame({ seed }),

    // 正しくない手（取れない札・上がったあとの手・知らない文字）が混じった記録は、投げる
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

    // 得点。上がるか行き詰まったら終わり。removed は取った場札の数（上がりは 28）
    measure: (game) => ({ score: game.score, done: game.won || isStuck(game), cleared: game.won, removed: removedCount(game), moves: game.commands.length }),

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
        msPerStep: (level) => ({ easy: 1800, normal: 1200, strong: 800 })[level] ?? 1200
    }
};

export default adapter;
