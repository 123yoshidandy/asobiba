/**
 * オンライン対戦の画面側の進め役。サーバーが正で、届いた状態から球の進みだけを手元で足して見せる
 * 画面はいつも自分が手前：席1の人には、左右と奥行きを入れ替えて見せ、送る向きも元に戻す
 */

import { FPS, arrivalOf, serverOf } from './game.js';

const SEND_INTERVAL_MS = 120;
const PING_MS = 200;        // 何か送れば球も進むので、送ったばかりなら ping は省く（1通ごとに部屋の保存と配信が起きる）
const MAX_AHEAD = 90;       // 届いた状態から先へ足す刻みの上限
const SWING_COOL_MS = 300;

export class OnlineMatch {
    // online：netplay-lobby.js の OnlineGameController
    constructor(online) {
        this.online = online;
        this.view = null;
        this.target = null;     // 自分のラケットの位置（画面の向き。-100〜100）
        this.lastSentAt = 0;
        this.lastSentX = null;
        this.lastSwingAt = 0;
        this.sendTimer = null;
        this.seen = 0;
        this.pingTimer = setInterval(() => { if (Date.now() - this.lastSentAt >= PING_MS) online.net?.ping?.(); }, PING_MS / 2);
        this.sync();
    }

    get seat() { return this.view?.you ?? 0; }
    get flipped() { return this.view?.you === 1; }

    sync() {
        this.view = this.online.getView() ?? this.view;
        // 届いていなかった位置（切断の間など）は、次に動かしたときに送り直す
        const at = this.view?.racket?.[this.seat];
        if (this.lastSentX !== null && Date.now() - this.lastSentAt > 1000 && at !== this.world(this.lastSentX) / 100) this.lastSentX = null;
    }

    // サーバーの今の時刻から見た、届いた状態より先の刻み数
    ahead() {
        const v = this.view;
        if (v.phase !== 'play') return 0;
        const now = this.online.net?.serverNow ? this.online.net.serverNow() : Date.now();
        const frame = Math.floor((now - v.startedAt) * FPS / 1000) + v.skew;
        return Math.max(0, Math.min(MAX_AHEAD, frame - v.frame));
    }

    // 画面に描く状態（game.js の状態と同じ形。自分が席0）
    display() {
        const v = this.view;
        const d = this.ahead();
        const flip = this.flipped;
        const sign = flip ? -1 : 1;
        let flight = null;
        if (v.flight) {
            const f = v.flight;
            const t = Math.min(f.t + d, arrivalOf(f) + 40);
            flight = { ...f, t, hitter: flip ? 1 - f.hitter : f.hitter, x0: sign * f.x0, x1: sign * f.x1, side: sign * f.side };
        }
        const racket = flip ? [-v.racket[1], -v.racket[0]] : [...v.racket];
        if (this.target !== null) racket[0] = this.target / 100;
        const points = flip ? [v.points[1], v.points[0]] : [...v.points];
        // serverOf が「自分なら 0」を返すように、始めのサーブの席を直す
        const serving = serverOf({ server: v.first, points: v.points });
        const mine = serving === this.seat ? 0 : 1;
        const server = (mine - Math.floor((points[0] + points[1]) / 2) % 2 + 2) % 2;
        return {
            level: v.level, phase: v.phase, sub: v.sub, wait: Math.max(0, v.wait - d), frame: v.frame + d,
            flight, racket, points, server, rallies: v.rallies, longest: v.longest, log: []
        };
    }

    // 新しく起きたこと（席は画面の向き：自分が 0）
    events() {
        const fresh = (this.view?.events ?? []).filter(e => e.id > this.seen);
        if (fresh.length) this.seen = fresh.at(-1).id;
        return fresh.map(e => (e.seat === undefined ? { ...e } : { ...e, seat: e.seat === this.seat ? 0 : 1 }));
    }

    world(x) { return (this.flipped ? -x : x) || 0; }

    move(x) {
        this.target = x;
        if (this.sendTimer) return;
        const send = () => {
            this.sendTimer = null;
            if (this.target === this.lastSentX) return;
            this.lastSentX = this.target;
            this.lastSentAt = Date.now();
            this.online.net?.send('command', { command: { type: 'move', x: this.world(this.target) } });
        };
        const wait = this.lastSentAt + SEND_INTERVAL_MS - Date.now();
        if (wait <= 0) send();
        else this.sendTimer = setTimeout(send, wait);
    }

    // 打てる番のときだけ送る。at は、打ったときに画面に出ていた球の刻み
    swing(stroke) {
        const state = this.display();
        const myTurn = state.phase === 'play' && (state.sub === 'serve'
            ? serverOf(state) === 0 && state.wait <= 0
            : state.sub === 'rally' && state.flight?.hitter === 1 && !state.flight.fault);
        if (!myTurn || Date.now() - this.lastSwingAt < SWING_COOL_MS) return false;
        this.lastSwingAt = Date.now();
        const x = Math.round(state.racket[0] * 100);
        const command = { type: 'swing', x: this.world(x), aim: this.world(stroke.aim), power: stroke.power, cut: stroke.cut, rally: state.rallies };
        if (state.flight) command.at = state.flight.t;
        this.lastSentAt = Date.now();
        this.online.net?.send('command', { command });
        return true;
    }

    stop() {
        clearInterval(this.pingTimer);
        clearTimeout(this.sendTimer);
        this.sendTimer = null;
    }
}
