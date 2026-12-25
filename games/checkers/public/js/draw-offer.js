// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * 引き分けの申し出と投了を、ゲームの進行に足す（DOM に依存しない）
 * - 投了（resign）は、どちらの席もいつでもできる
 * - 申し出（offerDraw）は自分の番にだけ出せる。相手が受ける（acceptDraw）か断る（declineDraw）まで、手は指せない
 * - 断られたら、申し出た人が自分の手を10手指すまで、もう出せない
 * どれも手ではないので、手数（ply）は進まない。持ち時間の加算もしない
 */

import { spend } from './clock.js';

export const OFFER_COOLDOWN = 10;
export const OFFER_FIELDS = { resign: [], offerDraw: [], acceptDraw: [], declineDraw: [] };

// 手ではない操作か（待ったで戻す位置を決めるとき、手として数えない。投了は含めない）
export const isOfferCommand = (command) => command?.type === 'offerDraw' || command?.type === 'acceptDraw' || command?.type === 'declineDraw';

// ビューに足す項目。当てはまるときだけ足す。申し出が出ていることは、観戦者にも見せる
export function drawView(game, seat) {
    if (game.isOver()) return {};
    const seated = seat === 0 || seat === 1;
    return {
        ...(game.drawOffer !== null ? { drawOffer: game.drawOffer } : {}),
        ...(seated && game.canOfferDraw(seat) ? { canOfferDraw: true } : {}),
        ...(seated && game.offerWait[seat] > 0 ? { offerWait: game.offerWait[seat] } : {})
    };
}

// Base は持ち時間を足したあとの進行（clock-kit.js の withClock の結果）
export function withDrawOffer(Base) {
    return class DrawOfferGame extends Base {
        constructor(players, options) {
            super(players, options);
            this.drawOffer = null;      // 引き分けを申し出ている席
            this.offerWait = [0, 0];    // 次に申し出られるまでに、その席が指す手の数
        }

        // 申し出の間は、答える側の番（CPU の番・持ち時間もこれに従う）
        actors() {
            if (this.isOver()) return [];
            return this.drawOffer === null ? super.actors() : [1 - this.drawOffer];
        }

        canOfferDraw(seat) {
            return !this.isOver() && this.phase === 'play' && this.drawOffer === null && seat === this.current && this.offerWait[seat] === 0;
        }

        applyCommand(playerId, command, elapsed) {
            const type = command?.type;
            if (Object.hasOwn(OFFER_FIELDS, type ?? '')) return this.applyOffer(playerId, type, elapsed);
            if (this.drawOffer !== null && !this.isOver()) return this.fail('引き分けの提案への答えを待っています');
            const ok = super.applyCommand(playerId, command, elapsed);
            if (ok && (type === 'move' || type === 'pass') && this.offerWait[playerId] > 0) this.offerWait[playerId]--;
            return ok;
        }

        applyOffer(seat, type, elapsed) {
            this.lastError = null;
            if (this.isOver()) return this.fail('ゲームは終わっています');
            if (seat !== 0 && seat !== 1) return this.fail('席が正しくありません');
            const running = this.clockSeat();
            const ms = running === null ? 0 : Math.max(0, Math.round(elapsed ?? this.elapsed()) || 0);
            if (running !== null && ms >= this.clockLimit()) return this.fail('時間切れです');
            const name = this.players[seat].name;
            if (type === 'resign') {
                this.drawOffer = null;
                this.log(`${name}が投了`);
                this.finish(1 - seat, 'resign');
            } else if (type === 'offerDraw') {
                if (!this.canOfferDraw(seat)) return this.fail('今は引き分けを提案できません');
                this.drawOffer = seat;
                this.log(`${name}が引き分けを提案`);
                this.pushEvent({ type: 'drawOffer', seat });
            } else {
                if (this.drawOffer === null || seat !== 1 - this.drawOffer) return this.fail('答える提案がありません');
                const by = this.drawOffer;
                this.drawOffer = null;
                if (type === 'acceptDraw') {
                    this.finish(null, 'agreement');
                } else {
                    this.offerWait[by] = OFFER_COOLDOWN;
                    this.log(`${name}は引き分けを断った`);
                    this.pushEvent({ type: 'drawDeclined', seat, by });
                }
            }
            this.commands.push({ playerId: seat, command: { type } });
            if (this.clockConfig) {
                this.commands.at(-1).ms = ms;
                if (running !== null) this.clock[running] = spend(this.clockConfig, this.clock[running], ms, { increment: false }).side;
                if (this.turnStartedAt !== null) this.turnStartedAt = this.timeNow();
            }
            return true;
        }

        timeout(seat, elapsed) {
            const ok = super.timeout(seat, elapsed);
            if (ok) this.drawOffer = null;
            return ok;
        }
    };
}
