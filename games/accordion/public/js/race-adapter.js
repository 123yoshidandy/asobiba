/**
 * オンライン（同じ配牌で1山にする早さを競う）のための、アコーディオンのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの並びを、制限時間のあいだ遊ぶ。1山にした人を早い順に、1山にできなかった人（動かせる手がなくなった人も）は残った山が少ない順に並ぶ
 * 記録は操作の列を短い文字にした配列：山を動かす '<元の山の番号><a か b>'（'12a'＝12番の山をすぐ左へ、'30b'＝30番の山を3つ左へ。番号は動かす前の左からの順で、0 から数える）
 * 並びは、シードから端末で分かる（不正は防がない。docs/online-solo-race.md）
 * ヒント・元に戻す・ディール番号の指定・解ける配置だけの設定は、オンラインでは使わない（全員に同じ条件で配るため）
 * CPU は、始めにソルバー（solver.js の solve。調べる局面は一定の数まで）で1山にする手順を探し、見つかればそれを順に打つ（ソルバーは速いので、始めに1回だけ使う。強さは1手の時間で変える）
 * 手順が見つからないときは、ソルバーが最初に調べる手（firstChoice）を打つ（やさしいは 35%、ふつうは 8%、つよいは 3% の確率でできる手からでたらめに選ぶ）。1手ごとに山が1つ減るので、止まるのは動かせなくなったときだけ
 */

import { createGame, applyCommand, legalCommands, isStuck, CARDS } from './game.js';
import { solve, firstChoice } from './solver.js';

export const RACE_MINUTES = [3, 5, 10];

export const raceSettingsOptions = [
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => (measure.cleared ? `1山（${measure.moves}手）` : `残り${measure.piles}山`);

// ---- 記録の文字 ----

const MOVE_TOKEN = /^(\d{1,2})([ab])$/;

export function encodeCommand(command) {
    return `${command.from}${command.from - command.to === 3 ? 'b' : 'a'}`;
}

export function decodeCommand(token) {
    const match = typeof token === 'string' ? MOVE_TOKEN.exec(token) : null;
    if (!match) throw new Error('記録の形が違います');
    const from = Number(match[1]);
    return { type: 'move', from, to: from - (match[2] === 'b' ? 3 : 1) };
}

// CPU の手順を探すときに調べる局面の数の上限（同じ局面なら、どの端末でも同じ答えになる）
const CPU_SOLVE_NODES = 20000;

const adapter = {
    order: 'clear',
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

    // 正しくない手（重ねられない手・1山になったあとの手・知らない文字）が混じった記録は、投げる
    replay({ seed, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = createGame({ seed });
        for (const token of log) {
            const command = decodeCommand(token);
            const result = applyCommand(game, command);
            if (!result.ok) throw new Error(`再現できない操作: ${token}（${result.error}）`);
        }
        return game;
    },

    logOf: (game) => game.commands.map(encodeCommand),

    // 進み：山を重ねた数（1山なら 51）。piles は残った山の数、moves は表示用。動かせる手がなくなったら、そこで終わり
    measure: (game) => ({ score: CARDS - game.piles.length, piles: game.piles.length, done: game.won || isStuck(game), cleared: game.won, moves: game.commands.length }),

    cpu: {
        step(game, { level, random }) {
            if (game.won) return false;
            // 手順があって、そのとおりに進んでいるあいだは、順に打つ
            game.cpuPath ??= solve(game, { maxNodes: CPU_SOLVE_NODES }).commands.slice();
            while (game.cpuPath.length) {
                const next = game.cpuPath.shift();
                if (applyCommand(game, next).ok) return true;
                game.cpuPath = [];
            }
            let command = null;
            if (random() < (({ easy: 0.35, normal: 0.08, strong: 0.03 })[level] ?? 0)) {
                const moves = legalCommands(game);
                command = moves[Math.floor(random() * moves.length)] ?? null;
            }
            command ??= firstChoice(game);
            if (!command) return false;
            return applyCommand(game, command).ok;
        },
        // 1手にかかる時間（ミリ秒）。手順どおりに打つので、人より遅めにしてある（1山にするまで 51 手で、つよいは 1分40秒ほど）
        msPerStep: (level) => ({ easy: 5000, normal: 3200, strong: 2000 })[level] ?? 3200
    }
};

export default adapter;
