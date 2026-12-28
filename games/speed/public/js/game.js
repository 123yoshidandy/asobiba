/**
 * スピードのルールと状態（DOM に依存しない。ブラウザ・サーバー・テストで同じものを使う）
 *
 * トランプ 52 枚を赤（ハート・ダイヤ）と黒（スペード・クラブ）に分け、26 枚ずつを持つ（席0が赤、席1が黒）
 * 自分の山札から 4 枚を表にして場札に並べる。真ん中の台札は 2 か所
 * 「スピード！」の掛け声で、2人が同時に山札の一番上を台札に出す（席0は台札0、席1は台札1へ）
 * 手番はない。場札のうち、台札と数字が1つ違いのカード（K と A はつながる）を、どちらの台札にも早い者勝ちで出せる
 * 出して空いた場所には、山札からすぐ1枚を補う（山札がなくなれば空いたまま）
 * どちらも出せなくなったら、もう一度「スピード！」で台札をめくり直す。山札がない人は、場札の左端の1枚を出す
 * 先に山札と場札をなくした人の勝ち。めくり直しで2人が同時になくなったら引き分け
 * ジョーカーあり（設定）：1人に1枚ずつ足す。ジョーカーはどのカードにも出せ、ジョーカーの上にはどのカードも出せる
 *
 * 4人（2組）：席 0・2 の赤の組と、席 1・3 の黒の組。組の色の札を2人で半分ずつ持つ（場札4枚と山札）。台札2か所は共有
 * 自分の場札のほかに、組の相手の場札も出せる（command の owner。空いた場所には持ち主の山札から補う）
 * 「スピード！」は、組ごとに、山札の多い方の人が1枚出す。組の2人の札がすべてなくなった組の勝ち
 *
 * 早さを競うゲームなので、操作には時刻 t（対戦の始まりからのミリ秒）が付く。時刻は記録に入り、記録から同じ展開を再現できる
 * ロジックは時計を見ない。t は操作を送る側（ローカルの時計・サーバーの時計）が決める
 * 断る操作は状態を変えない（判定をすべて済ませてから変える）
 */

import { createRandom, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const SLOTS = 4;                 // 場札の数
export const PILES = 2;                 // 台札の数
export const TEAM_PLAYERS = 4;          // 組で遊ぶときの人数
export const teamOf = seat => seat % 2; // 席の組（2人のときは席と同じ）
export const RANKS = 13;
export const JOKER_BLACK = 52;
export const JOKER_RED = 53;
export const START_MS = 2400;           // 始まりの「よーい」から、最初の「スピード！」まで
export const FLIP_WAIT_MS = 1600;       // どちらも出せなくなってから、めくり直すまで
export const IDLE_MS = 10000;           // 出せるカードがあるのに、この間どちらも出さなければ、めくり直す（止まったままにしない）
export const MODES = ['cpu', 'online'];
export const LEVELS = ['easy', 'normal', 'strong'];
// 旧い強さの名前（hard など）を今の名前に読み替える（保存・部屋の設定・画面で読むときに通す）
const OLD_LEVELS = { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' };
export const normalizeLevel = createNormalizeLevel({ aliases: OLD_LEVELS });
const LOG_LIMIT = 200;

// カードは 0〜51（スート×13＋数字−1。スートは 0 スペード・1 クラブ・2 ハート・3 ダイヤ）と、ジョーカー 52（黒）・53（赤）
export const SUIT_MARKS = ['♠', '♣', '♥', '♦'];
export const RANK_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const isJoker = card => card >= 52;
export const cardRank = card => (card % RANKS) + 1;
export const cardSuit = card => Math.floor(card / RANKS);
export const isRed = card => card === JOKER_RED || (card >= 26 && card < 52);
export const cardLabel = card => (isJoker(card) ? 'ジョーカー' : `${SUIT_MARKS[cardSuit(card)]}${RANK_LABELS[cardRank(card) - 1]}`);

// card を、一番上が top の台札に出せるか（数字が1つ違い。K と A はつながる。ジョーカーは何にでも出せ、何でも受ける）
export function fits(card, top) {
    if (card === null || card === undefined || top === null || top === undefined) return false;
    if (isJoker(card) || isJoker(top)) return true;
    const diff = Math.abs(cardRank(card) - cardRank(top));
    return diff === 1 || diff === RANKS - 1;
}

export default class Game {
    // players: [{ name, isCPU }]（2人、または2組の4人）、options: { seed, mode, level, joker }
    constructor(players, { seed = 1, mode = 'cpu', level = 'normal', joker = false } = {}) {
        if (!Array.isArray(players) || (players.length !== 2 && players.length !== TEAM_PLAYERS)) throw new Error('人数が正しくありません');
        this.seed = seed >>> 0;
        this.mode = MODES.includes(mode) ? mode : 'cpu';
        this.level = normalizeLevel(level);
        this.joker = Boolean(joker);
        const random = createRandom(this.seed);
        this.teams = players.length === TEAM_PLAYERS;
        // 組の色の札を切る（裏の山札。末尾が一番上）。組で遊ぶときは、2人で半分ずつ分ける
        const decks = [0, 1].map(team => {
            const cards = Array.from({ length: 26 }, (_, i) => (team === 0 ? 26 : 0) + i);
            if (this.joker) cards.push(team === 0 ? JOKER_RED : JOKER_BLACK);
            return shuffle(cards, random);
        });
        this.players = players.map((player, seat) => {
            const deck = decks[teamOf(seat)];
            const stock = this.teams ? deck.splice(0, Math.ceil(deck.length / (seat < 2 ? 2 : 1))) : deck;
            const tableau = Array.from({ length: SLOTS }, () => stock.pop());
            return {
                seat,
                name: String(player.name ?? `P${seat + 1}`),
                isCPU: Boolean(player.isCPU),
                stock,
                tableau,                                // 場札（空いた場所は null）
                slotSince: Array(SLOTS).fill(0),        // 場札がその場所に置かれた時刻
                actedAt: 0,                             // 最後に自分が出した（めくり直した）時刻
                plays: 0                                // 場札から出した枚数
            };
        });
        this.piles = Array.from({ length: PILES }, () => []);   // 台札（末尾が一番上）
        this.pileSince = Array(PILES).fill(0);                  // 台札の一番上が変わった時刻
        this.version = 0;                 // 見えているカードが変わるたびに増える
        this.changedAt = 0;               // 見えているカードが最後に変わった時刻
        this.lastT = 0;                   // 最後の操作の時刻（記録の時刻は減らない）
        this.flips = 0;                   // 「スピード！」の回数
        this.phase = 'play';
        this.endT = null;
        this.commands = [];
        this.logs = [];
        this.events = [];                 // 起きたこと（画面の演出と音が拾う）。{ id, type, seat?, t, ... }
        this.eventCount = 0;
        this.lastError = null;
        this.result = null;
    }

    static replay(players, options, commands) {
        const game = new Game(players, options);
        for (const entry of commands) {
            const { seat, ...command } = entry;
            if (!game.applyCommand(seat, command)) {
                throw new Error(`記録を再現できません（${game.commands.length + 1} 手目：${game.lastError}）`);
            }
        }
        return game;
    }

    get isOver() {
        return this.phase === 'end';
    }

    // 台札の一番上（なければ null）
    tops() {
        return this.piles.map(pile => (pile.length ? pile[pile.length - 1] : null));
    }

    // 残りの枚数（山札と場札）
    cardsLeft(seat) {
        const player = this.players[seat];
        return player.stock.length + player.tableau.filter(card => card !== null).length;
    }

    // 組の相手の席（2人のときは null）
    partnerOf(seat) {
        return this.teams ? (seat + 2) % TEAM_PLAYERS : null;
    }

    // 組の残りの枚数（2人のときは、その人の残り）
    teamLeft(team) {
        return this.players.reduce((sum, player) => sum + (teamOf(player.seat) === team ? this.cardsLeft(player.seat) : 0), 0);
    }

    // 席が自分の場札から今出せる手（{ slot, pile } の一覧）。組の相手の場札は、partnerOf の席で調べる
    legalPlays(seat) {
        const player = this.players[seat];
        if (!player || this.isOver) return [];
        const tops = this.tops();
        const plays = [];
        player.tableau.forEach((card, slot) => {
            tops.forEach((top, pile) => {
                if (fits(card, top)) plays.push({ slot, pile });
            });
        });
        return plays;
    }

    // どちらも出せない（「スピード！」でめくり直す）
    stuck() {
        return !this.isOver && this.players.every(player => this.legalPlays(player.seat).length === 0);
    }

    // めくり直す時刻（どちらも出せなければ少し待って、出せるのに誰も出さなければ長く待って）
    flipDue() {
        if (this.isOver) return Infinity;
        const wait = this.stuck() ? (this.flips === 0 ? START_MS : FLIP_WAIT_MS) : IDLE_MS;
        return Math.max(this.changedAt + wait, this.lastT);
    }

    // ===== 操作 =====

    // command: { type: 'play', slot, pile, owner?, card?, count?, t } / { type: 'flip', t }
    applyCommand(seat, command) {
        this.lastError = null;
        const player = Number.isInteger(seat) ? this.players[seat] : null;
        if (!player) return this.fail('席が正しくありません');
        if (this.phase !== 'play') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object') return this.fail('今はその操作はできません');
        const rawT = command.t;
        if (typeof rawT !== 'number' || !Number.isFinite(rawT) || rawT < 0) return this.fail('時刻が正しくありません');
        const t = Math.max(Math.round(rawT), this.lastT);

        switch (command.type) {
            case 'play': return this.play(player, command, t);
            case 'flip': return this.flip(player, t);
            default: return this.fail('今はその操作はできません');
        }
    }

    // 場札 slot を台札 pile に出す。owner を付けると、組の相手の場札を出す
    // card：出した人が見ていた場札のカード（組で遊ぶとき。組の相手が先に出して、次のカードに替わっていたら断る）
    // count：出した人が見ていた台札の枚数。見ていた台札から変わっていて（先に出された）出せなくなっていたら、「間に合いませんでした」で断る
    play(player, { slot, pile, count, owner = player.seat, card: seen }, t) {
        if (owner !== player.seat && owner !== this.partnerOf(player.seat)) return this.fail('今はその操作はできません');
        const holder = this.players[owner];
        if (!Number.isInteger(slot) || slot < 0 || slot >= SLOTS) return this.fail('今はその操作はできません');
        if (!Number.isInteger(pile) || pile < 0 || pile >= PILES) return this.fail('今はその操作はできません');
        const card = holder.tableau[slot];
        if (Number.isInteger(seen) && card !== seen) return this.fail('間に合いませんでした');
        if (card === null) return this.fail('そこにカードはありません');
        const stack = this.piles[pile];
        const top = stack.length ? stack[stack.length - 1] : null;
        if (!fits(card, top)) {
            const late = Number.isInteger(count) && count !== stack.length;
            return this.fail(late ? '間に合いませんでした' : 'そのカードは出せません');
        }
        const other = owner !== player.seat;
        this.record(player.seat, { type: 'play', slot, pile, ...(other ? { owner } : {}), t });
        stack.push(card);
        this.pileSince[pile] = t;
        const drawn = holder.stock.length > 0;
        holder.tableau[slot] = drawn ? holder.stock.pop() : null;
        holder.slotSince[slot] = t;
        player.actedAt = t;
        holder.plays += 1;
        this.changed(t);
        this.log(`${player.name}：${other ? `${holder.name}の ` : ''}${cardLabel(card)} を ${cardLabel(top)} の上へ`);
        // seat は場札の持ち主。組の相手の札を出したときは、by に出した人
        this.emit({ type: 'play', seat: holder.seat, ...(other ? { by: player.seat } : {}), slot, pile, card, drawn, t });
        this.checkEnd(t);
        return true;
    }

    // 「スピード！」：2人が同時に、山札の一番上（なければ場札の左端）を台札に出す
    // どちらも出せないときはいつでも、出せるカードがあるときは、長く誰も出さなかったときだけ
    flip(player, t) {
        const stuck = this.stuck();
        if (!stuck && t < this.changedAt + IDLE_MS) return this.fail('まだ出せるカードがあります');
        this.record(player.seat, { type: 'flip', t });
        const cards = [];
        const from = [];
        const seats = [];
        for (const team of [0, 1]) {
            const each = this.flipSource(team);
            seats.push(each.seat);
            let card;
            if (each.stock.length > 0) {
                card = each.stock.pop();
                from.push('stock');
            } else {
                const slot = each.tableau.findIndex(c => c !== null);
                card = each.tableau[slot];
                each.tableau[slot] = null;
                each.slotSince[slot] = t;
                from.push(slot);
            }
            this.piles[team].push(card);
            this.pileSince[team] = t;
            cards.push(card);
        }
        for (const each of this.players) each.actedAt = t;
        this.flips += 1;
        this.changed(t);
        this.log(`スピード！ ${cards.map(cardLabel).join(' と ')}`);
        this.emit({ type: 'flip', cards, from, first: this.flips === 1, idle: !stuck, ...(this.teams ? { seats } : {}), t });
        this.checkEnd(t);
        return true;
    }

    // 「スピード！」で組のカードを出す人：山札の多い方（どちらもなければ、場札の多い方）。同じなら、回ごとに交互
    flipSource(team) {
        if (!this.teams) return this.players[team];
        const members = [this.players[team], this.players[team + 2]];
        if (this.flips % 2) members.reverse();
        const weight = player => player.stock.length * 100 + this.cardsLeft(player.seat);
        return weight(members[1]) > weight(members[0]) ? members[1] : members[0];
    }

    // ===== 進行 =====

    checkEnd(t) {
        if (this.isOver) return;
        const left = this.players.map(player => this.cardsLeft(player.seat));
        const teamLeft = [this.teamLeft(0), this.teamLeft(1)];
        if (teamLeft.every(count => count > 0)) return;
        this.phase = 'end';
        this.endT = t;
        const winners = this.players.filter(player => teamLeft[teamOf(player.seat)] === 0).map(player => player.seat);
        const standings = [...this.players]
            .sort((a, b) => teamLeft[teamOf(a.seat)] - teamLeft[teamOf(b.seat)] || teamOf(a.seat) - teamOf(b.seat) || a.seat - b.seat)
            .map(player => ({ seat: player.seat, left: left[player.seat], plays: player.plays, rank: teamLeft[teamOf(player.seat)] === 0 ? 1 : 2 }));
        this.result = { time: t, flips: this.flips, standings, winners };
        const names = winners.map(seat => this.players[seat].name).join('・');
        this.log(winners.length === this.players.length ? '同時になくなり、引き分け' : `${names}${this.teams ? 'の組' : ' '}の勝ち`);
        this.emit({ type: 'end', t });
    }

    changed(t) {
        this.version += 1;
        this.changedAt = t;
    }

    // ===== 記録 =====

    record(seat, command) {
        this.commands.push({ seat, ...command });
        this.lastT = command.t;
    }

    emit(event) {
        this.eventCount += 1;
        this.events.push({ id: this.eventCount, ...event });
        if (this.events.length > 30) this.events.shift();
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > LOG_LIMIT) this.logs.shift();
    }

    fail(message) {
        this.lastError = message;
        return false;
    }
}
