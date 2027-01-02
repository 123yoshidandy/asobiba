/**
 * 爆破迷路の画面：左の十字で歩き、右のボタンで爆弾を置く（別々の指で同時に押せる）
 */

import * as rules from './game.js';
import Shell, { $, fitCanvas, boardContext, artContext } from './shell.js';
import { drawBoard, W, H, PLAYER_COLORS } from './render.js';
import { load, save } from './storage.js';
import { bestText } from './stats.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { cpuLevelSetting } from './cpu-levels.js';
import { getServerUrl, GAME } from './online-config.js';
import OnlinePredictor from './online.js';
import { initVibrate, vibrate, HIT, MISS } from './vibrate.js';

initVibrate('blast-maze.vibrate');

const PING_MS = 300;
const DEAD_ZONE = 8;

export default class UI extends Shell {
    constructor() {
        super(rules);
        const saved = load('settings');
        this.foes = rules.normalizeFoes(saved?.foes);
        this.marks = saved?.marks !== false;
        this.counts = true;
        this.canvas = $('board');
        this.net = null;               // オンラインの進め役
        this.pointer = null;
        this.pingTimer = null;
        this.online = new NetplayLobby({
            title: '爆破迷路',
            game: GAME,
            serverUrl: getServerUrl(),
            minPlayers: rules.MIN_PLAYERS,
            maxPlayers: rules.MAX_PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.beginOnline(controller),
            onUpdate: () => this.onOnlineUpdate(),
            onError: (message) => { music.play('error'); this.toast(message); },
            onExit: () => this.showTitle()
        });
        this.bind();
        this.bindControls();
    }

    // ---------- 設定 ----------

    saveSettings() { save('settings', { level: this.level, foes: this.foes, marks: this.marks }); }

    applySettings() {
        const check = (selector, on) => document.querySelectorAll(selector).forEach(b => b.setAttribute('aria-checked', String(on(b))));
        check('.level-btn', b => b.dataset.level === this.level);
        check('.foes-btn', b => Number(b.dataset.foes) === this.foes);
        check('.marks-btn', b => (b.dataset.marks === 'on') === this.marks);
        $('record').textContent = bestText(this.stats, this.level);
    }

    setLevel(level) {
        this.level = rules.normalizeLevel(level);
        this.saveSettings();
        this.applySettings();
    }

    setMarks(on) {
        this.marks = on;
        this.saveSettings();
        this.applySettings();
        this.render();
    }

    newOptions() { return { foes: this.state ? rules.foesOf(this.state) : this.foes }; }

    modeLabel(state) { return `CPU ${rules.LEVEL_LABELS[state.level]}・相手 ${rules.foesOf(state)}人`; }

    showTitle() {
        this.stopOnline();
        super.showTitle();
        $('online-button').hidden = !this.online.available;
    }

    // ---------- 操作 ----------

    bindControls() {
        const pad = $('pad');
        const dirOf = (e) => {
            const r = pad.getBoundingClientRect();
            const dx = e.clientX - r.left - r.width / 2;
            const dy = e.clientY - r.top - r.height / 2;
            if (Math.hypot(dx, dy) < DEAD_ZONE) return 0;
            if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 2 : 4;
            return dy > 0 ? 3 : 1;
        };
        pad.addEventListener('pointerdown', (e) => {
            if (e.button > 0 || this.pointer !== null || !this.playing()) return;
            e.preventDefault();
            try { pad.setPointerCapture(e.pointerId); } catch { /* 取れなくても遊べる */ }
            this.pointer = e.pointerId;
            this.move(dirOf(e));
        });
        pad.addEventListener('pointermove', (e) => { if (e.pointerId === this.pointer) this.move(dirOf(e)); });
        const lift = (e) => {
            if (e.pointerId !== this.pointer) return;
            this.pointer = null;
            this.move(0);
        };
        pad.addEventListener('pointerup', lift);
        pad.addEventListener('pointercancel', lift);

        const bomb = $('bomb');
        bomb.addEventListener('pointerdown', (e) => {
            if (e.button > 0) return;
            e.preventDefault();
            this.putBomb();
        });
        // 読み上げや補助の操作は、click だけが届く
        bomb.addEventListener('click', (e) => { if (e.detail === 0) this.putBomb(); });

        $('online-button').addEventListener('click', () => this.online.open());
        $('result').addEventListener('cancel', (e) => { if (this.net) e.preventDefault(); });
        document.querySelectorAll('.foes-btn').forEach(b => b.addEventListener('click', () => {
            this.foes = rules.normalizeFoes(b.dataset.foes);
            this.saveSettings();
            this.applySettings();
        }));
        document.querySelectorAll('.marks-btn').forEach(b => b.addEventListener('click', () => this.setMarks(b.dataset.marks === 'on')));
    }

    move(dir) {
        for (const el of $('pad').querySelectorAll('[data-dir]')) el.classList.toggle('on', Number(el.dataset.dir) === dir);
        if (!this.state) return;
        if (this.net) {
            if (dir !== this.net.dir) this.net.send({ type: 'move', dir });
        } else rules.applyCommand(this.state, { type: 'move', seat: 0, dir });
    }

    putBomb() {
        if (!this.playing()) return;
        if (this.net) { if (this.net.send({ type: 'bomb' }) === false) return; }
        else if (!rules.applyCommand(this.state, { type: 'bomb', seat: 0 })) return;
        music.play('place', { volume: 0.6 });
        this.render();
    }

    release() {
        this.pointer = null;
        this.move(0);
    }

    // ---------- 1人の試合 ----------

    get seat() { return this.net ? this.net.seat : 0; }

    entered() {
        this.heard = 0;
        $('pause').hidden = Boolean(this.net);
        // オンラインの結果の窓は開き直せないので閉じさせない（1人の回は一時停止のボタンで開き直せる）
        if (this.net) $('result').setAttribute('closedby', 'none');
        else $('result').removeAttribute('closedby');
    }

    startGame() {
        this.stopOnline();
        super.startGame();
    }

    tick() {
        rules.step(this.state, (e) => this.onEvent(e));
        if (this.state.frame % (rules.FPS * 2) === 0) this.persist();
    }

    onEvent(event) {
        switch (event.type) {
            case 'blast': music.play('capture', { volume: 0.7 }); break;
            case 'item': if (event.seat === this.seat) music.play('select'); break;
            case 'down': {
                const name = event.seat === this.seat ? 'あなた' : this.state.players[event.seat].name;
                music.play('error', { volume: 0.5 });
                vibrate(event.seat === this.seat ? MISS : HIT);
                const how = { blast: '爆風に当たった', wall: '壁に挟まれた' }[event.by] ?? '倒れた';
                if (event.seat === this.seat) this.down = { state: this.state, how };
                this.addLog(`${name}が${how}`);
                this.toast(`${name}が${how}`);
                break;
            }
            case 'shrink':
                this.addLog('盤が狭くなり始めた');
                this.toast('盤が外から狭くなる！');
                break;
            default:
        }
    }

    // ---------- オンライン ----------

    beginOnline(controller) {
        this.stopOnline();
        this.net = new OnlinePredictor(controller);
        if (!this.net.state) return;
        this.enter(this.net.state);
        this.recorded = false;
        this.pingTimer = setInterval(() => controller.net?.ping?.(), PING_MS);
    }

    onOnlineUpdate() {
        if (!this.net) return;
        const before = this.state;
        this.net.sync();
        if (!before || !this.net.state) return;
        // 届いた状態で倒れた人は、ここで知らせる
        this.state = this.net.state;
        this.state.players.forEach((p, seat) => { if (!p.alive && before.players[seat]?.alive) this.onEvent({ type: 'down', seat }); });
        this.startLoop();
    }

    stopOnline() {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
        this.net = null;
        $('count').hidden = true;
    }

    frame(now) {
        if (!this.net) return super.frame(now);
        const { wait } = this.net.clock();
        $('count').hidden = wait <= 0;
        $('count').textContent = String(Math.ceil(wait));
        this.net.advance((e) => { if (this.state.frame > this.heard) this.onEvent(e); });
        this.heard = Math.max(this.heard, this.state.frame);
        this.render();
        this.updateHud();
        // 決着は、サーバーの状態で決める（手元の予測では終わりにしない）
        if (this.net.view.phase !== 'over') return true;
        this.showOnlineResult();
        return false;
    }

    showOnlineResult() {
        if ($('result').open) return;
        const { winner } = this.net.view;
        const won = winner === this.seat;
        const watching = this.seat === null;
        music.play(watching ? 'notify' : won ? 'win' : 'lose');
        $('result-title').textContent = winner === -1 ? '引き分け' : won ? 'あなたの勝ち！' : `${this.state.players[winner].name} の勝ち`;
        $('result-mode').textContent = 'オンライン対戦';
        $('result-main').textContent = '';
        $('result-list').replaceChildren();
        $('result-best').textContent = '';
        this.openDialog($('result'));
    }

    playing() {
        if (this.net) return this.seat !== null && this.state?.phase === 'play' && this.net.clock().wait === 0 && !document.querySelector('dialog[open]');
        return super.playing();
    }

    holdGame() {
        if (!this.net) return super.holdGame();
        this.release();
        return false;
    }

    persist() { if (!this.net) super.persist(); }

    goHome() {
        if (this.net) { this.release(); this.online.confirmLeave(); return; }
        super.goHome();
    }

    again() {
        $('result').close();
        if (this.net) this.online.rematch();
        else this.startGame();
    }

    leaveResult() {
        if (this.net) { $('result').close(); this.online.leave(); return; }
        this.showTitle();
    }

    // ---------- 表示 ----------

    resize() {
        if ($('screen-game').hidden) return;
        fitCanvas(this.canvas, $('field'), W, H);
        this.render();
    }

    render() {
        const ctx = this.state && boardContext(this.canvas, W);
        if (ctx) drawBoard(ctx, this.state, { marks: this.marks, motion: !this.reduceMotion.matches, you: this.seat });
    }

    updateHud() {
        const state = this.state;
        if (!state) return;
        const me = state.players[this.seat];
        const rest = Math.ceil((rules.SHRINK_AT - state.frame) / rules.FPS);
        this.setText('score', rest > 0 ? `狭まる ${rest}秒` : '狭くなる！');
        $('score').style.color = me ? PLAYER_COLORS[this.seat] : '';
        const alive = state.players.filter(p => p.alive).length;
        this.setText('status', !me ? `観戦中・残り${alive}人` : me.alive ? `弾${me.maxBombs} 火${me.range} 速${me.speed + 1}・残り${alive}人` : `倒れました・残り${alive}人`);
    }

    result(state) {
        const won = state.winner === 0;
        return {
            title: won ? 'あなたの勝ち！' : state.winner === -1 ? '引き分け' : 'やられました',
            main: won ? '最後まで残った！' : this.down?.state === state ? this.down.how : '',
            rows: [['時間', `${Math.floor(state.frame / rules.FPS)} 秒`], ['倒れた CPU', `${state.players.slice(1).filter(p => !p.alive).length} / ${rules.foesOf(state)}`]]
        };
    }

    drawTitleArt() {
        const ctx = artContext($('title-art'), W, 200);
        if (!ctx) return;
        const state = titleState();
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, 200);
        ctx.clip();
        drawBoard(ctx, state, { marks: false, motion: false, you: -1 });
        ctx.restore();
    }
}

// タイトルの絵：上の端で爆弾が火を噴く場面
function titleState() {
    const state = rules.createGame({ seed: 11, foes: 1 });
    state.players[0].cell = rules.cellOf(0, 2);
    state.players[1].cell = rules.cellOf(8, 2);
    for (let x = 0; x < rules.COLS; x++) state.grid[rules.cellOf(x, 2)] = rules.EMPTY;
    state.bombs = [{ cell: rules.cellOf(2, 2), owner: 0, fuse: 40, range: 2 }];
    state.flames = [3, 4, 5, 6, 7].map(x => ({ cell: rules.cellOf(x, 2), t: rules.FLAME }));
    return state;
}
