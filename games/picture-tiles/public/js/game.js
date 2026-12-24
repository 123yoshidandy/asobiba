/**
 * ぽんと絵そろえのルール（DOM に触れない）
 * 手は9枚。1枚引いて1枚捨てる。10枚（引いた分か、人の捨て牌）のうち、同じ絵3枚の組が3つできれば、あがり
 */

import RecordedGame from './record.js';
import { shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const HAND_SIZE = 9;
export const SETTINGS = { rounds: ['3', '1', '5'] };
export const PICTURES = ['りんご', 'みかん', 'ぶどう', 'くるま', 'ふね', 'ひこうき', 'ねこ', 'さかな', 'ことり'];
export const GROUPS = ['くだもの', 'のりもの', 'いきもの'];
export const KINDS = 'abcdefghi';
export const COPIES = 9;

// 牌は1文字。小文字がふつう、大文字がキラキラ（各絵に1枚）
export const kindOf = (tile) => KINDS.indexOf(tile.toLowerCase());
export const isStar = (tile) => tile !== tile.toLowerCase();
export const tileName = (tile) => `${PICTURES[kindOf(tile)]}${isStar(tile) ? '（キラキラ）' : ''}`;
export const DECK = [...KINDS].flatMap(k => [...Array(COPIES - 1).fill(k), k.toUpperCase()]);
export const sortHand = (hand) => hand.sort((a, b) => kindOf(a) - kindOf(b) || (isStar(a) ? -1 : 1));

export function countKinds(tiles) {
    const counts = Array(PICTURES.length).fill(0);
    tiles.forEach(t => { counts[kindOf(t)]++; });
    return counts;
}

// 3組の絵の選び方（重なりあり）すべて
export const TARGETS = [];
for (let a = 0; a < 9; a++) for (let b = a; b < 9; b++) for (let c = b; c < 9; c++) TARGETS.push([a, b, c]);

export const groupOf = (kind) => Math.floor(kind / 3);

// 3組の絵の役（キラキラを除く点）
export function yakuOf([a, b, c]) {
    const list = [{ name: 'そろった', points: 20 }];
    const groups = new Set([a, b, c].map(groupOf)).size;
    if (a === b && b === c) list.push({ name: '9枚とも同じ絵', points: 200 });
    else {
        if (a === b || b === c) list.push({ name: '同じ絵が2組', points: 40 });
        if (groups === 1) list.push(a !== b && b !== c ? { name: '仲間の3種類', points: 80 } : { name: '同じ仲間の3組', points: 50 });
        else if (groups === 3) list.push({ name: '3つの仲間', points: 30 });
    }
    return list;
}

// あがれるなら、点がいちばん高い組み方を返す（あがれなければ null）
export function bestWin(tiles) {
    const counts = countKinds(tiles);
    const stars = Array(9).fill(0);
    tiles.forEach(t => { if (isStar(t)) stars[kindOf(t)]++; });
    let best = null;
    for (const target of TARGETS) {
        const need = Array(9).fill(0);
        target.forEach(k => { need[k] += 3; });
        if (need.some((n, k) => n > counts[k])) continue;
        const star = need.reduce((sum, n, k) => sum + Math.min(n, stars[k]), 0);
        const yaku = yakuOf(target);
        if (star) yaku.push({ name: `キラキラ×${star}`, points: 10 * star });
        const points = yaku.reduce((sum, y) => sum + y.points, 0);
        if (!best || points > best.points) best = { target, yaku, points, need, stars: [...stars] };
    }
    return best;
}

// あがりの9枚を、手から取り出して並べる（キラキラを先に使う）
function pickWinning(tiles, need) {
    const left = [...need];
    return sortHand([...tiles]).filter(t => {
        const k = kindOf(t);
        if (!left[k]) return false;
        left[k]--;
        return true;
    });
}

export default class Game extends RecordedGame {
    static COMMAND_FIELDS = { discard: ['tile'], tsumo: [], ron: [], pass: [], next: [] };

    constructor(players, options = {}) {
        super(players, options, { min: MIN_PLAYERS, max: MAX_PLAYERS });
        this.options.rounds = SETTINGS.rounds.includes(options.rounds) ? options.rounds : SETTINGS.rounds[0];
        this.scores = Array(this.players.length).fill(0);
        this.history = [];
        this.start = Math.floor(this.random() * this.players.length);
        this.round = 0;
        this.deal();
    }

    deal() {
        const n = this.players.length;
        this.round++;
        const deck = shuffle([...DECK], this.random);
        this.hands = this.players.map((_, i) => sortHand(deck.slice(i * HAND_SIZE, (i + 1) * HAND_SIZE)));
        this.wall = deck.slice(n * HAND_SIZE);
        this.rivers = this.players.map(() => []);
        this.last = null;      // 直前の捨て牌
        this.result = null;    // 局の結果
        this.claims = [];
        this.ready = [];
        this.log(`${this.round}局目を配りました`);
        this.drawFor((this.start + this.round - 1) % n);
    }

    drawFor(seat) {
        this.turn = seat;
        this.drawn = this.wall.shift();
        this.hands[seat].push(this.drawn);
        this.phase = 'discard';
    }

    actors() {
        if (this.phase === 'discard') return [this.turn];
        if (this.phase === 'claim') return [this.claims[0]];
        if (this.phase === 'show') return this.players.filter(p => !this.ready.includes(p.id)).map(p => p.id);
        return [];
    }

    // 画面で捨て牌を見せる時間（ミリ秒）
    pause() {
        return this.phase === 'discard' && this.last ? 500 : 0;
    }

    canTsumo(seat) {
        return this.phase === 'discard' && this.turn === seat && Boolean(bestWin(this.hands[seat]));
    }

    handle(seat, command) {
        if (command.type === 'next') {
            if (this.phase !== 'show' || this.ready.includes(seat)) return this.fail('今は進めません');
            this.ready.push(seat);
            if (this.ready.length === this.players.length) this.afterRound();
            return true;
        }
        if (command.type === 'ron' || command.type === 'pass') {
            if (this.phase !== 'claim' || this.claims[0] !== seat) return this.fail('今は言えません');
            if (command.type === 'ron') this.win(seat, [...this.hands[seat], this.last.tile], this.last.seat);
            else {
                this.claims.shift();
                if (!this.claims.length) this.nextTurn();
            }
            return true;
        }
        if (this.phase !== 'discard' || this.turn !== seat) return this.fail('あなたの番ではありません');
        if (command.type === 'tsumo') {
            if (!this.canTsumo(seat)) return this.fail('まだそろっていません');
            this.win(seat, this.hands[seat], null);
            return true;
        }
        const at = this.hands[seat].indexOf(command.tile);
        if (at < 0) return this.fail('その牌は持っていません');
        this.hands[seat].splice(at, 1);
        sortHand(this.hands[seat]);
        this.drawn = null;
        this.rivers[seat].push(command.tile);
        this.last = { seat, tile: command.tile };
        this.log(`${this.players[seat].name}：${tileName(command.tile)}を捨てました`);
        const n = this.players.length;
        this.claims = Array.from({ length: n - 1 }, (_, i) => (seat + 1 + i) % n)
            .filter(s => bestWin([...this.hands[s], command.tile]));
        if (this.claims.length) this.phase = 'claim';
        else this.nextTurn();
        return true;
    }

    nextTurn() {
        if (!this.wall.length) {
            this.result = { winner: null };
            this.log('山がなくなりました。この局は引き分けです');
            this.showRound();
            return;
        }
        this.drawFor((this.last.seat + 1) % this.players.length);
    }

    win(seat, tiles, from) {
        const best = bestWin(tiles);
        const n = this.players.length;
        const points = best.points;
        const change = Array(n).fill(0);
        change[seat] = points;
        if (from !== null) change[from] = -points;
        else {
            const each = Math.round(points / (n - 1) / 10) * 10;
            change.forEach((_, i) => { if (i !== seat) change[i] = -each || 0; });
        }
        change.forEach((v, i) => { this.scores[i] += v; });
        this.result = { winner: seat, from, points, yaku: best.yaku, tiles: pickWinning(tiles, best.need), change };
        this.log(`${this.players[seat].name}の${from === null ? 'ツモ' : 'ロン'}！ ${points}点（${best.yaku.map(y => y.name).join('・')}）`);
        this.showRound();
    }

    showRound() {
        this.history.push({ round: this.round, winner: this.result.winner, points: this.result.points ?? 0 });
        this.phase = 'show';
        this.turn = null;
        this.ready = [];
    }

    afterRound() {
        if (this.round < Number(this.options.rounds)) {
            this.deal();
            return;
        }
        this.phase = 'end';
        const top = Math.max(...this.scores);
        this.winners = this.players.filter(p => this.scores[p.id] === top).map(p => p.id);
    }
}
