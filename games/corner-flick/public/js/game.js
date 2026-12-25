/**
 * 四隅はじきの進行（2人。カロムの遊び方）
 * - 先に打つ人が白、もう一方が黒。自分の色の駒を四隅の穴に落とすと、続けて打てる
 * - 赤い駒：自分の色を1個以上落としてから狙える。同じ打ちか次の打ちで自分の色を落とせなければ、中央へ戻る
 * - 打ち駒を落とすと反則：その打ちで落とした自分の駒と赤は戻り、さらに自分の駒を1個戻す（なければ貸し）。番は移る
 * - 赤が片づくまで、どちらの色の最後の駒も落とせない（戻って、番が移る）
 * - 自分の色を全部落とした人の勝ち。200打で決まらなければ、盤に残る駒の少ない人の勝ち
 */
import BaseGame from './core.js';
import { createRandom } from './random.js';
import { initialCoins, freeSpot, freePos, normalizeShot, runShot } from './physics.js';

export const PLAYER_COUNT = 2;
export const MAX_SHOTS = 200;
export const PER_COLOR = 9;
export const COMMAND_FIELDS = { flick: ['pos', 'aim', 'power'] };
export const COLOR_NAMES = { w: '白', b: '黒', q: '赤' };

export default class Game extends BaseGame {
    constructor(players, options = {}) {
        if (players.length !== PLAYER_COUNT) throw new Error('2人で遊びます');
        super(players, options.seed);
        this.options = { seed: this.seed };
        const first = createRandom(this.seed)() < 0.5 ? 0 : 1;
        this.state = { first, turn: first, coins: initialCoins(), pending: null, queenBy: null, due: [0, 0], shots: 0, result: null };
    }

    colorOf(seat) {
        return seat === this.state.first ? 'w' : 'b';
    }

    left(color) {
        return this.state.coins.filter(c => c.c === color).length;
    }

    get current() {
        return this.isOver() ? null : this.state.turn;
    }

    legalActions() {
        return this.isOver() ? [] : [{ type: 'flick', pos: 0, aim: 0, power: 0.5 }];
    }

    apply(seat, command) {
        if (command.type !== 'flick') return '操作が正しくありません';
        const { shot, error } = normalizeShot(command);
        if (error) return error;
        const s = this.state;
        shot.pos = freePos(s.coins, seat, shot.pos);
        const before = s.coins.map(c => ({ ...c }));
        const result = runShot(s.coins, shot, seat);
        const note = this.judge(seat, result);
        this.emit({ type: 'flick', seat, shot, before, after: s.coins.map(c => ({ ...c })), sunk: result.sunk, ...note });
        s.shots++;
        const winner = this.findWinner(seat);
        if (winner !== null) {
            s.result = { winners: winner };
            this.emit({ type: 'over', winners: winner });
        }
        return { type: 'flick', ...shot };
    }

    // 裁き：盤を直して、番を決める
    judge(seat, result) {
        const s = this.state;
        const own = this.colorOf(seat);
        const opp = own === 'w' ? 'b' : 'w';
        const queen = { id: 1, c: 'q' };
        s.coins = result.coins;
        const back = [];                 // 中央へ戻す駒
        let mine = result.sunk.filter(c => c.c === own);
        let theirs = result.sunk.filter(c => c.c === opp);
        const red = result.sunk.some(c => c.c === 'q');
        let again = false;
        let foul = false;
        let queenNote = null;
        const owned = () => PER_COLOR - this.left(own) - back.filter(c => c.c === own).length;

        if (result.striker) {
            foul = true;
            back.push(...mine);
            mine = [];
            if (red || s.pending === seat) {
                back.push(queen);
                queenNote = 'back';
            }
            s.pending = null;
            s.due[seat]++;
        } else {
            if (red) {
                if (mine.length) {
                    s.queenBy = seat;
                    queenNote = 'covered';
                } else if (owned() > 0) {
                    s.pending = seat;
                    queenNote = 'pending';
                    again = true;
                } else {
                    back.push(queen);
                    queenNote = 'back';
                }
            } else if (s.pending === seat) {
                if (mine.length) {
                    s.queenBy = seat;
                    queenNote = 'covered';
                } else {
                    back.push(queen);
                    queenNote = 'back';
                }
                s.pending = null;
            }
            if (mine.length) again = true;
        }

        // 赤が片づく前の「最後の駒」は戻す
        let last = false;
        if (s.queenBy === null) {
            if (mine.length && this.left(own) === 0) {
                back.push(mine.pop());
                last = true;
            }
            if (theirs.length && this.left(opp) === 0) {
                back.push(theirs.pop());
                last = true;
            }
            if (last) {
                again = false;
                if (s.pending === seat) {
                    back.push(queen);
                    s.pending = null;
                    queenNote = 'back';
                }
            }
        }
        for (const coin of back) s.coins.push({ id: coin.id, c: coin.c, ...freeSpot(s.coins) });
        // 貸しの分を、落としてある自分の駒から戻す
        while (s.due[seat] > 0 && this.left(own) < PER_COLOR) {
            const used = new Set(s.coins.map(c => c.id));
            const coin = initialCoins().find(c => c.c === own && !used.has(c.id));
            s.coins.push({ id: coin.id, c: own, ...freeSpot(s.coins) });
            s.due[seat]--;
        }
        s.coins.sort((a, b) => a.id - b.id);
        if (!again) s.turn = 1 - seat;
        return { foul, last, queen: queenNote, again };
    }

    findWinner(seat) {
        const s = this.state;
        if (s.queenBy !== null) {
            for (const who of [seat, 1 - seat]) if (this.left(this.colorOf(who)) === 0) return [who];
        }
        if (s.shots >= MAX_SHOTS) {
            const [a, b] = [0, 1].map(i => this.left(this.colorOf(i)));
            return a === b ? [0, 1] : [a < b ? 0 : 1];
        }
        return null;
    }
}

export function shotText(e) {
    if (e.foul) return '反則：打ち駒が落ちた';
    if (e.last) return '赤が片づくまで、最後の駒は落とせない';
    if (e.queen === 'covered') return '赤を取った';
    if (e.queen === 'pending') return '赤が落ちた。次の打ちで自分の色を落とす';
    if (e.queen === 'back') return '赤は中央へ戻る';
    if (e.sunk.length) return e.again ? `${e.sunk.length}個落とした。続けて打つ` : '相手の駒が落ちた';
    return '';
}

export function eventText(e, names) {
    if (e.type === 'flick') {
        const t = shotText(e);
        return `${names[e.seat]}の1打${t ? `：${t}` : ''}`;
    }
    return '';
}
