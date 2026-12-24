/**
 * ビデオポーカー（ジャックス・オア・ベターの5枚ドロー）のルール。DOM に触れない。乱数はシード付きだけ
 *
 * カードは 0〜51 の整数：スートは Math.floor(card / 13)（0 スペード・1 ハート・2 ダイヤ・3 クラブ）、
 * ランクは card % 13（0 が 2、8 が 10、9 が J、10 が Q、11 が K、12 が A。大きいほど強い）
 * 1回の配札（ハンド）：賭けて配る → 残す札を選んで引き換える → 役に応じた配当 → ダブルアップ（設定で入れたときだけ）
 *   ハンド i の山札は、シードと i から決まる（札の上から5枚が手札、次の5枚が引き換えの札、その次からがダブルアップの札）
 * 操作（command）はすべて applyCommand に通す：
 *   { type: 'deal', bet }       賭け枚数（1〜5）を決めて、5枚を配る
 *   { type: 'draw', holds }     holds：残す札の位置（0〜4）の配列。ほかを山札の上から引き換える
 *   { type: 'double', pick }    ダブルアップ：pick は 0（左）か 1（右）。2枚のうち選んだ方が高ければ配当が2倍、低ければ0、同じなら引き分け
 *   { type: 'collect' }         ダブルアップをやめて、配当を受け取る
 * 局面は、シード・設定・操作の列から再現できる（replay）
 * 配当表 'deuces'（デュースワイルド）は、4枚の2がどの札にもなる。役と配当表は専用（DEUCES_HANDS・DEUCES_PAYS）で、最低の役はスリーカード
 */

import { createRandom, hashSeed, shuffle } from './random.js';

export const SUITS = 4;
export const RANKS = 13;
export const HAND_SIZE = 5;
export const ACE = RANKS - 1;
export const START_CREDITS = 1000;
export const MAX_BET = 5;
export const ROUND_CHOICES = [50, 100, 200];
export const DAILY_ROUNDS = 10;
export const DAILY_BET = MAX_BET;
export const DOUBLE_LIMIT = 8; // 1回の配当で、ダブルアップを続けられる回数（引き分けも数える）

export const suitOf = (card) => Math.floor(card / RANKS);
export const rankOf = (card) => card % RANKS;
export const isRed = (card) => suitOf(card) === 1 || suitOf(card) === 2;
export const cardOf = (suit, rank) => suit * RANKS + rank;
export const normalizeRounds = (value) => (ROUND_CHOICES.includes(Number(value)) ? Number(value) : 100);

// ---- 役と配当 ----

// 強い順。id は配当表の添字
export const HANDS = ['royal', 'straightFlush', 'four', 'fullHouse', 'flush', 'straight', 'three', 'twoPair', 'jacks', 'none'];
export const HAND_NAMES = {
    royal: 'ロイヤルフラッシュ', straightFlush: 'ストレートフラッシュ', four: 'フォーカード', fullHouse: 'フルハウス', flush: 'フラッシュ',
    straight: 'ストレート', three: 'スリーカード', twoPair: '2ペア', jacks: 'ジャックス・オア・ベター', none: 'ノーペア'
};

// ペイテーブル（1枚賭けの配当）。名前は「フルハウス/フラッシュ」の配当。9/6 がフルペイ（既定）
export const PAYTABLES = {
    '9/6': { royal: 250, straightFlush: 50, four: 25, fullHouse: 9, flush: 6, straight: 4, three: 3, twoPair: 2, jacks: 1, none: 0 },
    '8/5': { royal: 250, straightFlush: 50, four: 25, fullHouse: 8, flush: 5, straight: 4, three: 3, twoPair: 2, jacks: 1, none: 0 },
    '7/5': { royal: 250, straightFlush: 50, four: 25, fullHouse: 7, flush: 5, straight: 4, three: 3, twoPair: 2, jacks: 1, none: 0 }
};
export const PAYTABLE_NAMES = Object.keys(PAYTABLES);
export const DEFAULT_PAYTABLE = '9/6';

// デュースワイルド：役（強い順）と配当（1枚賭け）。'royal' は2を使わないロイヤル（5枚賭けは 4000）
export const DEUCES = 'deuces';
export const DEUCES_HANDS = ['royal', 'fourDeuces', 'wildRoyal', 'fiveKind', 'straightFlush', 'four', 'fullHouse', 'flush', 'straight', 'three', 'none'];
Object.assign(HAND_NAMES, { fourDeuces: '2のフォーカード', wildRoyal: '2入りロイヤル', fiveKind: 'ファイブカード' });
export const DEUCES_PAYS = { royal: 250, fourDeuces: 200, wildRoyal: 25, fiveKind: 16, straightFlush: 10, four: 4, fullHouse: 4, flush: 3, straight: 2, three: 1, none: 0 };
export const handsFor = (paytable) => (paytable === DEUCES ? DEUCES_HANDS : HANDS);
export const paytableLabel = (paytable) => (paytable === DEUCES ? '2ワイルド' : paytable);
export const normalizePaytable = (value) => (PAYTABLES[value] || value === DEUCES ? value : DEFAULT_PAYTABLE);
export const ROYAL_MAX_BET = 4000; // 5枚賭けのロイヤルフラッシュ

// 賭け枚数 bet のときの配当（クレジット）
export function payout(hand, bet, paytable = DEFAULT_PAYTABLE) {
    if (hand === 'royal' && bet === MAX_BET) return ROYAL_MAX_BET;
    const name = normalizePaytable(paytable);
    return (name === DEUCES ? DEUCES_PAYS : PAYTABLES[name])[hand] * bet;
}

// 役の番号（0 ロイヤル … 9 ノーペア）を返す高速版。ヒントの全探索で何百万回も呼ぶので、配列を作らない
const rankCount = new Int8Array(RANKS);
export function handIndex(a, b, c, d, e) {
    rankCount.fill(0);
    rankCount[a % RANKS]++;
    rankCount[b % RANKS]++;
    rankCount[c % RANKS]++;
    rankCount[d % RANKS]++;
    rankCount[e % RANKS]++;
    const flush = (a / RANKS | 0) === (b / RANKS | 0) && (b / RANKS | 0) === (c / RANKS | 0) && (c / RANKS | 0) === (d / RANKS | 0) && (d / RANKS | 0) === (e / RANKS | 0);
    let pairs = 0, threes = 0, fours = 0, jacksPair = false, distinct = 0, lowest = -1, highest = -1;
    for (let r = 0; r < RANKS; r++) {
        const n = rankCount[r];
        if (!n) continue;
        distinct++;
        if (lowest < 0) lowest = r;
        highest = r;
        if (n === 2) { pairs++; if (r >= 9) jacksPair = true; } else if (n === 3) threes++; else if (n === 4) fours++;
    }
    // ストレート：5種類のランクが連続している。A-2-3-4-5（ホイール）も認める
    let straight = false;
    let royal = false;
    if (distinct === 5) {
        if (highest - lowest === 4) straight = true;
        else if (highest === ACE && rankCount[0] && rankCount[1] && rankCount[2] && rankCount[3]) straight = true;
        royal = straight && lowest === 8; // 10・J・Q・K・A
    }
    if (flush && royal) return 0;
    if (flush && straight) return 1;
    if (fours) return 2;
    if (threes && pairs) return 3;
    if (flush) return 4;
    if (straight) return 5;
    if (threes) return 6;
    if (pairs === 2) return 7;
    if (pairs === 1 && jacksPair) return 8;
    return 9;
}

// デュースワイルドの役の番号（DEUCES_HANDS の添字）。ヒントの全探索で何百万回も呼ぶので、配列を作らない
const wildCount = new Int8Array(RANKS);
export function deucesIndex(a, b, c, d, e) {
    wildCount.fill(0);
    wildCount[a % RANKS]++;
    wildCount[b % RANKS]++;
    wildCount[c % RANKS]++;
    wildCount[d % RANKS]++;
    wildCount[e % RANKS]++;
    const wild = wildCount[0]; // ランク 0 が「2」
    if (wild === 4) return 1;
    // 2でない札が、すべて同じ絵柄か
    let suit = -1, flush = true;
    if (a % RANKS) suit = a / RANKS | 0;
    if (b % RANKS) { if (suit < 0) suit = b / RANKS | 0; else if (suit !== (b / RANKS | 0)) flush = false; }
    if (c % RANKS) { if (suit < 0) suit = c / RANKS | 0; else if (suit !== (c / RANKS | 0)) flush = false; }
    if (d % RANKS) { if (suit < 0) suit = d / RANKS | 0; else if (suit !== (d / RANKS | 0)) flush = false; }
    if (e % RANKS) { if (suit < 0) suit = e / RANKS | 0; else if (suit !== (e / RANKS | 0)) flush = false; }
    let most = 0, pairs = 0, lowest = -1, highest = -1, second = -1;
    for (let r = 1; r < RANKS; r++) {
        const n = wildCount[r];
        if (!n) continue;
        if (n > most) most = n;
        if (n === 2) pairs++;
        if (lowest < 0) lowest = r;
        second = highest;
        highest = r;
    }
    // ストレート：2でない札が重ならず、5枚の幅に収まる。A-2-3-4-5 は、A のほかが 3・4・5（ランク 1〜3）
    const straight = most === 1 && (highest - lowest <= 4 || (highest === ACE && second <= 3));
    const royal = flush && most === 1 && lowest >= 8;
    if (royal) return wild ? 2 : 0;
    if (wild && wild + most === 5) return 3;
    if (flush && straight) return 4;
    if (wild + most >= 4) return 5;
    if ((most === 3 && pairs === 1) || (wild === 1 && pairs === 2)) return 6;
    if (flush) return 7;
    if (straight) return 8;
    if (wild + most >= 3) return 9;
    return 10;
}

export const indexFor = (paytable) => (paytable === DEUCES ? deucesIndex : handIndex);
export const evaluateHand = (cards, paytable = DEFAULT_PAYTABLE) => handsFor(paytable)[indexFor(paytable)(cards[0], cards[1], cards[2], cards[3], cards[4])];

// ---- シードの扱い ----

// 同じ問題の候補を順に作るためのシード（base と番号から決まる）
export function mixSeed(base, index) {
    let h = (base ^ Math.imul(index + 1, 0x9E3779B1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// 文字列（日付など）からシードを作る
export const seedFromText = (text) => hashSeed(text);

// ハンド index の山札（52枚。先頭から使う）
export function handDeck(seed, index) {
    return shuffle(Array.from({ length: SUITS * RANKS }, (_, i) => i), createRandom(mixSeed(seed, index)));
}

// ---- 局面 ----

/**
 * 局面を作る。設定：rounds（回数）・paytable・double（ダブルアップを入れるか）・fixedBet（賭け枚数を固定するとき。今日の問題）
 * phase：'ready'（賭けて配る）・'hold'（残す札を選ぶ）・'win'（勝った配当を、受け取るかダブルアップする）・'over'（終わり）
 */
export function createGame({ seed, rounds = 100, paytable = DEFAULT_PAYTABLE, double = false, fixedBet = null, credits = START_CREDITS }) {
    const game = {
        seed: seed >>> 0,
        rounds: rounds === DAILY_ROUNDS ? DAILY_ROUNDS : normalizeRounds(rounds),
        paytable: normalizePaytable(paytable),
        double: Boolean(double) && !fixedBet,
        fixedBet: fixedBet ? Math.min(MAX_BET, Math.max(1, Math.floor(fixedBet))) : null,
        startCredits: credits,
        credits,
        hand: 0, // 終えたハンドの数
        phase: 'ready',
        deck: null, // 今のハンドの山札
        cards: [], // 今のハンドの手札（配った5枚。引き換えたあとは最終の5枚）
        held: [], // 引き換えで残した位置
        bet: 0,
        pending: 0, // ダブルアップ待ちの配当（まだクレジットに入れていない）
        doubles: 0, // 今のハンドのダブルアップの回数
        duel: null, // 直近のダブルアップ：{ cards: [左, 右], pick, result: 'win' | 'lose' | 'push' }
        result: null, // 直近のハンドの結果：{ hand, bet, payout, doubled }
        history: [], // 終えたハンドの結果の列
        stats: { deals: 0, wins: 0, hands: Object.fromEntries(handsFor(paytable).map(id => [id, 0])), best: 0 },
        commands: [],
        won: false
    };
    return afterHand(game, false);
}

export const cloneGame = (game) => JSON.parse(JSON.stringify(game));

// 終えたハンドのあとの局面：続けるか、終わりか。終わりのとき won は「クレジットが初めより増えたか」
function afterHand(game, count = true) {
    if (count) game.hand++;
    if (game.hand >= game.rounds || game.credits < (game.fixedBet ?? 1)) {
        game.phase = 'over';
        game.won = game.credits > game.startCredits;
    } else {
        game.phase = 'ready';
    }
    game.deck = null;
    game.held = [];
    game.pending = 0;
    game.doubles = 0;
    return game;
}

export const maxBetFor = (game) => (game.fixedBet ?? Math.min(MAX_BET, game.credits));
export const normalizeBet = (game, bet) => {
    if (game.fixedBet) return game.fixedBet;
    const n = Math.floor(Number(bet));
    return Math.max(1, Math.min(maxBetFor(game), Number.isFinite(n) ? n : 1));
};

// 配当を受け取って、ハンドを終える
function settle(game, doubled) {
    game.credits += game.pending;
    const record = { hand: game.result.hand, bet: game.bet, payout: game.pending, doubled };
    game.result = record;
    game.history.push(record);
    if (record.payout > 0) game.stats.wins++;
    game.stats.best = Math.max(game.stats.best, record.payout);
    return afterHand(game);
}

// 操作を適用する。返り値：{ ok, error?, events }（events：{ type: 'deal' | 'draw' | 'double' | 'collect' | 'over', … }）
export function applyCommand(game, command) {
    const fail = (error) => ({ ok: false, error, events: [] });
    const events = [];
    switch (command?.type) {
        case 'deal': {
            if (game.phase !== 'ready') return fail('今は配れません');
            const bet = command.bet;
            if (!Number.isInteger(bet) || bet < 1 || bet > MAX_BET) return fail('賭けは1〜5枚です');
            if (game.fixedBet && bet !== game.fixedBet) return fail(`賭けは${game.fixedBet}枚に決まっています`);
            if (bet > game.credits) return fail('クレジットが足りません');
            game.deck = handDeck(game.seed, game.hand);
            game.cards = game.deck.slice(0, HAND_SIZE);
            game.bet = bet;
            game.credits -= bet;
            game.held = [];
            game.result = null;
            game.duel = null;
            game.phase = 'hold';
            game.stats.deals++;
            events.push({ type: 'deal', cards: game.cards.slice(), bet });
            break;
        }
        case 'draw': {
            if (game.phase !== 'hold') return fail('今は引き換えられません');
            const holds = Array.isArray(command.holds) ? command.holds : null;
            if (!holds || holds.some(i => !Number.isInteger(i) || i < 0 || i >= HAND_SIZE) || new Set(holds).size !== holds.length) return fail('残す札の指定が正しくありません');
            const kept = [...holds].sort((a, b) => a - b);
            let next = HAND_SIZE;
            const replaced = [];
            const cards = game.cards.map((card, i) => {
                if (kept.includes(i)) return card;
                replaced.push(i);
                return game.deck[next++];
            });
            game.cards = cards;
            game.held = kept;
            const hand = evaluateHand(cards, game.paytable);
            game.stats.hands[hand]++;
            const win = payout(hand, game.bet, game.paytable);
            game.pending = win;
            game.result = { hand, bet: game.bet, payout: win, doubled: 0 };
            events.push({ type: 'draw', cards: cards.slice(), replaced, hand, payout: win });
            if (win > 0 && game.double) {
                game.phase = 'win';
            } else {
                settle(game, 0);
                events.push({ type: 'collect', payout: win });
            }
            break;
        }
        case 'double': {
            if (game.phase !== 'win' || game.doubles >= DOUBLE_LIMIT) return fail('今はダブルアップできません');
            if (command.pick !== 0 && command.pick !== 1) return fail('左か右を選んでください');
            const at = HAND_SIZE * 2 + game.doubles * 2;
            const pair = [game.deck[at], game.deck[at + 1]];
            const mine = rankOf(pair[command.pick]);
            const other = rankOf(pair[1 - command.pick]);
            const outcome = mine > other ? 'win' : mine < other ? 'lose' : 'push';
            game.doubles++;
            game.duel = { cards: pair, pick: command.pick, result: outcome };
            events.push({ type: 'double', cards: pair, pick: command.pick, result: outcome });
            if (outcome === 'win') game.pending *= 2;
            else if (outcome === 'lose') game.pending = 0;
            if (outcome === 'lose' || game.doubles >= DOUBLE_LIMIT) {
                const before = game.pending;
                settle(game, game.doubles);
                events.push({ type: 'collect', payout: before });
            }
            break;
        }
        case 'collect': {
            if (game.phase !== 'win') return fail('受け取る配当がありません');
            const win = game.pending;
            settle(game, game.doubles);
            events.push({ type: 'collect', payout: win });
            break;
        }
        default:
            return fail('知らない操作です');
    }
    game.commands.push(command);
    if (game.phase === 'over') events.push({ type: 'over', won: game.won });
    return { ok: true, events };
}

// 局面を作り直す。operation の列に正しくないものがあれば投げる
export function replay({ seed, commands = [], ...options }) {
    const game = createGame({ seed, ...options });
    for (const command of commands) {
        const result = applyCommand(game, command);
        if (!result.ok) throw new Error(result.error);
    }
    return game;
}

// 今できる操作（テストや CPU の代わりの総当たり用）
export function legalCommands(game) {
    if (game.phase === 'ready') return [{ type: 'deal', bet: normalizeBet(game, MAX_BET) }];
    if (game.phase === 'hold') {
        const out = [];
        for (let mask = 0; mask < 32; mask++) out.push({ type: 'draw', holds: [0, 1, 2, 3, 4].filter(i => mask & (1 << i)) });
        return out;
    }
    if (game.phase === 'win') return [{ type: 'collect' }, { type: 'double', pick: 0 }, { type: 'double', pick: 1 }];
    return [];
}
