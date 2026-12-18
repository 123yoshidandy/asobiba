/**
 * オンライン（同じ配牌の1ホールで、場に残る札の少なさを競う）のための、ゴルフ・ソリティアのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの1ホール（A と K をつなぐかは設定）を、制限時間のあいだ遊ぶ。場に残った札が少ない順に並ぶ（同じ枚数なら先にその枚数になった人が上）
 * 上がったとき、山札がなくなって取れる札もなくなったとき（行き詰まり）は、その枚数で確定する
 * 「少ないほどよい」は、取った場札の枚数（score。多いほどよい）にして、共通部品の 'score' 順（高い順）にそのまま乗せる（残り = 35 - score）
 * 記録は操作の列を短い文字にした配列：山札をめくる 'd'、列の一番下の札を取る 't<列>'（'t0'〜't6'）
 * 山札の並びは、シードから端末で分かる（不正は防がない。docs/online-solo-race.md）
 * 解ける配置だけ・ヒント・元に戻す・今日の問題・9ホールのラウンドは、オンラインでは使わない（全員に同じ条件で配るため。オンラインは1ホール）
 * CPU は、ソルバーが最初に調べる手（firstChoice）を打つ（やさしいは 35%、ふつうは 8% の確率でできる手からでたらめに選ぶ）。取るかめくるたびに札が減るので、そのまま止まる
 */

import { createGame, applyCommand, legalCommands, isFinished, removedCount, remainingCount, TABLEAU_SIZE, COLUMNS } from './game.js';
import { firstChoice } from './solver.js';

export const RACE_MINUTES = [3, 5, 10];

export const raceSettingsOptions = [
    { key: 'wrap', label: 'A と K', options: [{ value: false, label: 'つながない' }, { value: true, label: 'つなぐ' }] },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => (measure.cleared ? '上がり（残り0枚）' : `残り${TABLEAU_SIZE - measure.score}枚`);

// ---- 記録の文字 ----

const TAKE_TOKEN = /^t([0-6])$/;

export function encodeCommand(command) {
    return command.type === 'draw' ? 'd' : `t${command.col}`;
}

export function decodeCommand(token) {
    if (token === 'd') return { type: 'draw' };
    const match = typeof token === 'string' ? TAKE_TOKEN.exec(token) : null;
    if (!match || Number(match[1]) >= COLUMNS) throw new Error('記録の形が違います');
    return { type: 'take', col: Number(match[1]) };
}

const adapter = {
    order: 'score',
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ wrap: false, minutes: 5 }),
        validate(next) {
            if (typeof next.wrap !== 'boolean') throw new Error('A と K は「つなぐ」か「つながない」から選んでください');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { wrap: next.wrap, minutes };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame({ seed, wrap: settings.wrap }),

    // 正しくない手（取れない札・上がったあとの手・知らない文字）が混じった記録は、投げる
    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = createGame({ seed, wrap: settings.wrap });
        for (const token of log) {
            const result = applyCommand(game, decodeCommand(token));
            if (!result.ok) throw new Error(`再現できない操作: ${token}（${result.error}）`);
        }
        return game;
    },

    logOf: (game) => game.commands.map(encodeCommand),

    // 取った場札の枚数（上がりは 35）。上がるか行き詰まったら終わり。left は残りの枚数
    measure: (game) => ({ score: removedCount(game), done: isFinished(game), cleared: game.won, left: remainingCount(game), moves: game.commands.length }),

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
