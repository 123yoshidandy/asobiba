/**
 * 試合の進め役
 * - LocalController：1人（CPU）と、2人で1台。固定の 60Hz で物理を進める（advance(ms) に経過時間を渡す）
 * - OnlinePredictor：オンライン。サーバーの状態（view.snap）から物理を自分で進めて見せ、自分の操作はすぐ反映する
 *   サーバーが正で、状態が届くたびに引き直す。操作は 80ms ごとにまとめて送る
 * どちらも game（ゲームの状態）・move(seat, x, y)・advance(ms)・pause()/resume() を持つ
 */

import { createGame, step, advanceTo, applyCommand, fromSnapshot } from './game.js';
import { FRAME_MS } from './table.js';

const MAX_CATCHUP_MS = 100;       // 遅れを取り戻すのは、1回に 100ms ぶんまで（タブから戻ったときに一気に進まない）
const SEND_INTERVAL_MS = 100;

export class LocalController {
    // setup: { players, options, mode: 'cpu' | 'two' }
    constructor(setup) {
        this.isOnline = false;
        this.mode = setup.mode;
        this.game = createGame(setup.players, setup.options);
        this.mySeat = setup.mode === 'cpu' ? setup.players.findIndex(p => !p.isCPU) : null;
        this.acc = 0;
        this.paused = false;
    }

    advance(ms) {
        if (this.paused || this.game.phase === 'over') return 0;
        this.acc += Math.min(ms, MAX_CATCHUP_MS);
        let n = 0;
        while (this.acc >= FRAME_MS && this.game.phase !== 'over') {
            step(this.game);
            this.acc -= FRAME_MS;
            n++;
        }
        return n;
    }

    move(seat, x, y) {
        if (this.paused) return false;
        return applyCommand(this.game, { type: 'move', seat, x, y });
    }

    pause() { this.paused = true; }
    resume() { this.paused = false; }
}

export class OnlinePredictor {
    // online: netplay-lobby.js の OnlineGameController
    constructor(online, { now = () => Date.now() } = {}) {
        this.isOnline = true;
        this.online = online;
        this.nowFn = now;
        this.game = null;
        this.view = null;
        this.lastTarget = null;
        this.lastSentAt = 0;
        this.sendTimer = null;
        this.pending = null;
        this.sync();
    }

    get mySeat() { return this.online.getView()?.you ?? this.online.seat ?? 0; }

    // 見ているサーバーの時刻でのフレーム数
    estimateFrame() {
        const v = this.view;
        const serverNow = this.online.net?.serverNow ? this.online.net.serverNow() : this.nowFn();
        return Math.floor((serverNow - v.startedAt) / FRAME_MS) + (v.skew ?? 0);
    }

    // 新しい状態が届いたとき：サーバーの状態から引き直し、今のフレームまで予測する
    sync() {
        const view = this.online.getView();
        if (!view?.snap) return;
        this.view = view;
        const game = fromSnapshot(view.snap);
        if (this.lastTarget && game.phase !== 'over') {
            applyCommand(game, { type: 'move', seat: this.mySeat, x: this.lastTarget.x, y: this.lastTarget.y });
        }
        this.game = game;
        this.advance(0);
    }

    advance() {
        if (!this.game || !this.view) return 0;
        if (this.game.phase === 'over') return 0;
        const target = Math.min(this.estimateFrame(), this.game.frame + 12);
        return advanceTo(this.game, target);
    }

    move(seat, x, y) {
        if (!this.game || seat !== this.mySeat || this.game.phase === 'over') return false;
        this.lastTarget = { x, y };
        applyCommand(this.game, { type: 'move', seat, x, y });
        this.pending = { x: Math.round(x), y: Math.round(y) };
        this.flush();
        return true;
    }

    flush() {
        if (this.sendTimer || !this.pending) return;
        const wait = this.lastSentAt + SEND_INTERVAL_MS - Date.now();
        const send = () => {
            this.sendTimer = null;
            const p = this.pending;
            if (!p) return;
            this.pending = null;
            this.lastSentAt = Date.now();
            this.online.net?.send('command', { command: { type: 'move', x: p.x, y: p.y } });
        };
        if (wait <= 0) send();
        else this.sendTimer = setTimeout(send, wait);
    }

    stop() {
        clearTimeout(this.sendTimer);
        this.sendTimer = null;
        this.pending = null;
    }

    // 時刻合わせ。位置を送ればサーバーの時刻も進むので、送ったばかりなら省く（1通ごとに部屋の保存と配信が起きる）
    ping(interval) {
        if (Date.now() - this.lastSentAt >= interval) this.online.net?.ping?.();
    }

    pause() {}
    resume() {}
}
