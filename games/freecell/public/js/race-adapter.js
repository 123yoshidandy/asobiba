/**
 * オンライン（同じ配牌で上がりの早さを競う）のための、フリーセルのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じ問題の番号（サーバーが決めたシードから `seed % 1000000 + 1`）の配牌を、制限時間のあいだ遊ぶ。上がった人を早い順に、上がれなかった人は組札の枚数の多い順に並ぶ
 * 記録は操作の列を短い文字にした配列：'<元><先>[枚数]'（'c0t3'・'t1t23'・'t4f2'・'t2c1'。場所は game.js の名前で、元はフリーセル c0〜c3 か列 t0〜t7、先はフリーセル・組札 f0〜f3・列。枚数があれば末尾に付く）
 * 伏せ情報はない（札はすべて表）が、問題の番号の配牌はシードから端末で分かる（不正は防がない。docs/online-solo-race.md）
 * 部屋の設定の重ね方（ベイカーズ）・フリーセルの数が今までと違うときは、上がれると確かめた番号（variant-deals.js）から seed で選ぶ
 * エイト・オフ（rule: 'eight'）は置き場が8つで、フリーセルの数の設定は使わない
 * 解ける問題だけ・番号の指定・ヒント・元に戻す・今日の問題は、オンラインでは使わない（全員に同じ条件で配るため）
 * CPU は、始めにソルバー（solver.js の solve。調べる局面は一定の数まで）で上がりまでの手順を探し、見つかればそれを順に打つ（ソルバーは速いので、始めに1回だけ使う。強さは1手の時間で変える）
 * 手順が見つからないときは、打ったあとの散らかり具合（solver.js の disorder）がいちばん小さくなる手を、まだ来ていない局面になるものから選んで打つ（やさしいは 35%、ふつうは 8% の確率でできる手からでたらめに選ぶ）。行き詰まったり、進みが伸びないまま続いたら、そこで止まる
 */

import { createGame, applyCommand, legalCommands, cloneState, placeIndex, numberOfDeal, variantId, cellsOf, CELLS, CELL_CHOICES, DEFAULT_VARIANT, CARDS } from './game.js';
import { dealNumber } from './variant-deals.js';
import { solve, disorder } from './solver.js';

export const RACE_MINUTES = [5, 10, 15];
export const TOTAL_CARDS = CARDS;

export const RACE_RULES = [{ value: 'color', label: '色ちがいで重ねる' }, { value: 'suit', label: 'ベイカーズ' }, { value: 'eight', label: 'エイト・オフ（置き場8）' }];

export const raceSettingsOptions = [
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) },
    { key: 'rule', label: '重ね方', options: RACE_RULES },
    { key: 'cells', label: 'フリーセル', options: CELL_CHOICES.map(n => ({ value: n, label: `${n}個` })) }
];

// 部屋の設定から遊び方（設定がない古い部屋は、今までの決まり）
export const variantOfSettings = (settings) => (settings?.rule === 'eight' ? { eightOff: true, sameSuit: true } : { sameSuit: settings?.rule === 'suit', cells: cellsOf(settings?.cells) });

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => (measure.cleared ? `上がり（${measure.moves}手）` : `${measure.score}/${TOTAL_CARDS}枚`);

// シードから問題の番号（1〜MAX_NUMBER）
export const numberOfSeed = numberOfDeal;

function createRace(seed, settings) {
    const variant = variantOfSettings(settings);
    const id = variantId(variant);
    return createGame({ ...variant, number: id === DEFAULT_VARIANT ? numberOfSeed(seed) : dealNumber(id, seed) });
}

// ---- 記録の文字 ----

const MOVE_TOKEN = /^([ct][0-7])([cft][0-7])(\d{0,2})$/;

export function encodeCommand(command) {
    return `${command.from}${command.to}${command.count > 1 ? command.count : ''}`;
}

export function decodeCommand(token) {
    const match = typeof token === 'string' ? MOVE_TOKEN.exec(token) : null;
    if (!match || placeIndex(match[1]) < 0 || placeIndex(match[2]) < 0) throw new Error('記録の形が違います');
    return { type: 'move', from: match[1], to: match[2], count: match[3] ? Number(match[3]) : 1 };
}

// 組札の枚数の合計（上がりは 52）
const foundationCount = (game) => game.found.reduce((a, b) => a + b, 0);

// 局面の同じ形を見分ける文字列（フリーセルの並びと列の並びは、そろえてから比べる）
function stateKey(state) {
    const cells = state.cells.filter(card => card >= 0).sort((a, b) => a - b);
    return `${cells.join(',')}|${state.cols.map(col => col.join(',')).sort().join('|')}`;
}

// command を打ったあとの局面（game は書き換えない）
function afterCommand(game, command) {
    const next = { ...cloneState(game), commands: [], won: false };
    applyCommand(next, command);
    return next;
}

// CPU の手順を探すときに調べる局面の数の上限（同じ局面なら、どの端末でも同じ答えになる）
const CPU_SOLVE_NODES = 20000;

const adapter = {
    order: 'clear',
    maxLogChars: 16000,

    settings: {
        defaults: () => ({ minutes: 10, rule: 'color', cells: CELLS }),
        validate(next) {
            const minutes = Number(next.minutes);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            const rule = next.rule ?? 'color';
            if (!RACE_RULES.some(option => option.value === rule)) throw new Error('重ね方が正しくありません');
            const cells = Number(next.cells ?? CELLS);
            if (!CELL_CHOICES.includes(cells)) throw new Error(`フリーセルは ${CELL_CHOICES.join('・')} 個から選んでください`);
            return { minutes, rule, cells };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createRace(seed, settings),

    // 正しくない手（動かせない手・上がったあとの手・知らない文字）が混じった記録は、投げる
    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const game = createRace(seed, settings);
        for (const token of log) {
            const command = decodeCommand(token);
            const result = applyCommand(game, command);
            if (!result.ok) throw new Error(`再現できない操作: ${token}（${result.error}）`);
        }
        return game;
    },

    // game.commands の行き先は、打った場所の名前（'c' は空きのフリーセル、'f' は組札の名前）に直った形で入っている
    logOf: (game) => game.commands.map(encodeCommand),

    // 進み：組札の枚数（上がりは 52）。moves は上がったときの手数の表示用。動かせる手がなくなったら（元に戻せないので）そこで終わり
    measure: (game) => ({ score: foundationCount(game), done: game.won || !legalCommands(game).length, cleared: game.won, moves: game.commands.length }),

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
            // 組札が増える・散らかり具合が減る（これまでで最高）を進みとみなす。進みがないまま続けたら止める（行き来するだけ）
            const progress = foundationCount(game) * 1000 - disorder(game);
            if (!(progress <= (game.cpuBest ?? -Infinity))) {
                game.cpuBest = progress;
                game.cpuIdle = 0;
            }
            if (++game.cpuIdle > 80) return false;
            const seen = (game.cpuSeen ??= new Set([stateKey(game)]));
            const moves = legalCommands(game).map(command => ({ command, next: afterCommand(game, command) })).filter(move => !seen.has(stateKey(move.next)));
            if (!moves.length) return false;
            let pick;
            if (random() < (({ easy: 0.35, normal: 0.08 })[level] ?? 0)) {
                pick = moves[Math.floor(random() * moves.length)];
            } else {
                pick = moves[0];
                let best = Infinity;
                for (const move of moves) {
                    const score = disorder(move.next);
                    if (score < best) {
                        best = score;
                        pick = move;
                    }
                }
            }
            if (!applyCommand(game, pick.command).ok) return false;
            seen.add(stateKey(game));
            return true;
        },
        // 1手にかかる時間（ミリ秒）。手順どおりに打つので、人より遅めにしてある（上がりまで 60 手ほどで、つよいは 3分ほど）
        msPerStep: (level) => ({ easy: 7000, normal: 4500, strong: 3000 })[level] ?? 4500
    }
};

export default adapter;
