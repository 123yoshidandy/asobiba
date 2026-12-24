/**
 * オンライン（同じ配札で競う）のための、ビデオポーカーのつなぎ（solo-race-kit の adapter。DOM に触れない）
 * サーバーのゲームの定義（server/src/game-definition.js）と、画面（online.js）の両方が使う
 *
 * 全員が同じシードの配札（ハンド i の山札はシードと i から決まる）を、賭け5枚固定・9/6（部屋の設定でデュースワイルドにもできる）・ダブルアップなしで遊び、
 * 決めたハンド数を終えるか、制限時間まで進み、そのときのクレジットの多い順に並ぶ（最後に引く札もシードから決まるので、残し方の腕で競う）
 * 記録は操作の列（{ type: 'deal', bet } と { type: 'draw', holds }）。ヒントはオンラインでは使わない
 * CPU は、配られた5枚から手で決めた定石で残す札を選ぶ（つよいは、全部の組み合わせの期待値で選ぶ）
 */

import { createGame, applyCommand, replay, handIndex, deucesIndex, rankOf, suitOf, HAND_SIZE, MAX_BET, DEFAULT_PAYTABLE, DEUCES } from './game.js';
import { bestHolds } from './hint.js';

export const RACE_HANDS = [10, 50];
export const RACE_MINUTES = [3, 5, 10];
export const RACE_BET = MAX_BET;
const STRONG_EXACT_HANDS = 12; // つよいの CPU が全探索で選ぶハンドの数（それ以降は定石。サーバーで始めに一度に計算するため）

export const raceSettingsOptions = [
    { key: 'hands', label: 'ハンド数', options: RACE_HANDS.map(n => ({ value: n, label: `${n}回` })) },
    { key: 'wild', label: '2ワイルド', options: [{ value: 0, label: 'なし' }, { value: 1, label: 'あり' }] },
    { key: 'minutes', label: '時間', options: RACE_MINUTES.map(n => ({ value: n, label: `${n}分` })) }
];

// 結果の短い文（帯と結果の窓）
export const formatMeasure = (measure) => `${measure.score.toLocaleString('ja-JP')}クレジット・${measure.hand}回`;

const optionsOf = (settings) => ({ rounds: settings.hands, paytable: settings.wild === 1 ? DEUCES : DEFAULT_PAYTABLE, double: false, fixedBet: RACE_BET });

// デュースワイルドの定石：2は必ず残す。できている役は残し、ロイヤルまであと1枚・ペアの順
function quickWildHolds(cards) {
    const all = [0, 1, 2, 3, 4];
    const index = deucesIndex(cards[0], cards[1], cards[2], cards[3], cards[4]);
    const deuces = all.filter(i => rankOf(cards[i]) === 0);
    const groups = Array.from({ length: 12 }, (_, r) => all.filter(i => rankOf(cards[i]) === r + 1));
    const most = groups.reduce((a, b) => (b.length > a.length ? b : a));
    // 同じ絵柄の 10 以上（ロイヤルの材料）の、いちばん多い組
    const royal = [0, 1, 2, 3].map(suit => all.filter(i => rankOf(cards[i]) >= 8 && suitOf(cards[i]) === suit))
        .reduce((a, b) => (b.length > a.length ? b : a));
    const wild = deuces.length;
    // ロイヤル・2のフォーカード・2入りロイヤル・ファイブカード・ストレートフラッシュ・フルハウス
    if (index <= 4 || index === 6) return all;
    if (index === 5) return [...deuces, ...most];
    if (wild + royal.length >= 4) return [...deuces, ...royal];
    // 2がなければ、フラッシュ・ストレートはそのまま。2が1枚なら、3枚そろいより先に残す
    if ((index === 7 || index === 8) && wild < 2) return all;
    if (wild) return wild === 1 && most.length >= 2 ? [...deuces, ...most] : deuces;
    if (most.length >= 2) return most; // 2ペアは、片方だけ残す
    for (let suit = 0; suit < 4; suit++) {
        const same = all.filter(i => suitOf(cards[i]) === suit);
        if (same.length === 4) return same;
    }
    for (const skip of all) {
        const rest = all.filter(i => i !== skip);
        const ranks = rest.map(i => rankOf(cards[i])).sort((a, b) => a - b);
        if (new Set(ranks).size === 4 && ranks[3] - ranks[0] === 3 && ranks[3] < 12) return rest;
    }
    return royal.length >= 2 ? royal : [];
}

// 定石で残す札（位置の配列）。役ができていれば残し、ペア・4枚の絵柄／連なり・高い札の順
export function quickHolds(cards, paytable) {
    if (paytable === DEUCES) return quickWildHolds(cards);
    const all = [0, 1, 2, 3, 4];
    const index = handIndex(cards[0], cards[1], cards[2], cards[3], cards[4]);
    // ストレート以上（0〜5）は役ができているので全部残す
    if (index <= 5) return all;
    const byRank = new Map();
    cards.forEach((card, i) => byRank.set(rankOf(card), [...(byRank.get(rankOf(card)) ?? []), i]));
    const groups = [...byRank.values()];
    const three = groups.find(g => g.length === 3);
    if (three) return three;
    const pairs = groups.filter(g => g.length === 2);
    if (pairs.length === 2) return pairs.flat();
    // 4枚が同じ絵柄（ロイヤルまでの4枚を含む）
    for (let suit = 0; suit < 4; suit++) {
        const same = all.filter(i => suitOf(cards[i]) === suit);
        if (same.length === 4) return same;
    }
    if (pairs.length === 1) return pairs[0];
    // 4枚が連なっている（残りの1枚を除く）
    for (const skip of all) {
        const rest = all.filter(i => i !== skip);
        const ranks = rest.map(i => rankOf(cards[i])).sort((a, b) => a - b);
        if (new Set(ranks).size === 4 && ranks[3] - ranks[0] === 3 && ranks[0] > 0 && ranks[3] < 12) return rest;
    }
    // 高い札（J 以上）。同じ絵柄の2枚があればそれ、なければ一番高い1枚
    const high = all.filter(i => rankOf(cards[i]) >= 9);
    const suited = high.filter(i => high.some(j => j !== i && suitOf(cards[j]) === suitOf(cards[i])));
    if (suited.length >= 2) return suited.slice(0, 2);
    if (high.length) return [high.sort((a, b) => rankOf(cards[b]) - rankOf(cards[a]))[0]];
    return [];
}

// 全探索の残し方は5枚の並びだけで決まる。CPU の席はどれも同じ配札なので、cache（対戦ごと）に覚えて1回だけ読む
function exactHolds(game, cache) {
    const key = `${game.paytable}:${game.cards.join(',')}`;
    let holds = cache?.get(key);
    if (!holds) {
        holds = bestHolds(game).holds;
        cache?.set(key, holds);
    }
    return holds.slice();
}

const adapter = {
    order: 'score',
    maxLogChars: 12000,

    settings: {
        defaults: () => ({ hands: 50, minutes: 5, wild: 0 }),
        validate(next) {
            const hands = Number(next.hands);
            const minutes = Number(next.minutes);
            if (!RACE_HANDS.includes(hands)) throw new Error(`ハンド数は ${RACE_HANDS.join('・')} 回から選んでください`);
            if (!RACE_MINUTES.includes(minutes)) throw new Error(`時間は ${RACE_MINUTES.join('・')} 分から選んでください`);
            // wild がない古い部屋は、なし
            return { hands, minutes, wild: Number(next.wild) === 1 ? 1 : 0 };
        }
    },

    timeLimitMs: (settings) => settings.minutes * 60000,

    create: ({ seed, settings }) => createGame({ seed, ...optionsOf(settings) }),

    // 配る（deal）と引き換える（draw）だけを受ける。ダブルアップ・受け取りの操作や、余計な項目のある操作は断る
    replay({ seed, settings, log }) {
        if (!Array.isArray(log)) throw new Error('記録の形が違います');
        const commands = log.map((command) => {
            if (command?.type === 'deal' && Object.keys(command).length === 2) return { type: 'deal', bet: command.bet };
            if (command?.type === 'draw' && Object.keys(command).length === 2) return { type: 'draw', holds: command.holds };
            throw new Error('知らない操作が含まれています');
        });
        return replay({ seed, commands, ...optionsOf(settings) });
    },

    logOf: (game) => game.commands,

    // score は最後のクレジット（配った札の賭けは引いたあと）。終わりは、決めたハンドを終えるか、賭けられなくなったとき
    measure: (game) => ({ score: game.credits, done: game.phase === 'over', cleared: game.won, hand: game.hand }),

    cpu: {
        step(game, { level, random, cache }) {
            if (game.phase === 'ready') return applyCommand(game, { type: 'deal', bet: RACE_BET }).ok;
            if (game.phase !== 'hold') return false;
            let holds;
            if (level === 'strong' && game.hand < STRONG_EXACT_HANDS) holds = exactHolds(game, cache);
            else if (level === 'easy' && random() < 0.4) holds = [0, 1, 2, 3, 4].filter(() => random() < 0.4);
            else holds = quickHolds(game.cards, game.paytable);
            return applyCommand(game, { type: 'draw', holds }).ok;
        },
        // 1手（配る・引き換える）にかかる時間（ミリ秒）。引き換えは残す札を選ぶ時間も含める
        msPerStep: (level) => ({ easy: 2400, normal: 1700, strong: 1200 })[level] ?? 1700
    }
};

export default adapter;
