/**
 * 卓球の画面：指を置いて横へ動かして構え、はじいて打つ
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { bestText, recordGame } from './stats.js';
import { drawTable, W, H } from './render.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { OnlineMatch } from './online.js';

const RECENT = 110;     // はじきの向きと速さを、放すまでのこの間（ミリ秒）で測る
const REASONS = { net: 'ネット', out: 'アウト', miss: '空振り' };

export default class UI extends Shell {
    constructor() {
        super(rules);
        this.counts = true;
        this.canvas = $('board');
        this.drag = null;
        this.match = null;          // オンライン対戦中の進め役
        this.doubles = this.settings.doubles === true;
        this.bind();
        this.bindField();
        // 結果の窓は Esc や「戻る」で閉じない（オンラインでは開き直すボタンがない）
        $('result').addEventListener('cancel', (e) => e.preventDefault());
        this.online = new NetplayLobby({
            title: '卓球',
            game: GAME,
            serverUrl: getServerUrl(),
            minPlayers: 2,
            maxPlayers: 2,
            settings: [{ key: 'level', label: '台（打ちやすさ）', options: rules.LEVELS.map(value => ({ value, label: rules.LEVEL_LABELS[value] })) }],
            onStart: (controller) => this.beginOnline(controller),
            onUpdate: () => this.onOnlineUpdate(),
            onError: (message) => this.toast(message),
            onExit: () => this.showTitle()
        });
        $('online-button').addEventListener('click', () => this.online.open());
        document.querySelectorAll('.format-btn').forEach(b => b.addEventListener('click', () => this.setDoubles(b.dataset.format === 'doubles')));
    }

    // ---------- シングルスとダブルス ----------

    setDoubles(doubles) {
        this.doubles = doubles;
        this.saveSettings({ doubles });
        this.applySettings();
    }

    applyOptions() {
        document.querySelectorAll('.format-btn').forEach(b => b.setAttribute('aria-checked', String((b.dataset.format === 'doubles') === this.doubles)));
        $('doubles-note').hidden = !this.doubles;
    }

    // 「もう一度」「最初から」は、今の回と同じ形（シングルスかダブルス）
    newOptions() { return { doubles: this.state ? Boolean(this.state.doubles) : this.doubles }; }

    statKey() {
        const level = this.state?.level ?? this.level;
        return (this.state ? this.state.doubles : this.doubles) ? `doubles-${level}` : level;
    }

    recordText() { return bestText(this.stats, this.statKey()); }
    recordResult(state) { return recordGame(this.stats, state.doubles ? `doubles-${state.level}` : state.level, rules.outcomeOf(state)); }

    // 席の呼び名（ダブルスは 0 自分・2 相棒・1 と 3 が相手）
    seatName(seat) { return seat === 0 ? 'あなた' : seat === 2 ? '相棒' : this.foe(); }

    // ---------- オンライン対戦 ----------

    showTitle() {
        this.endOnline();
        super.showTitle();
        $('online-button').hidden = !this.online?.available;
    }

    endOnline() {
        if (!this.match) return;
        this.match.stop();
        this.match = null;
        this.state = null;
        $('pause').hidden = false;
    }

    beginOnline(controller) {
        this.endOnline();
        this.stopLoop();
        this.state = null;
        this.match = new OnlineMatch(controller);
        this.shownResult = false;
        $('pause').hidden = true;
        this.enter(this.match.display());
        this.match.events();        // 入る前に起きたことは知らせない
        this.addLog('オンライン対戦を始めた');
    }

    onOnlineUpdate() {
        if (!this.match) return;
        this.match.sync();
        this.state = this.match.display();
        for (const event of this.match.events()) this.onEvent(event);
        this.render();
        this.updateHud();
        if (this.state.phase === 'over' && !this.shownResult) {
            this.shownResult = true;
            this.finish();
        } else if (this.state.phase === 'play' && this.shownResult) {
            this.shownResult = false;
            this.closeDialogs();
        }
        this.startLoop();
    }

    frame(now) {
        if (!this.match) return super.frame(now);
        this.state = this.match.display();
        this.render();
        this.updateHud();
        return this.state.phase === 'play';
    }

    holdGame() { return this.match ? false : super.holdGame(); }

    persist() { if (!this.match) super.persist(); }

    goHome() {
        if (this.match) this.online.confirmLeave();
        else super.goHome();
    }

    again() {
        if (!this.match) { super.again(); return; }
        $('result').close();
        this.online.rematch();
    }

    leaveResult() {
        if (!this.match) { super.leaveResult(); return; }
        $('result').close();
        this.online.leave();
    }

    modeLabel(state) { return this.match ? 'オンライン対戦' : state.doubles ? `ダブルス・${super.modeLabel(state)}` : super.modeLabel(state); }
    bestLine(state) { return this.match ? '' : super.bestLine(state); }

    foe() { return this.match ? '相手' : 'CPU'; }

    // 画面の横の位置を、ラケットの位置（-100〜100）にする
    xOf(clientX) {
        const rect = this.canvas.getBoundingClientRect();
        return Math.round(Math.max(-1, Math.min(1, (clientX - rect.left - rect.width / 2) / (rect.width * 0.4))) * 100);
    }

    bindField() {
        const field = $('field');
        field.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.drag || !this.playing()) return;
            e.preventDefault();
            try { field.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            this.drag = { id: e.pointerId, points: [{ x: e.clientX, y: e.clientY, t: e.timeStamp }] };
            this.move(this.xOf(e.clientX));
        });
        field.addEventListener('pointermove', (e) => {
            const d = this.drag;
            if (d?.id !== e.pointerId || !this.playing()) return;
            d.points.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
            while (d.points.length > 2 && e.timeStamp - d.points[1].t > RECENT) d.points.shift();
            // 速いはじきの間は、構えた位置を動かさない
            const first = d.points[0];
            if (Math.abs(e.clientY - first.y) < 20) this.move(this.xOf(e.clientX));
        });
        field.addEventListener('pointerup', (e) => {
            const d = this.drag;
            if (d?.id !== e.pointerId) return;
            this.drag = null;
            if (!this.playing()) return;
            const first = d.points.find(p => e.timeStamp - p.t <= RECENT) ?? d.points.at(-1);
            const stroke = rules.strokeFrom(e.clientX - first.x, e.clientY - first.y, e.timeStamp - first.t);
            if (!stroke) return;
            if (this.state.doubles && this.state.sub !== 'point' && rules.turnSeat(this.state) === 2) this.toast('相棒の番');
            if (this.match) this.match.swing(stroke);
            else rules.applyCommand(this.state, { type: 'swing', x: Math.round(this.state.racket[0] * 100), ...stroke }, (ev) => this.onEvent(ev));
            this.render();
        });
        field.addEventListener('pointercancel', (e) => { if (this.drag?.id === e.pointerId) this.drag = null; });
    }

    move(x) {
        const to = Math.round(x / 5) * 5;
        if (this.match) {
            this.match.move(to);
            this.state = this.match.display();
        } else rules.applyCommand(this.state, { type: 'move', x: to });
        this.render();
    }

    release() {
        this.drag = null;
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % (rules.FPS * 3) === 0) this.persist();
    }

    onEvent(event) {
        switch (event.type) {
            case 'hit': music.play('place'); break;
            case 'bounce': music.play('select', { volume: 0.4 }); break;
            case 'whiff':
                if (event.seat === 0) this.toast({ early: '早すぎ', late: '遅すぎ' }[event.why] ?? '届かない');
                break;
            case 'point': {
                const us = this.state.doubles ? 'こちら' : 'あなた';
                const who = event.seat === 0 ? us : this.foe();
                // ネット・アウト・空振りは、点を失った側のもの
                const text = `${who}の得点（${event.seat === 0 ? '相手' : us}が${REASONS[event.reason]}） ${this.state.points[0]} - ${this.state.points[1]}`;
                this.toast(text);
                this.addLog(text);
                music.play(event.seat === 0 ? 'gain' : 'error');
                break;
            }
            default:
        }
    }

    resize() {
        if ($('screen-game').hidden) return;
        fitCanvas(this.canvas, $('field'), W, H);
        this.render();
    }

    render() {
        const state = this.state;
        const ctx = state && boardContext(this.canvas, W);
        if (!ctx) return;
        drawTable(ctx, state, { guide: state.level === 'easy', foe: this.foe() });
        if (state.sub === 'serve') {
            const seat = rules.turnSeat(state);
            ctx.fillStyle = '#f6f8fb';
            ctx.font = 'bold 18px sans-serif';
            ctx.textAlign = 'center';
            const name = this.seatName(seat);
            // 英字の名前（CPU）のあとだけ、空白を入れる
            ctx.fillText(seat === 0 ? 'はじいてサーブ' : `${name}${name === 'CPU' ? ' ' : ''}のサーブ`, W / 2, 436);
        } else if (state.doubles && state.sub === 'rally') {
            // 手前の組が打つ番なら、どちらが打つかを出す
            const seat = rules.turnSeat(state);
            if (seat % 2) return;
            ctx.fillStyle = seat === 0 ? '#ffe27a' : '#f6f8fb';
            ctx.font = 'bold 18px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(seat === 0 ? 'あなたの番' : '相棒の番', W / 2, 450);
        }
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        this.setText('score', `${state.points[0]} - ${state.points[1]}`);
        // サーブの人（点の間は、次のサーブの人）
        const server = state.doubles ? rules.turnSeat({ ...state, hits: 0 }) : rules.serverOf(state);
        this.setText('status', `${rules.POINTS}点先取・${this.seatName(server)}のサーブ`);
    }

    result(state) {
        return {
            title: state.points[0] > state.points[1] ? (state.doubles ? 'ふたりの勝ち！' : 'あなたの勝ち！') : `${this.foe()} の勝ち`,
            main: `${state.points[0]} - ${state.points[1]}`,
            rows: [['いちばん長いラリー', `${state.longest} 打`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, 300);
        if (!ctx) return;
        const state = rules.createGame({ seed: 4 });
        state.flight = { hitter: 0, t: 30, x0: -0.3, x1: 0.4, depth: 0.6, spin: 0.2, side: 0, tb: 40, t2: 30, fault: null };
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, 300);
        ctx.clip();
        ctx.translate(0, -45);
        drawTable(ctx, state);
        ctx.restore();
    }
}
