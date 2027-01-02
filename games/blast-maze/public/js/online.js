/**
 * オンラインの進め役：サーバーが正。届いた状態から手元でも盤を進めて、なめらかに見せる
 * 操作は、向きが変わったときと爆弾を置いたときだけ送る
 */

import { FPS, advanceTo, applyCommand } from './game.js';

const MAX_AHEAD = 30;

export function fromView(view) {
    const state = structuredClone(view.snap);
    // 手元の予測には、シードと壁の下の道具がない（サーバーの状態で置き換わる）
    return Object.assign(state, { seed: 0, hidden: {}, log: [] });
}

export default class OnlinePredictor {
    constructor(controller) {
        this.controller = controller;
        this.dir = 0;
        this.view = null;
        this.state = null;
        this.lost = false; // 切れていて、向きがサーバーに届いていないかもしれない
        this.sync();
    }

    // 観戦している人は席がない（null）
    get seat() { return this.view ? this.view.you : this.controller.seat ?? 0; }

    // サーバーの時刻から見た、始まりまでの秒と、今の刻み
    clock() {
        const now = this.controller.net?.serverNow?.() ?? Date.now();
        const ms = now - this.view.startedAt;
        return { wait: Math.max(0, -ms / 1000), frame: Math.max(0, Math.floor(ms / 1000 * FPS)) + this.view.skew };
    }

    sync() {
        const view = this.controller.getView();
        if (!view?.snap) return;
        this.view = view;
        this.state = fromView(view);
        if (this.dir) applyCommand(this.state, { type: 'move', seat: this.seat, dir: this.dir });
        this.advance();
        this.resendDir();
    }

    // 切れている間に指を離すと、サーバーでは歩き続けるので、戻ったら今の向きを送り直す
    resendDir() {
        if (!this.lost || this.controller.net?.isReady?.() === false || this.state?.phase !== 'play' || this.seat === null) return;
        this.lost = !this.controller.net?.send('command', { command: { type: 'move', dir: this.dir } });
    }

    advance(emit) {
        if (this.controller.net?.isReady?.() === false) this.lost = true;
        if (!this.state) return;
        const target = Math.min(this.clock().frame, this.view.snap.frame + MAX_AHEAD);
        advanceTo(this.state, target, emit);
    }

    send(command) {
        if (command.type === 'move') this.dir = command.dir;
        if (!this.state || this.state.phase !== 'play') return false;
        // 切れている間の爆弾は届かないので、手元にも置かない
        if (command.type === 'bomb' && this.controller.net?.isReady?.() === false) return false;
        applyCommand(this.state, { ...command, seat: this.seat });
        if (this.controller.net?.send('command', { command }) === false) this.lost = true;
    }
}
