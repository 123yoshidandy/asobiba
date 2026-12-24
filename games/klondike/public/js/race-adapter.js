/**
 * オンライン（同じ配牌で上がりの早さを競う）のための、クロンダイクのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * トランプ 2組（decks: 2）も選べる。CPU はソルバーの代わりに hint.js の heuristicCommand で打つ
 * 全員が同じシード・同じめくる枚数の配牌を、制限時間のあいだ遊ぶ。上がった人を早い順に、上がれなかった人は組札の枚数の多い順に並ぶ
 * 記録は操作の列を短い文字にした配列：山札をめくる 'd'、札を動かす '<元><先>[枚数]'（'wt3'・'f2t0'・'t1t4' に枚数があれば '3'。組札への手は 'wf0'・'t2f1' のようにスートの組札）
 * 伏せた札と山札の並びは、シードから端末で分かる（不正は防がない。docs/online-solo-race.md）
 * 解ける配置だけ・ヒント・元に戻す・今日の問題は、オンラインでは使わない（全員に同じ条件で配るため）
 * CPU は、ソルバーが最初に調べる手（firstChoice）を打つ（やさしいは 35%、ふつうは 8% の確率でできる手からでたらめに選ぶ）。組札も表の札も増えないまま続いたら、そこで止まる
 */

import { createGame, applyCommand, legalCommands, normalizeDraw, normalizeDecks, vegasScore, RANKS, SUITS } from './game.js';
import { firstChoice } from './solver.js';
import { heuristicCommand } from './hint.js';

export const RACE_MINUTES = [5, 10, 15];
export const TOTAL_CARDS = SUITS * RANKS;

export const raceSettingsOptions = [
    { key: 'draw', label: 'めくる枚数', options: [{ value: 1, label: '1枚' }, { value: 3, label: '3枚' }] },
    { key: 'decks', label: 'トランプ', options: [{ value: 1, label: '1組' }, { value: 2, label: '2組' }] },
    { key: 'vegas', label: 'ベガス（山札の回数に限り）', options: [{ value: false, label: 'なし' }, { value: true, label: 'あり' }] },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => {
    const text = measure.cleared ? `上がり（${measure.moves}手）` : `${measure.score}/${measure.total ?? TOTAL_CARDS}枚`;
    return measure.points === undefined ? text : `${text}・${measure.points}点`;
};

// ---- 記録の文字 ----

const MOVE_TOKEN = /^(w|t[0-8]|f[0-7])(t[0-8]|f[0-7])(\d{0,2})$/;

export function encodeCommand(command) {
    if (command.type === 'draw') return 'd';
    return `${command.from}${command.to}${command.count > 1 ? command.count : ''}`;
}

export function decodeCommand(token) {
    if (token === 'd') return { type: 'draw' };
    const match = typeof token === 'string' ? MOVE_TOKEN.exec(token) : null;
    if (!match) throw new Error('記録の形が違います');
    return { type: 'move', from: match[1], to: match[2], count: match[3] ? Number(match[3]) : 1 };
}

// 組札の枚数の合計（上がりは 52）
const foundationCount = (game) => game.foundations.reduce((a, b) => a + b, 0);
const hiddenCount = (game) => game.tableau.reduce((n, pile) => n + pile.down.length, 0);

const adapter = {
    order: 'clear',
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ draw: 1, minutes: 10, decks: 1, vegas: false }),
        validate(next) {
            const draw = Number(next.draw);
            if (draw !== 1 && draw !== 3) throw new Error('めくる枚数は 1 か 3 から選んでください');
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            // decks・vegas がない古い部屋は、1組・ベガスなし
            const decks = normalizeDecks(next.decks);
            const vegas = next.vegas === true || next.vegas === 'true';
            if (vegas && decks === 2) throw new Error('ベガスは1組のトランプだけです（2組にするなら、ベガスを「なし」に）');
            return { draw: normalizeDraw(draw), minutes, decks, vegas };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame({ seed, draw: settings.draw, decks: settings.decks, vegas: settings.vegas }),

    // 正しくない手（動かせない手・上がったあとの手・知らない文字）が混じった記録は、投げる
    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = createGame({ seed, draw: settings.draw, decks: settings.decks, vegas: settings.vegas });
        for (const token of log) {
            const command = decodeCommand(token);
            const result = applyCommand(game, command);
            if (!result.ok) throw new Error(`再現できない操作: ${token}（${result.error}）`);
        }
        return game;
    },

    logOf: (game) => game.commands.map(encodeCommand),

    // 進み：組札の枚数（上がりは 52）。moves は上がったときの手数の表示用
    measure: (game) => ({ score: foundationCount(game), done: game.won, cleared: game.won, moves: game.commands.length, ...(game.decks === 2 && { total: TOTAL_CARDS * 2 }), ...(game.vegas && { points: vegasScore(game) }) }),

    cpu: {
        step(game, { level, random }) {
            if (game.won) return false;
            // 組札が増える・伏せた札が表になる（これまでで最高）を進みとみなす。進みがないまま続けたら止める（山札を何周もする・行き来するだけ）
            const progress = foundationCount(game) * 100 + (100 - hiddenCount(game));
            if (!(progress <= (game.cpuBest ?? -1))) {
                game.cpuBest = progress;
                game.cpuIdle = 0;
            }
            // ベガスは山札の回数に限りがあるので、伏せた札を見ない手順（heuristicCommand）で打つ
            const careful = game.decks === 2 || game.vegas;
            const limit = Math.ceil((game.stock.length + game.waste.length) / game.draw) * 2 + 30;
            if (++game.cpuIdle > limit) return false;
            let command = null;
            // 2組の手順はでたらめが混じらないと止まりやすいので、つよいにも少し混ぜる
            const rates = careful ? { easy: 0.45, normal: 0.25, strong: game.vegas ? 0 : 0.08 } : { easy: 0.35, normal: 0.08 };
            if (random() < (rates[level] ?? 0)) {
                const moves = legalCommands(game);
                command = moves[Math.floor(random() * moves.length)] ?? null;
            }
            command ??= careful ? heuristicCommand(game) : firstChoice(game);
            if (!command) return false;
            return applyCommand(game, command).ok;
        },
        // 1手にかかる時間（ミリ秒）。ふつうの人は 1手に 1〜2秒ほど
        msPerStep: (level) => ({ easy: 2200, normal: 1400, strong: 900 })[level] ?? 1400
    }
};

export default adapter;
