/**
 * オンライン（同じ配牌で上がりの早さを競う）のための、スパイダーのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 「札を全部見せる」（open: 1）は見た目だけで、配牌・手・順位は変わらない
 * 全員が同じシード・同じマークの種類の数（1・2・4）の配牌を、制限時間のあいだ遊ぶ。上がった人を早い順に、上がれなかった人はそろえた組の数の多い順（同じなら、表にした札の多い順）に並ぶ
 * 小型版（small: 1。7列・52枚・4組）も部屋の設定で選べる
 * 種類（rule）はスパイダーかスコーピオン。スコーピオンは、マークの種類・場の設定を使わず、上がれると確かめた番号（scorpion-deals.js）から seed で選ぶ。rule がない古い部屋はスパイダー
 * 記録は操作の列を短い文字にした配列：山札から配る 'd'、札を動かす '<元の列><先の列>[枚数]'（'37'・'052'・'9013'。列は 0〜9 の1桁で、枚数があれば末尾に付く）
 * 伏せた札と山札の並びは、シードから端末で分かる（不正は防がない。docs/online-solo-race.md）
 * ヒント・元に戻す・今日の問題は、オンラインでは使わない（全員に同じ条件で配るため）
 * CPU は、始めにソルバー（solver.js の solve。調べる局面は一定の数まで）で上がりまでの手順を探し、見つかればそれを順に打つ（ソルバーは速いので、始めに1回だけ使う。強さは1手の時間で変える）
 * 手順が見つからないとき（マークの種類が多いと、見つからないことが多い）は、ソルバーが最初に調べる手（firstChoice）を打つ（やさしいは 35%、ふつうは 8%、つよいは 3% の確率でできる手からでたらめに選ぶ）。そろえた組も表にした札も増えないまま続いたら、そこで止まる
 */

import { createGame, applyCommand, legalCommands, normalizeSuits, setsOf, SETS } from './game.js';
import { solve, firstChoice } from './solver.js';
import { scorpionDeal } from './scorpion-deals.js';

export const RACE_MINUTES = [10, 20, 30];

export const raceSettingsOptions = [
    { key: 'rule', label: '種類', options: [{ value: 'spider', label: 'スパイダー' }, { value: 'scorpion', label: 'スコーピオン' }] },
    { key: 'suits', label: 'マークの種類', options: [1, 2, 4].map(n => ({ value: n, label: `${n}種類` })) },
    { key: 'small', label: '場', options: [{ value: 0, label: '10列' }, { value: 1, label: '7列（小型）' }] },
    { key: 'open', label: '伏せ札', options: [{ value: 0, label: '伏せる' }, { value: 1, label: '見せる' }] },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => (measure.cleared ? `上がり（${measure.moves}手）` : `${measure.sets}/${measure.total ?? SETS}組`);

// ---- 記録の文字 ----

const MOVE_TOKEN = /^(\d)(\d)(\d{0,2})$/;

export function encodeCommand(command) {
    if (command.type === 'deal') return 'd';
    return `${command.from}${command.to}${command.count > 1 ? command.count : ''}`;
}

export function decodeCommand(token) {
    if (token === 'd') return { type: 'deal' };
    const match = typeof token === 'string' ? MOVE_TOKEN.exec(token) : null;
    if (!match) throw new Error('記録の形が違います');
    return { type: 'move', from: Number(match[1]), to: Number(match[2]), count: match[3] ? Number(match[3]) : 1 };
}

// 伏せた札の数（そろえた組と、表にした札の数で進みを決めるのに使う）
const hiddenCount = (game) => game.tableau.reduce((n, pile) => n + pile.down.length, 0);
// 進み：そろえた組を大きく、表にした札を小さく数える（1組 = 100、伏せた札を表にするごとに 1）
const progressOf = (game) => game.sets.length * 100 - hiddenCount(game);
const startHidden = (game) => (game.scorpion ? 12 : game.small ? 21 : 44); // はじめに伏せてある札の数

// CPU の手順を探すときに調べる局面の数の上限（同じ局面なら、どの端末でも同じ答えになる）
const CPU_SOLVE_NODES = 30000;

const adapter = {
    order: 'clear',
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ rule: 'spider', suits: 1, minutes: 20, open: 0, small: 0 }),
        validate(next) {
            const suits = Number(next.suits);
            if (![1, 2, 4].includes(suits)) throw new Error('マークの種類は 1・2・4 から選んでください');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            // open・small がない古い部屋は、伏せる・10列
            const rule = next.rule === 'scorpion' ? 'scorpion' : 'spider';
            return { rule, suits: normalizeSuits(suits), minutes, open: Number(next.open) === 1 ? 1 : 0, small: Number(next.small) === 1 ? 1 : 0 };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => Object.assign(settings.rule === 'scorpion'
        ? createGame({ seed: scorpionDeal(seed), scorpion: true })
        : createGame({ seed, suits: settings.suits, small: settings.small === 1 }), settings.open === 1 ? { open: true } : {}),

    // 正しくない手（動かせない手・配れないとき・上がったあとの手・知らない文字）が混じった記録は、投げる
    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = adapter.create({ seed, settings });
        for (const token of log) {
            const command = decodeCommand(token);
            const result = applyCommand(game, command);
            if (!result.ok) throw new Error(`再現できない操作: ${token}（${result.error}）`);
        }
        return game;
    },

    logOf: (game) => game.commands.map(encodeCommand),

    // 進み：そろえた組の数と、表にした札の数（score は組 × 100 ＋ 表にした札。上がりは 800 ＋ 44）。sets・moves は表示用。動かせる手がなくなったら、そこで終わり
    measure: (game) => ({
        score: game.sets.length * 100 + (startHidden(game) - hiddenCount(game)),
        sets: game.sets.length,
        ...((game.small || game.scorpion) && { total: setsOf(game) }),
        done: game.won || !legalCommands(game).length,
        cleared: game.won,
        moves: game.commands.length
    }),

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
            // 組がそろう・伏せた札が表になる（これまでで最高）を進みとみなす。進みがないまま続けたら止める（行き来するだけ）
            const progress = progressOf(game);
            if (!(progress <= (game.cpuBest ?? -Infinity))) {
                game.cpuBest = progress;
                game.cpuIdle = 0;
            }
            const limit = Math.ceil(game.stock.length / game.tableau.length) * 6 + 40;
            if (++game.cpuIdle > limit) return false;
            let command = null;
            if (random() < (({ easy: 0.35, normal: 0.08, strong: 0.03 })[level] ?? 0)) {
                const moves = legalCommands(game);
                command = moves[Math.floor(random() * moves.length)] ?? null;
            }
            command ??= firstChoice(game);
            if (!command) return false;
            return applyCommand(game, command).ok;
        },
        // 1手にかかる時間（ミリ秒）。手順どおりに打つので、人より遅めにしてある（1種類は上がりまで 120 手ほどで、つよいは 6分ほど）
        msPerStep: (level) => ({ easy: 9000, normal: 5000, strong: 2800 })[level] ?? 5000
    }
};

export default adapter;
