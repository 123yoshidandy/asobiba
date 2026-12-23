/**
 * キングスコーナー（Kings Corner）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'9C'・'TD'・'KS'・'AH'）。T は10。スートは C♣・D♦・S♠・H♥
 * 場には8つの「列」の置き場がある。番号は 0 北・1 東・2 南・3 西（辺の4列）と、4 北東・5 南東・6 南西・7 北西（角の4列）
 * 列は配列で、先頭が土台（一番大きい札）、末尾が一番小さい札（次の札はこれの上に続く）
 *
 * ルール
 * - 52枚。2〜4人。各自に7枚ずつ配る。辺の4列に、山札から1枚ずつ表向きに置く（K はとばして、次の札を置く。K は山札に残る）
 * - 自分の番は、山札から1枚引いてから、好きなだけ札を出す。もう出せない（出したくない）ときは番を終える
 * - 列の一番小さい札に、色（赤・黒）が違い、数字が1つ小さい札を続けて置ける（K→Q→J→…→2→A）。A の次はない
 * - 辺の列が空いたら、K 以外のどの札からでも新しい列を作れる
 * - K は、空いている角にだけ置け、そこから新しい列を作る（角の列は K から下へ続ける。角には K 以外は置けない）
 * - 辺の列は、まるごと別の列の上に動かせる。動かす列の土台の札が、動かし先の一番小さい札に続けられるとき（色が違い、1つ小さい）
 *   角の列（土台が K）は、続けられる先がないので動かせない
 * - 手札を先に出し切った人が、その回の勝ち。ほかの人の残りの札の点数と自分の残りの点数の差が、勝った人の得点になる
 *   札の点数：A は1、2〜10 はその数、J は11、Q は12、K は13
 * - 山札がなくなったあと、全員が続けて何も出せずに番を終えたら、その回は行き詰まりで終わる。残りの点数が一番少ない人が勝ち
 *   （同点なら引き分けで、誰にも点は入らない）
 * - 何回か（1・3・5回）続けて行い、得点の合計が一番高い人の勝ち（同点なら同点の人たち全員が勝ち）
 *
 * 公式ルールは細かい点が流派で違うので、次のように決めた
 * - 山札が尽きたあとの行き詰まり：全員が連続で何も出せずに終えたら終わり。残りの少ない人の勝ち
 * - 辺の列を動かせるのは、ほかの列の上だけ（空いた辺の列へは動かせない。動かしても何も変わらないため）
 * - 最初に辺へ置く札に K は使わず、K 以外の最初の4枚にする（辺に K が来ると、置き場がなくて動かせなくなるため）
 * - 1回目の最初の番は席0（自分）。2回目からは席が1つずつずれる
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 7;
export const SUITS = ['S', 'H', 'C', 'D'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];
export const ROUNDS = [1, 3, 5];
export const DEFAULT_ROUNDS = 3;
export const SLOT_COUNT = 8;
export const EDGE_SLOTS = [0, 1, 2, 3];
export const CORNER_SLOTS = [4, 5, 6, 7];
export const SLOT_NAMES = ['北', '東', '南', '西', '北東', '南東', '南西', '北西'];
const MAX_LOGS = 200;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { place: ['card', 'slot'], move: ['from', 'to'], end: [] };

export const normalizeRounds = (value) => (ROUNDS.includes(Number(value)) ? Number(value) : DEFAULT_ROUNDS);
export const SUIT_NAMES = { C: 'クラブ', D: 'ダイヤ', S: 'スペード', H: 'ハート' };
export const SUIT_MARKS = { C: '♣', D: '♦', S: '♠', H: '♥' };
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const suitOf = (card) => card[1];
export const rankIndex = (card) => RANKS.indexOf(card[0]);
export const rankName = (card) => (card[0] === 'T' ? '10' : card[0]);
export const cardText = (card) => `${SUIT_MARKS[suitOf(card)]}${rankName(card)}`;
export const isRed = (card) => suitOf(card) === 'H' || suitOf(card) === 'D';
export const isKing = (card) => card[0] === 'K';
export const isCorner = (slot) => slot >= 4;
// 札の点数（残った札の重さ）：A=1 … 10=10・J=11・Q=12・K=13
export const cardPoints = (card) => rankIndex(card) + 1;
export const handPoints = (cards) => cards.reduce((sum, card) => sum + cardPoints(card), 0);

// 手札の並び：スートごとに、小さい順
export function sortCards(cards) {
    return [...cards].sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankIndex(a) - rankIndex(b));
}

// 列の一番小さい札（次の札が続く）と、土台
export const topOf = (pile) => pile[pile.length - 1];
export const baseOf = (pile) => pile[0];

// card を、いまの piles の slot に置けるか
export function canPlace(card, slot, piles) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= SLOT_COUNT) return false;
    const pile = piles[slot];
    if (pile.length === 0) return isCorner(slot) ? isKing(card) : !isKing(card);
    return fits(card, topOf(pile));
}

// upper の列の上に、lower を続けられるか（色が違い、数字が1つ小さい）
export function fits(lower, upper) {
    return rankIndex(lower) === rankIndex(upper) - 1 && isRed(lower) !== isRed(upper);
}

// 辺の列 from を、まるごと to の列の上に動かせるか
export function canMove(from, to, piles) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) return false;
    if (from < 0 || from >= SLOT_COUNT || to < 0 || to >= SLOT_COUNT) return false;
    if (piles[from].length === 0 || piles[to].length === 0) return false;
    return fits(baseOf(piles[from]), topOf(piles[to]));
}

// その手札と場でできる操作の一覧（番を終える操作は含めない）
export function listMoves(hand, piles) {
    const moves = [];
    for (const card of hand) {
        for (let slot = 0; slot < SLOT_COUNT; slot++) {
            if (canPlace(card, slot, piles)) moves.push({ type: 'place', card, slot });
        }
    }
    for (let from = 0; from < SLOT_COUNT; from++) {
        for (let to = 0; to < SLOT_COUNT; to++) {
            if (canMove(from, to, piles)) moves.push({ type: 'move', from, to });
        }
    }
    return moves;
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rounds }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, rounds: normalizeRounds(options.rounds) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: []
        }));
        this.scores = this.players.map(() => 0);
        this.round = 0;
        this.starter = null;         // その回の最初の番の席
        this.phase = 'play';         // play：進行中 / end：終わり
        this.piles = Array.from({ length: SLOT_COUNT }, () => []);
        this.deck = [];              // 山札（末尾から引く）
        this.turn = null;
        this.acted = false;          // この番に、すでに何か出したか
        this.idleTurns = 0;          // 続けて何も出さずに終えた番の数（山札が尽きたあとの行き詰まりの判定に使う）
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    // 今操作が必要な人
    actors() {
        return this.phase === 'play' ? [this.turn] : [];
    }

    // seat の人が今できる操作（番を終える操作は含めない）
    movesFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return listMoves(this.players[seat].hand, this.piles);
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        if (typeof command.type !== 'string' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        const ok = command.type === 'place' ? this.place(playerId, command)
            : command.type === 'move' ? this.move(playerId, command)
                : this.end(playerId);
        if (!ok) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        // 出し切りや行き詰まりの処理は、操作を記録したあとに行う（次の配りまで進めるため）
        this.afterCommand(playerId, command.type);
        return true;
    }

    // { type: 'place', card, slot }：手札の1枚を、列に置く
    place(seat, { card, slot }) {
        const player = this.players[seat];
        if (typeof card !== 'string' || !player.hand.includes(card)) return this.fail('持っていない札です');
        if (!canPlace(card, slot, this.piles)) {
            if (!Number.isInteger(slot) || slot < 0 || slot >= SLOT_COUNT) return this.fail('置き場が正しくありません');
            if (this.piles[slot].length === 0) return this.fail(isCorner(slot) ? '角には K だけ置けます' : '辺の空きに K は置けません（K は角へ）');
            return this.fail('色が違い、数字が1つ小さい札だけ続けて置けます');
        }
        player.hand.splice(player.hand.indexOf(card), 1);
        this.piles[slot].push(card);
        this.acted = true;
        this.emit({ type: 'place', seat, card, slot });
        this.log(`${player.name}が${cardText(card)}を${SLOT_NAMES[slot]}の${isCorner(slot) && this.piles[slot].length === 1 ? '角に' : '列に'}置いた`);
        return true;
    }

    // { type: 'move', from, to }：列をまるごと、ほかの列の上に動かす
    move(seat, { from, to }) {
        if (!canMove(from, to, this.piles)) return this.fail('その列は動かせません（色が違い、数字が1つ小さいときだけ続けられます）');
        const cards = this.piles[from];
        this.piles[to].push(...cards);
        this.piles[from] = [];
        this.acted = true;
        this.emit({ type: 'move', seat, from, to, count: cards.length });
        this.log(`${this.players[seat].name}が${SLOT_NAMES[from]}の列（${cards.length}枚）を${SLOT_NAMES[to]}の列につなげた`);
        return true;
    }

    // { type: 'end' }：番を終える
    end(seat) {
        this.emit({ type: 'pass', seat, acted: this.acted });
        this.idleTurns = this.acted ? 0 : this.idleTurns + 1;
        return true;
    }

    // ---- 進行 ----

    afterCommand(seat, type) {
        if (type !== 'end') {
            if (this.players[seat].hand.length === 0) this.finishRound('empty', seat);
            return;
        }
        if (this.deck.length === 0 && this.idleTurns >= this.players.length) return this.finishRound('stuck', null);
        this.turn = (seat + 1) % this.players.length;
        this.startTurn();
    }

    deal() {
        this.round++;
        const n = this.players.length;
        this.starter = (this.round - 1) % n;
        const deck = shuffle([...DECK], this.random);
        this.piles = Array.from({ length: SLOT_COUNT }, () => []);
        // 辺の4列：K 以外の最初の4枚（K は山札の元の位置に残す）
        EDGE_SLOTS.forEach(slot => {
            const i = deck.findIndex(card => !isKing(card));
            this.piles[slot].push(deck.splice(i, 1)[0]);
        });
        this.players.forEach(p => { p.hand = []; });
        for (let i = 0; i < HAND_SIZE; i++) {
            for (let k = 0; k < n; k++) this.players[(this.starter + k) % n].hand.push(deck.pop());
        }
        this.players.forEach(p => { p.hand = sortCards(p.hand); });
        this.deck = deck;
        this.phase = 'play';
        this.turn = this.starter;
        this.idleTurns = 0;
        this.emit({ type: 'deal', round: this.round, starter: this.starter });
        this.log(`第${this.round}回：${this.players[this.starter].name}から始めます`);
        this.startTurn();
    }

    // 番の始まり：山札から1枚引く
    startTurn() {
        this.acted = false;
        const player = this.players[this.turn];
        if (this.deck.length === 0) return;
        const card = this.deck.pop();
        player.hand = sortCards([...player.hand, card]);
        this.emit({ type: 'draw', seat: this.turn, card });
    }

    // 1回の終わり：勝った人（出し切った人か、行き詰まりなら残りが一番少ない人）に得点
    finishRound(reason, emptied) {
        const points = this.players.map(p => handPoints(p.hand));
        let winner = emptied;
        if (reason === 'stuck') {
            const best = Math.min(...points);
            const leaders = points.map((v, seat) => (v === best ? seat : -1)).filter(seat => seat >= 0);
            winner = leaders.length === 1 ? leaders[0] : null;
        }
        const gains = this.players.map(() => 0);
        if (winner !== null) {
            gains[winner] = points.reduce((sum, v, seat) => (seat === winner ? sum : sum + v - points[winner]), 0);
            this.scores[winner] += gains[winner];
        }
        this.turn = null;
        this.emit({
            type: 'roundEnd', round: this.round, reason, winner, points, gains, scores: [...this.scores],
            hands: this.players.map(p => [...p.hand])
        });
        if (reason === 'stuck') {
            this.log(winner === null ? '行き詰まりで、引き分け（点は動かず）' : `行き詰まり：残りが一番少ない${this.players[winner].name}が${gains[winner]}点`);
        } else {
            this.log(`${this.players[winner].name}が出し切って${gains[winner]}点`);
        }
        if (this.round >= this.options.rounds) return this.endGame();
        this.deal();
    }

    endGame() {
        this.phase = 'end';
        const best = Math.max(...this.scores);
        this.winners = this.scores.map((v, seat) => (v === best ? seat : -1)).filter(seat => seat >= 0);
        this.emit({ type: 'end', winners: [...this.winners], scores: [...this.scores] });
        this.log(`${this.winners.map(id => this.players[id].name).join('・')}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            rounds: this.options.rounds,
            starter: this.starter,
            scores: [...this.scores],
            turn: this.turn,
            acted: this.acted,
            deckCount: this.deck.length,
            piles: this.piles.map(pile => [...pile]),
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length }))
        };
    }

    // 手札は本人にしか見せないので、イベントには全員分を付けておき、ビューを作るときに本人の分だけにする
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState(), hands: this.players.map(p => [...p.hand]) });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    // 保存する形（参加者・設定・操作の記録）。オンライン対戦のサーバーもこの形で保存する
    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    // 操作の記録から同じゲームを作り直す
    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}
