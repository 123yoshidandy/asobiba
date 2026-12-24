/**
 * ミニブリッジ（Mini Bridge）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋スート」の2文字（例：'9C'・'TD'・'JS'・'AH'）。T は10。スートは C♣・D♦・S♠・H♥
 * 切り札の 'N' は「切り札なし」。席は時計回りに 0→1→2→3。向かい合う席（0と2、1と3）が組
 *
 * 流れ：配る → 全員の手札の点（A4・K3・Q2・J1）を公開 → 点の多い組の、点の多い人が宣言者 →
 *       相手の手札（ダミー）を全員に公開 → 宣言者が切り札と「部分点／ゲーム」を決める → 13トリック → 得点
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const PLAYERS = 4;
export const HAND_SIZE = 13;
export const SUITS = ['S', 'H', 'D', 'C'];
export const TRUMPS = ['S', 'H', 'D', 'C', 'N'];
export const LEVEL_IDS = ['part', 'game'];
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const DEALS = [4, 8];
export const DEFAULT_DEALS = 4;
export const FIRST_DEALER = 3;
const MAX_LOGS = 200;
const MAX_EVENTS = 16; // 画面は、前に見たより後の分だけを再生する
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { contract: ['trump', 'level'], play: ['card'] };

export const normalizeDeals = (value) => (DEALS.includes(Number(value)) ? Number(value) : DEFAULT_DEALS);
export const SUIT_NAMES = { S: 'スペード', H: 'ハート', D: 'ダイヤ', C: 'クラブ', N: '切り札なし' };
export const LEVEL_NAMES = { part: '部分点', game: 'ゲーム' };
export const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
export const teamOf = (seat) => seat % 2;
export const partnerOf = (seat) => (seat + 2) % 4;
export const suitOf = (card) => card[1];
export const rankIndex = (card) => RANKS.indexOf(card[0]);
export const rankName = (card) => (card[0] === 'T' ? '10' : card[0]);
const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const cardText = (card) => `${SUIT_MARKS[card[1]]}${rankName(card)}`;
export const HCP = { A: 4, K: 3, Q: 2, J: 1 };
export const pointsOf = (cards) => cards.reduce((sum, c) => sum + (HCP[c[0]] ?? 0), 0);

// 約束したトリックの数。部分点は7、ゲームは 切り札なし9・メジャー（♠♥）10・マイナー（♦♣）11
export function tricksNeeded(trump, level) {
    if (level !== 'game') return 7;
    return trump === 'N' ? 9 : trump === 'S' || trump === 'H' ? 10 : 11;
}

// 6トリックを超えた n トリックの点：マイナー20、メジャー30、切り札なしは最初が40であとは30
export function trickPoints(trump, n) {
    if (n <= 0) return 0;
    if (trump === 'N') return 40 + 30 * (n - 1);
    return (trump === 'D' || trump === 'C' ? 20 : 30) * n;
}

export const BONUS = { part: 50, game: 300 };
export const UNDER_PENALTY = 50;

// 1回の得点。取れば宣言側にトリックの点と加点、落とせば相手側に不足1つにつき50点
export function contractScore(trump, level, tricks) {
    const need = tricksNeeded(trump, level);
    if (tricks >= need) return { made: true, declarer: trickPoints(trump, tricks - 6) + BONUS[level], defenders: 0 };
    return { made: false, declarer: 0, defenders: (need - tricks) * UNDER_PENALTY };
}

export const contractText = (contract) => `${contract.trump === 'N' ? '切り札なし' : `${SUIT_MARKS[contract.trump]}${SUIT_NAMES[contract.trump]}`}の${LEVEL_NAMES[contract.level]}（${contract.need}トリック）`;

export function cardPower(card, trump, led) {
    const suit = suitOf(card);
    if (suit === trump) return 100 + rankIndex(card);
    return suit === led ? 10 + rankIndex(card) : 0;
}

export const cardValue = (card, trump) => (suitOf(card) === trump ? 100 + rankIndex(card) : rankIndex(card));

// 手札の並び：スートは赤と黒が交互になるように、強い順
export function sortCards(cards) {
    return [...cards].sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankIndex(b) - rankIndex(a));
}

export function trickWinner(trick, trump) {
    const led = suitOf(trick[0].card);
    return trick.reduce((best, t) => (cardPower(t.card, trump, led) > cardPower(best.card, trump, led) ? t : best)).seat;
}

// 出せる札。最初のスートを持っていれば、それだけ
export function legalCards(hand, trick) {
    if (trick.length === 0) return [...hand];
    const led = suitOf(trick[0].card);
    const follow = hand.filter(c => suitOf(c) === led);
    return follow.length > 0 ? follow : [...hand];
}

// 宣言者を決める：点の多い組の、点の多い人（同じ点なら、親の左隣から時計回りで先の人）。20対20は null（配り直し）
export function chooseDeclarer(points, dealer) {
    const totals = [points[0] + points[2], points[1] + points[3]];
    if (totals[0] === totals[1]) return null;
    const team = totals[0] > totals[1] ? 0 : 1;
    const order = [1, 2, 3, 4].map(i => (dealer + i) % PLAYERS).filter(seat => teamOf(seat) === team);
    return points[order[1]] > points[order[0]] ? order[1] : order[0];
}

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, deals }
    constructor(players, options = {}) {
        if (players.length !== PLAYERS) throw new Error(`人数は${PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, deals: normalizeDeals(options.deals) };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], tricks: 0
        }));
        this.scores = [0, 0];      // 組ごとの得点
        this.round = 0;
        this.dealer = null;
        this.phase = 'contract';   // contract：宣言者が決める / play：出す / end：終わり
        this.points = [0, 0, 0, 0];
        this.declarer = null;
        this.dummy = null;
        this.contract = null;      // { trump, level, need }
        this.trick = [];
        this.trickNo = 1;
        this.tricksDone = [];
        this.played = [];
        this.teamTricks = [0, 0];
        this.turn = null;          // 札を出す席（ダミーの番もある）
        this.history = [];         // 配りごとの結果
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    // turn の席の札を実際に選ぶ人（ダミーの番は宣言者）
    controllerOf(seat) {
        return seat === this.dummy ? this.declarer : seat;
    }

    // 今操作が必要な人
    actors() {
        if (this.phase === 'contract') return [this.declarer];
        return this.phase === 'play' ? [this.controllerOf(this.turn)] : [];
    }

    // 出せる札（操作する人にだけ。ダミーの番なら、ダミーの手から）
    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.controllerOf(this.turn)) return [];
        return legalCards(this.players[this.turn].hand, this.trick);
    }

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        const ok = command.type === 'contract' ? this.declare(playerId, command) : this.play(playerId, command);
        if (!ok) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'contract', trump, level }：宣言者が決める
    declare(seat, { trump, level }) {
        if (this.phase !== 'contract') return this.fail('今は宣言できません');
        if (seat !== this.declarer) return this.fail('宣言者ではありません');
        if (!TRUMPS.includes(trump) || !LEVEL_IDS.includes(level)) return this.fail('宣言が正しくありません');
        this.contract = { trump, level, need: tricksNeeded(trump, level) };
        this.phase = 'play';
        this.turn = (this.declarer + 1) % PLAYERS;
        this.log(`${this.players[seat].name}の宣言：${contractText(this.contract)}`);
        this.emit({ type: 'contract', seat, contract: { ...this.contract } });
        return true;
    }

    // { type: 'play', card }：手番の席の札を出す（ダミーの番は宣言者が操作する）
    play(playerId, { card }) {
        if (this.phase !== 'play') return this.fail('今は札を出せません');
        const seat = this.turn;
        if (playerId !== this.controllerOf(seat)) return this.fail('あなたの番ではありません');
        const hand = this.players[seat].hand;
        if (typeof card !== 'string' || !hand.includes(card)) return this.fail('持っていない札です');
        if (!legalCards(hand, this.trick).includes(card)) return this.fail('出された札のスートを出してください');
        hand.splice(hand.indexOf(card), 1);
        this.trick.push({ seat, card });
        this.played.push(card);
        if (this.trick.length < PLAYERS) {
            this.turn = (seat + 1) % PLAYERS;
            this.emit({ type: 'play', seat, card });
            return true;
        }
        this.turn = null;
        this.emit({ type: 'play', seat, card });
        this.finishTrick();
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        this.dealer = (FIRST_DEALER + this.round - 1) % PLAYERS;
        let hands;
        let declarer = null;
        // 20対20は配り直す
        for (let guard = 0; declarer === null && guard < 100; guard++) {
            const deck = shuffle([...DECK], this.random);
            hands = [0, 1, 2, 3].map(i => deck.slice(i * HAND_SIZE, (i + 1) * HAND_SIZE));
            this.points = hands.map(pointsOf);
            declarer = chooseDeclarer(this.points, this.dealer);
            if (declarer === null) this.log('点が20対20のため、配り直します');
        }
        this.players.forEach((p, seat) => {
            p.hand = sortCards(hands[seat]);
            p.tricks = 0;
        });
        this.declarer = declarer;
        this.dummy = partnerOf(declarer);
        this.contract = null;
        this.trick = [];
        this.trickNo = 1;
        this.tricksDone = [];
        this.played = [];
        this.teamTricks = [0, 0];
        this.phase = 'contract';
        this.turn = declarer;
        this.log(`第${this.round}回：点は ${this.players.map((p, i) => `${p.name} ${this.points[i]}`).join('、')}。宣言者は${this.players[declarer].name}、ダミーは${this.players[this.dummy].name}`);
        this.emit({ type: 'deal', round: this.round, dealer: this.dealer, declarer });
    }

    finishTrick() {
        const winner = trickWinner(this.trick, this.contract.trump);
        const cards = this.trick.map(t => ({ ...t }));
        this.teamTricks[teamOf(winner)]++;
        this.players[winner].tricks++;
        this.tricksDone.push({ plays: cards, winner });
        this.trick = [];
        const shown = cards.map(t => `${this.players[t.seat].name} ${cardText(t.card)}`).join('、');
        this.log(`${this.trickNo}トリック目：${shown} → ${this.players[winner].name}が取る`);
        const last = this.trickNo >= HAND_SIZE;
        const trickNo = this.trickNo;
        if (!last) {
            this.trickNo++;
            this.turn = winner;
        }
        this.emit({ type: 'trick', winner, cards, trickNo });
        if (last) this.finishHand();
    }

    finishHand() {
        const team = teamOf(this.declarer);
        const tricks = this.teamTricks[team];
        const score = contractScore(this.contract.trump, this.contract.level, tricks);
        const gained = [0, 0];
        gained[team] = score.declarer;
        gained[1 - team] = score.defenders;
        this.scores[0] += gained[0];
        this.scores[1] += gained[1];
        this.turn = null;
        const result = {
            round: this.round, declarer: this.declarer, contract: { ...this.contract }, tricks, made: score.made, gained, scores: [...this.scores]
        };
        this.history.push(result);
        this.log(score.made
            ? `宣言達成（${tricks}トリック）：宣言側に${score.declarer}点`
            : `宣言失敗（${tricks}トリック）：相手側に${score.defenders}点`);
        this.emit({ type: 'handEnd', ...result });
        if (this.round >= this.options.deals) return this.endGame();
        this.deal();
    }

    endGame() {
        this.phase = 'end';
        const [a, b] = this.scores;
        this.winners = a === b ? [0, 1, 2, 3] : a > b ? [0, 2] : [1, 3];
        this.log(a === b ? '同点で引き分けです' : `${this.winners.map(id => this.players[id].name).join('と')}の組の勝ちです`);
        this.emit({ type: 'end', winners: [...this.winners], scores: [...this.scores] });
    }

    // ---- 道具 ----

    // 全員に見せてよい状態。ダミーの手札は、公開するので入れる
    publicState() {
        return {
            phase: this.phase,
            round: this.round,
            dealer: this.dealer,
            deals: this.options.deals,
            scores: [...this.scores],
            points: [...this.points],
            declarer: this.declarer,
            dummy: this.dummy,
            contract: this.contract ? { ...this.contract } : null,
            turn: this.turn,
            trickNo: this.trickNo,
            trick: this.trick.map(t => ({ ...t })),
            played: [...this.played],
            teamTricks: [...this.teamTricks],
            dummyHand: this.dummy === null ? [] : [...this.players[this.dummy].hand],
            players: this.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, tricks: p.tricks }))
        };
    }

    // 手札は本人にしか見せないので、イベントには全員分を付けておき、ビューを作るときに本人の分だけにする
    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState(), hands: this.players.map(p => [...p.hand]) });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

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

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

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
