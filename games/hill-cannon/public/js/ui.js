/**
 * 丘ごえ砲台の画面
 * - 戦場は Canvas。角度と力は、下のつまみか、戦場の上を指でなぞって決め、「撃つ」で撃つ
 * - 撃った様子は、ビューの出来事（撃つ前の地形・砲台・角度と力）から同じ計算でなぞって見せる
 */
import BaseUI, { $, escapeHtml } from './base-ui.js';
import { eventText, shotText, MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { normalizeLevel } from './cpu-player.js';
import { local } from './game-controller.js';
import { fly, heightAt, carve, SHELLS, MIN_ANGLE, MAX_ANGLE, MIN_POWER, MAX_POWER } from './ballistics.js';
import { makeLayout, drawScene, seatedTanks, COLORS } from './render.js';
import { titleArt, helpPicture } from './art.js';
import { music } from './music.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const POINTS_PER_SECOND = 45;
const BLAST_MS = 420;
const PAUSE_MS = 500;
// 「撃つ」と「早送り」は同じ場所にあるので、切り替わった直後の二度押しは受け付けない
const SWAP_LOCK_MS = 400;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const angleText = (a) => (a === 90 ? '真上' : a < 90 ? `右${a}°` : `左${180 - a}°`);

export default class UI extends BaseUI {
    constructor() {
        super({
            title: '丘ごえ砲台',
            local,
            keys: [['mode', 'mode'], ['count', 'count', Number], ['level', 'level']],
            normalize: (s) => ({
                mode: s?.mode === 'two' ? 'two' : 'cpu',
                count: Number.isInteger(s?.count) && s.count >= MIN_PLAYERS && s.count <= MAX_PLAYERS ? s.count : 2,
                level: normalizeLevel(s?.level)
            }),
            players: (s, me) => s.mode === 'two'
                ? [{ name: 'プレイヤー1' }, { name: 'プレイヤー2' }]
                : Array.from({ length: s.count }, (_, i) => (i === 0 ? { name: me } : { name: s.count > 2 ? `CPU${i}` : 'CPU', isCPU: true })),
            options: () => ({}),
            eventText,
            lobby: { cpuStepDelayMs: 2600, minPlayers: MIN_PLAYERS, maxPlayers: MAX_PLAYERS, settings: [cpuLevelSetting()] }
        });
        this.canvas = $('field');
        this.ctx = this.canvas.getContext('2d');
        $('title-art').innerHTML = titleArt();
        $('help-pic').innerHTML = helpPicture();
        new ResizeObserver(() => this.resize()).observe($('stage'));

        this.bindCanvas();
        // 土台は閉じると CPU を動かすので、弾を見せている間なら止め直す
        $('help').addEventListener('close', () => { if (this.busy) this.controller?.pause?.(); });

        // つまみは、左へ動かすと砲身が左を向く
        $('angle').addEventListener('input', e => this.setAim(180 - Number(e.target.value), this.aim.power));
        $('power').addEventListener('input', e => this.setAim(this.aim.angle, Number(e.target.value)));
        $('angle-left').addEventListener('click', () => this.setAim(this.aim.angle + 1, this.aim.power));
        $('angle-right').addEventListener('click', () => this.setAim(this.aim.angle - 1, this.aim.power));
        $('power-down').addEventListener('click', () => this.setAim(this.aim.angle, this.aim.power - 1));
        $('power-up').addEventListener('click', () => this.setAim(this.aim.angle, this.aim.power + 1));
        $('weapon').addEventListener('click', e => {
            const b = e.target.closest('button[data-value]');
            if (!b || b.disabled) return;
            this.weapon = b.dataset.value;
            this.renderControls();
        });
        $('fire').addEventListener('click', () => this.fire());
        $('skip').addEventListener('click', () => this.skip());
    }

    bindCanvas() {
        this.canvas.addEventListener('pointerdown', e => {
            // 狙っている間の2本目の指は数えない
            if (!this.myTurn || !this.layout || this.dragging !== null) return;
            e.preventDefault();
            this.canvas.setPointerCapture?.(e.pointerId);
            this.dragging = e.pointerId;
            this.aimAt(e);
        });
        this.canvas.addEventListener('pointermove', e => { if (this.dragging === e.pointerId && this.myTurn) this.aimAt(e); });
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.canvas.addEventListener(type, e => { if (this.dragging === e.pointerId) this.dragging = null; });
    }

    renderSettings() {
        super.renderSettings();
        $('count').classList.toggle('off', this.settings.mode === 'two');
    }

    resetBoard() {
        cancelAnimationFrame(this.frame);
        this.queue = [];
        this.anim = null;
        this.sent = false;
        this.lockedUntil = 0;
        this.dragging = null;
        this.weapon = 'normal';
        this.aims ??= new Map();
        if (this.gameKey !== this.controller) {
            this.gameKey = this.controller;
            this.aims.clear();
        }
    }

    // タイトルへ戻ったら、飛んでいる途中の弾も止める
    showTitle() {
        this.resetBoard();
        super.showTitle();
    }

    get busy() {
        return !!this.anim;
    }

    get myTurn() {
        return super.myTurn && !this.busy && !this.sent;
    }

    // 席ごとに、前に撃った角度と力を覚えておく
    get aim() {
        const seat = this.view.seat ?? 0;
        if (!this.aims.has(seat)) this.aims.set(seat, { angle: this.view.players[seat].x < 500 ? 55 : 125, power: 55 });
        return this.aims.get(seat);
    }

    setAim(angle, power) {
        if (!this.myTurn) return;
        this.aims.set(this.view.seat, { angle: clamp(angle, MIN_ANGLE, MAX_ANGLE), power: clamp(power, MIN_POWER, MAX_POWER) });
        this.renderControls();
        this.draw();
    }

    aimAt(e) {
        const r = this.canvas.getBoundingClientRect();
        const p = this.layout.world(e.clientX - r.left, e.clientY - r.top);
        const t = this.view.players[this.view.seat];
        const dx = p.x - t.x;
        const dy = p.y - (t.y + 10);
        const length = Math.sqrt(dx * dx + dy * dy);
        if (length < 20) return;
        const angle = Math.round(Math.atan2(Math.max(0, dy), dx) * 180 / Math.PI);
        this.setAim(angle, Math.round((length - 30) / 2.6));
    }

    fire() {
        if (!this.myTurn || Date.now() < this.lockedUntil) return;
        this.lockedUntil = Date.now() + SWAP_LOCK_MS;
        const command = { type: 'fire', ...this.aim, weapon: this.weapon };
        this.sent = true;
        this.weapon = 'normal';
        this.controller.send(command);
    }

    render(fresh) {
        this.queue.push(...fresh.filter(e => e.type === 'shot'));
        // 返事がないまま時間切れで届き直したとき（新しい出来事がない）も解く
        if (fresh.length || !this.controller?.awaitingResponse) this.sent = false;
        if (this.queue.length > 4) this.queue = this.queue.slice(-4);
        this.next();
        this.renderStatus();
        this.resize();
    }

    finishGame() {
        // 最後の弾を見せている途中でタイトルへ戻っても、成績は残す
        if (this.busy) this.recordLocalResult();
        else super.finishGame();
    }

    next() {
        if (this.anim || !this.queue.length) return;
        const e = this.queue.shift();
        // 弾を見せている間は、CPU に次を撃たせない
        if (!this.controller?.isOnline) this.controller?.pause?.();
        const { point, points } = fly(e.before.heights, e.before.tanks, e.seat, e.angle, e.power, e.wind, { trail: true });
        this.anim = { e, point, points, start: performance.now(), phase: 'fly' };
        music.play('place');
        this.frame = requestAnimationFrame(t => this.loop(t));
    }

    loop(now) {
        const a = this.anim;
        if (!a) return;
        const t = Math.max(0, now - a.start);
        if (a.phase === 'fly') {
            a.index = Math.min(a.points.length - 1, Math.floor(t / 1000 * POINTS_PER_SECOND));
            if (a.index >= a.points.length - 1) this.land(now);
        } else if (t >= BLAST_MS) {
            this.endShot();
            return;
        }
        this.draw(now);
        this.frame = requestAnimationFrame(x => this.loop(x));
    }

    land(now) {
        const a = this.anim;
        a.phase = 'blast';
        a.start = now;
        const own = a.e.damage.some((d, i) => d > 0 && i !== a.e.seat);
        music.play(own ? 'gain' : a.point ? 'select' : 'error');
    }

    skip() {
        if (Date.now() < this.lockedUntil) return;
        cancelAnimationFrame(this.frame);
        this.queue = [];
        this.anim = null;
        this.renderStatus();
        this.draw();
        this.settle();
    }

    // 見せ終えたら、結果を出して CPU を進める
    settle() {
        this.lockedUntil = Date.now() + SWAP_LOCK_MS;
        this.refresh([]);
        // 遊び方を開いている間は、閉じるまで CPU を止めたままにする
        if (!this.controller?.isOnline && !$('help').open) this.controller?.resume?.();
    }

    endShot() {
        const a = this.anim;
        a.phase = 'done';
        const names = this.view.players.map((_, seat) => this.nameOf(seat));
        this.toast(shotText(a.e, names));
        this.draw();
        this.after(PAUSE_MS, () => {
            if (this.anim !== a) return;
            this.anim = null;
            this.next();
            if (!this.busy) this.settle();
        });
    }

    renderStatus() {
        const v = this.view;
        const shown = this.shownPlayers();
        $('scoreboard').innerHTML = v.players.map((p, i) => `<div class="score${!v.over && v.current === i ? ' active' : ''}${shown[i].hp <= 0 ? ' out' : ''}"><i style="background:${COLORS[i]}"></i><span class="nm">${escapeHtml(this.nameOf(i))}</span><b>${shown[i].hp}</b></div>`).join('');
        const wind = this.anim ? this.anim.e.wind : v.wind;
        const strength = Math.abs(wind);
        $('wind').textContent = wind === 0 ? '無風' : `風 ${wind > 0 ? '→' : '←'} ${strength}`;
        $('round').textContent = `${this.anim ? this.anim.e.round : v.round}/${v.maxRounds}回`;
        let text = `${this.nameOf(v.current ?? 0)}の番です`;
        if (v.over) text = this.resultTitle();
        if (this.anim) text = `${this.nameOf(this.anim.e.seat)}が撃った`;
        else if (!v.over && v.current === v.seat) text = `${this.nameOf(v.seat)}の番：角度と力を決めて撃つ`;
        $('status').textContent = text;
        this.renderControls();
    }

    renderControls() {
        const v = this.view;
        const mine = this.myTurn;
        const seat = v.seat ?? v.current ?? 0;
        const aim = v.seat === null ? { angle: 90, power: 50 } : this.aim;
        // 観戦者は撃てないので、操作の欄を出さない（早送りは残す）
        for (const el of document.querySelectorAll('.control-row:not(.fire-row), #weapon, #fire')) el.style.visibility = v.seat === null ? 'hidden' : '';
        $('angle').value = String(180 - aim.angle);
        $('power').value = String(aim.power);
        $('angle-text').textContent = angleText(aim.angle);
        $('power-text').textContent = String(aim.power);
        for (const id of ['angle', 'power', 'angle-left', 'angle-right', 'power-down', 'power-up', 'fire']) $(id).disabled = !mine;
        const big = v.players[seat].big;
        if (big <= 0) this.weapon = 'normal';
        document.querySelectorAll('#weapon button').forEach(b => {
            const value = b.dataset.value;
            b.textContent = value === 'big' ? `${SHELLS.big.name} ${big}` : SHELLS.normal.name;
            b.setAttribute('aria-checked', String(value === this.weapon));
            b.disabled = !mine || (value === 'big' && big <= 0);
        });
        $('fire').hidden = this.busy;
        $('skip').hidden = !this.busy;
        $('hint').disabled = !mine;
    }

    showHint(command) {
        this.weapon = command.weapon;
        this.setAim(command.angle, command.power);
        this.toast(`おすすめ：${angleText(command.angle)}・力${command.power}`);
    }

    // 弾が飛んでいる間は、撃つ前の体力を出す
    shownPlayers() {
        const a = this.anim;
        return a && a.phase === 'fly' ? a.e.before.tanks : this.view.players;
    }

    resize() {
        if (!this.view || $('screen-game').hidden) return;
        const r = $('stage').getBoundingClientRect();
        const w = Math.max(50, Math.floor(r.width));
        const h = Math.max(50, Math.floor(r.height));
        const dpr = window.devicePixelRatio || 1;
        if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
            this.canvas.width = Math.round(w * dpr);
            this.canvas.height = Math.round(h * dpr);
        }
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.layout = makeLayout(w, h);
        this.draw();
    }

    draw(now = performance.now()) {
        const v = this.view;
        if (!this.layout || !v) return;
        const a = this.anim;
        // 次に見せる出来事があれば、その撃つ前の地形を出しておく
        const later = this.queue[0]?.before;
        let scene;
        if (a && a.phase === 'fly') {
            const i = a.index ?? 0;
            scene = { heights: a.e.before.heights, tanks: a.e.before.tanks, active: a.e.seat, aim: null, shell: a.points[i], trail: a.points.slice(0, i + 1) };
        } else if (a) {
            const radius = SHELLS[a.e.weapon].radius;
            const heights = later?.heights ?? (a.point ? carve(a.e.before.heights, a.point, radius) : a.e.before.heights);
            const tanks = seatedTanks(heights, a.e.before.tanks.map((t, i) => ({ ...t, hp: Math.max(0, t.hp - a.e.damage[i]) })));
            const grow = a.phase === 'blast' ? Math.min(1, (now - a.start) / BLAST_MS) : 0;
            scene = { heights, tanks, active: a.e.seat, aim: null, trail: a.points, blast: a.point && grow ? { ...a.point, r: radius * Math.sqrt(grow) } : null };
        } else {
            scene = {
                heights: v.heights,
                tanks: v.players.map(p => ({ ...p, y: Math.round(heightAt(v.heights, p.x)) })),
                active: v.over ? null : v.current,
                aim: this.myTurn ? this.aim : null
            };
        }
        drawScene(this.ctx, this.layout, scene);
    }

    resultBoard() {
        return `<table class="board"><tbody>${this.view.players.map((p, i) => `<tr><th scope="row"><i class="chip" style="background:${COLORS[i]}"></i>${escapeHtml(this.nameOf(i))}</th><td>体力 ${p.hp}</td></tr>`).join('')}</tbody></table>`;
    }

    resultDetail() {
        const v = this.view;
        return v.players.filter(p => p.hp > 0).length > 1 ? `${v.maxRounds}回を撃ち終えたので、体力で決着` : '';
    }

    resultTitle() {
        const w = this.view.winners ?? [];
        if (w.length === this.view.players.length) return '引き分け';
        return `${w.map(i => this.nameOf(i)).join('と')}の勝ち`;
    }
}
