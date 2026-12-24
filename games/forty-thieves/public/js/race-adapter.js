/**
 * オンライン（同じ配牌で上がりの早さを競う）のための、フォーティーシーブズのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの配牌を、制限時間のあいだ遊ぶ。上がった人を早い順に、上がれなかった人は組札の枚数の多い順に並ぶ
 * 記録は操作の列を短い文字にした配列：山札をめくる 'd'、列や捨て札の一番上を動かす '<元><先の列>'（'w3'・'25'。元は捨て札 w か列 0〜9）、組札へ積む 'f<元>'（'fw'・'f4'）
 * 山札の並びは、シードから端末で分かる（不正は防がない。docs/online-solo-race.md）
 * ヒント・元に戻す・今日の問題は、オンラインでは使わない（全員に同じ条件で配るため）
 * CPU は、始めにソルバー（solver.js の solve。調べる局面は一定の数まで）で上がりまでの手順を探し、見つかればそれを順に打つ（ソルバーで先を読むのは、始めに1回だけ。強さは1手の時間で変える）
 * 手順が見つからないときは、ソルバーが最初に調べる手（firstChoice）を打つ（やさしいは 35%、ふつうは 8%、つよいは 3% の確率でできる手からでたらめに選ぶ）。組札が増えないまま続いたら、そこで止まる
 */

import { createGame, applyCommand, legalCommands, foundationCount, CARDS, RULE_IDS, RULE_LABELS } from './game.js';
import { solve, firstChoice } from './solver.js';

export const RACE_MINUTES = [10, 20, 30];
export const TOTAL_CARDS = CARDS;

export const raceSettingsOptions = [
    { key: 'rule', label: '重ね方', options: RULE_IDS.map(id => ({ value: id, label: RULE_LABELS[id] })) },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => (measure.cleared ? `上がり（${measure.moves}手）` : `${measure.score}/${TOTAL_CARDS}枚`);

// ---- 記録の文字 ----

const MOVE_TOKEN = /^([w0-9])([0-9])$/;
const FOUND_TOKEN = /^f([w0-9])$/;
const pileOf = (char) => (char === 'w' ? 'w' : Number(char));

export function encodeCommand(command) {
    if (command.type === 'draw') return 'd';
    if (command.type === 'found') return `f${command.from}`;
    return `${command.from}${command.to}`;
}

export function decodeCommand(token) {
    if (token === 'd') return { type: 'draw' };
    const found = typeof token === 'string' ? FOUND_TOKEN.exec(token) : null;
    if (found) return { type: 'found', from: pileOf(found[1]) };
    const match = typeof token === 'string' ? MOVE_TOKEN.exec(token) : null;
    if (!match) throw new Error('記録の形が違います');
    return { type: 'move', from: pileOf(match[1]), to: Number(match[2]) };
}

// CPU の手順を探すときに調べる局面の数の上限（同じ局面なら、どの端末でも同じ答えになる）
const CPU_SOLVE_NODES = 12000;

const adapter = {
    order: 'clear',
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ minutes: 20, rule: 'standard' }),
        validate(next) {
            const rule = next.rule ?? 'standard'; // 昔の部屋には、重ね方がない
            if (!RULE_IDS.includes(rule)) throw new Error('重ね方を選んでください');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            return { minutes, rule };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame({ seed, rule: settings?.rule }),

    // 正しくない手（動かせない手・めくれないとき・上がったあとの手・知らない文字）が混じった記録は、投げる
    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = createGame({ seed, rule: settings?.rule });
        for (const token of log) {
            const command = decodeCommand(token);
            const result = applyCommand(game, command);
            if (!result.ok) throw new Error(`再現できない操作: ${token}（${result.error}）`);
        }
        return game;
    },

    logOf: (game) => game.commands.map(encodeCommand),

    // 進み：組札の枚数（上がりは 104）。moves は上がったときの手数の表示用。動かせる手がなくなったら、そこで終わり
    measure: (game) => ({ score: foundationCount(game), done: game.won || !legalCommands(game).length, cleared: game.won, moves: game.commands.length }),

    cpu: {
        step(game, { level, random }) {
            if (game.won) return false;
            // 手順があって、そのとおりに進んでいるあいだは、順に打つ
            if (!game.cpuPath) {
                const found = solve(game, { maxNodes: CPU_SOLVE_NODES });
                game.cpuPath = (found.status === 'solved' ? found.commands : found.partial).slice();
            }
            while (game.cpuPath.length) {
                const next = game.cpuPath.shift();
                if (applyCommand(game, next).ok) return true;
                game.cpuPath = [];
            }
            // 組札が増えるのを進みとみなす。進みがないまま続けたら止める（山札をめくり切る・行き来するだけ）
            const progress = foundationCount(game);
            if (!(progress <= (game.cpuBest ?? -1))) {
                game.cpuBest = progress;
                game.cpuIdle = 0;
            }
            if (++game.cpuIdle > game.stock.length + 60) return false;
            let command = null;
            if (random() < (({ easy: 0.35, normal: 0.08, strong: 0.03 })[level] ?? 0)) {
                const moves = legalCommands(game);
                command = moves[Math.floor(random() * moves.length)] ?? null;
            }
            command ??= firstChoice(game);
            if (!command) return false;
            return applyCommand(game, command).ok;
        },
        // 1手にかかる時間（ミリ秒）。手順どおりに打つので、人より遅めにしてある
        msPerStep: (level) => ({ easy: 6000, normal: 4000, strong: 2500 })[level] ?? 4000
    }
};

export default adapter;
