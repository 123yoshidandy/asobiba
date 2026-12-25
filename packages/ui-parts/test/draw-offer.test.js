// 引き分けの申し出と投了：小さな進行に足して確かめる（ゲームごとの確かめは、各ゲームのテスト）
import { describe, expect, it } from 'vitest';
import { drawView, isOfferCommand, OFFER_COOLDOWN, withDrawOffer } from '../src/draw-offer.js';

class Base {
    constructor(players) {
        Object.assign(this, { players, phase: 'play', current: 0, commands: [], over: false, winner: null });
    }
    isOver() { return this.over; }
    actors() { return this.over ? [] : [this.current]; }
    fail(message) { this.lastError = message; return false; }
    log() {}
    pushEvent() {}
    clockSeat() { return null; }
    finish(winner, reason) { Object.assign(this, { over: true, winner, reason }); }
    applyCommand() {
        this.current = 1 - this.current;
        return true;
    }
}

const Game = withDrawOffer(Base);
const start = () => new Game([{ name: 'A' }, { name: 'B' }]);
const send = (game, seat, type) => game.applyCommand(seat, { type });

describe('引き分けの申し出と投了', () => {
    it('受けると引き分けになる', () => {
        const game = start();
        expect(send(game, 0, 'offerDraw')).toBe(true);
        expect(game.actors()).toEqual([1]);
        expect(drawView(game, null)).toEqual({ drawOffer: 0 });
        expect(send(game, 1, 'acceptDraw')).toBe(true);
        expect([game.winner, game.reason]).toEqual([null, 'agreement']);
    });

    it('断られたら、自分の手を決まった数だけ指すまで出せない', () => {
        const game = start();
        send(game, 0, 'offerDraw');
        expect(send(game, 1, 'declineDraw')).toBe(true);
        expect(drawView(game, 0)).toEqual({ offerWait: OFFER_COOLDOWN });
        for (let i = 0; i < OFFER_COOLDOWN; i++) {
            expect(send(game, 0, 'offerDraw')).toBe(false);
            send(game, 0, 'move');
            send(game, 1, 'move');
        }
        expect(send(game, 0, 'offerDraw')).toBe(true);
    });

    it('投了はいつでもでき、手には数えない操作と分ける', () => {
        const game = start();
        expect(send(game, 1, 'resign')).toBe(true);
        expect([game.winner, game.reason]).toEqual([0, 'resign']);
        expect(isOfferCommand({ type: 'offerDraw' })).toBe(true);
        expect(isOfferCommand({ type: 'resign' })).toBe(false);
    });
});
