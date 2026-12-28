/**
 * オンラインの2人戦の画面（ロビーは netplay-lobby.js。1人で遊ぶ画面とは別の #screen-online を使う）
 */

import { $, fitCanvas, boardContext } from './shell.js';
import { drawPitch, W, H } from './render.js';
import { ZONE_NAMES } from './game.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { cpuLevelSetting } from './cpu-levels.js';
import { getServerUrl } from './online-config.js';
import { music } from './music.js';

const FLIGHT_MS = 560;      // 球が飛ぶ長さ
const HOLD_MS = 1600;       // 結果を見せ終わるまで
const WORDS = { goal: 'ゴール', save: '止められた', miss: '枠の外' };

export default class Online {
    constructor(ui) {
        this.ui = ui;
        this.controller = null;
        this.view = null;
        this.shot = null;
        this.seen = 0;
        this.raf = 0;
        this.note = '';
        this.lobby = new NetplayLobby({
            title: 'PK戦',
            game: 'penalty-kick',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 600,
            minPlayers: 2,
            maxPlayers: 2,
            allowCpu: false,
            settings: [cpuLevelSetting({ key: 'cpuLevel', label: '抜けた人の代わりの CPU' })],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.update(),
            onPending: () => this.render(),
            onError: (message) => this.error(message),
            onLobby: (lobby) => { if (lobby.status === 'lobby') $('online-result').close(); },
            onExit: () => ui.showTitle()
        });
        this.zones = ZONE_NAMES.map((name, zone) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'zone';
            b.textContent = name;
            b.addEventListener('click', () => this.pick(zone));
            $('online-zones').append(b);
            return b;
        });
        $('online-button').addEventListener('click', () => this.lobby.open());
        $('online-home').addEventListener('click', () => this.lobby.confirmLeave());
        $('open-help-online').addEventListener('click', () => ui.openDialog($('help')));
        $('online-again').addEventListener('click', () => { $('online-result').close(); this.lobby.rematch(); });
        $('online-leave').addEventListener('click', () => { $('online-result').close(); this.lobby.leave(); });
        $('online-result').addEventListener('cancel', (e) => e.preventDefault());
    }

    // タイトルに戻るときの片づけ
    stop() {
        if (this.raf) cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.shot = null;
        this.controller = null;
        this.view = null;
    }

    begin(controller) {
        const ui = this.ui;
        ui.stopLoop();
        ui.state = null;        // 1人で遊ぶ側の一時停止・保存は、動かさない
        ui.closeDialogs();
        this.stop();
        this.controller = controller;
        this.view = controller.getView();
        this.seen = this.view.kicks.length;
        this.note = '';
        ui.showScreen('online');
        this.resize();
        if (this.view.over) this.showResult();
    }

    update() {
        if (!this.controller) return;
        const view = this.controller.getView();
        this.view = view;
        this.note = '';
        if (view.kicks.length > this.seen) this.animate(view.kicks.at(-1));
        this.seen = view.kicks.length;
        this.render();
        if (view.over && !this.shot) this.showResult();
    }

    error(message) {
        this.note = message;
        music.play('select');
        this.render();
    }

    // 画面の下の側（あなた）の席。観戦者は、席0の側から見る
    mine() {
        return this.view.you ?? 0;
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    pick(zone) {
        const view = this.view;
        if (!view || view.over || view.you === null || view.pick !== null || this.shot) return;
        if (this.controller.send({ type: 'pick', zone, n: view.kicks.length })) music.play('place');
        this.render();
    }

    animate(kick) {
        if (this.raf) cancelAnimationFrame(this.raf);
        const reduce = this.ui.reduceMotion.matches;
        this.shot = { ...this.pictureKick(kick), t: reduce ? 1 : 0, seat: kick.seat };
        const start = performance.now() - (reduce ? FLIGHT_MS : 0);
        let told = false;
        const frame = (now) => {
            const shot = this.shot;
            if (!shot) return;
            shot.t = Math.max(0, (now - start) / FLIGHT_MS);
            if (shot.t >= 1 && !told) {
                told = true;
                this.announce(shot);
            }
            if (now - start >= HOLD_MS) {
                this.shot = null;
                this.raf = 0;
                this.render();
                if (this.view.over) this.showResult();
                return;
            }
            this.render();
            this.raf = requestAnimationFrame(frame);
        };
        this.raf = requestAnimationFrame(frame);
    }

    announce(shot) {
        music.play((shot.result === 'goal') === (shot.seat === this.mine()) ? 'gain' : 'pay');
        this.ui.toast(`${this.nameOf(shot.seat)}：${ZONE_NAMES[shot.kick]}へ蹴り、${WORDS[shot.result]}（キーパーは${ZONE_NAMES[shot.dive]}）`);
    }

    // render.js の描く形（下の側が 'you'）にする
    pictureKick(k) {
        return { by: k.seat === this.mine() ? 'you' : 'cpu', kick: k.kick, dive: k.dive, result: k.result };
    }

    resize() {
        if ($('screen-online').hidden) return;
        const scale = fitCanvas($('online-board'), $('online-field'), W, H);
        $('online-pitch').style.width = `${Math.floor(W * scale)}px`;
        $('online-pitch').style.height = `${Math.floor(H * scale)}px`;
        this.render();
    }

    statusText() {
        const view = this.view;
        if (this.note) return this.note;
        if (view.over) return '試合終了';
        if (this.shot) return '…';
        const round = Math.floor(view.kicks.length / 2) + 1;
        if (view.you === null) return `観戦中・${round}本目（${view.chosen.filter(Boolean).length}人が選んだ）`;
        const role = view.kicker === view.you ? '蹴る' : '守る';
        if (view.pick !== null) return `${round}本目・相手を待っています`;
        return `${round}本目・${role}${view.chosen[1 - view.you] ? '（相手は選んだ）' : ''}`;
    }

    render() {
        const view = this.view;
        const ctx = view && boardContext($('online-board'), W);
        if (!ctx) return;
        const me = this.mine();
        const other = 1 - me;
        const hidden = this.shot && this.shot.t < 1;
        const kicks = (hidden ? view.kicks.slice(0, -1) : view.kicks).map(k => this.pictureKick(k));
        const youKeep = view.kicker !== me;
        let prompt = '';
        if (!view.over && view.you !== null) {
            if (view.pick !== null) prompt = `${ZONE_NAMES[view.pick]}を選びました`;
            else prompt = youKeep ? '飛んで守る先を押す' : '蹴るコースを押す';
        }
        drawPitch(ctx, {
            kicks, shot: this.shot, prompt,
            youKeep: this.shot ? this.shot.by === 'cpu' : youKeep,
            labels: { you: this.nameOf(me), cpu: this.nameOf(other) },
            letters: { you: view.you === null ? '1' : '君', cpu: view.you === null ? '2' : '相' }
        });
        const goals = [...view.goals];
        if (hidden && this.shot.result === 'goal') goals[this.shot.seat]--;
        $('online-score').textContent = `${this.nameOf(me)} ${goals[me]} - ${goals[other]} ${this.nameOf(other)}`;
        $('online-status').textContent = this.statusText();
        const off = view.you === null || view.over || view.pick !== null || Boolean(this.shot) || Boolean(this.controller?.awaitingResponse);
        for (const b of this.zones) {
            b.disabled = off;
            b.setAttribute('aria-label', `${b.textContent}${youKeep ? 'へ飛んで守る' : 'へ蹴る'}`);
        }
    }

    showResult() {
        const view = this.view;
        const dialog = $('online-result');
        if (dialog.open) return;
        const me = this.mine();
        const won = view.winner === view.you;
        $('online-result-title').textContent = view.winner === 'draw' ? '引き分け' : won ? 'あなたの勝ち！' : `${this.nameOf(view.winner)}の勝ち`;
        $('online-result-main').textContent = `${view.goals[me]} - ${view.goals[1 - me]}`;
        $('online-result-note').textContent = `${this.nameOf(me)} - ${this.nameOf(1 - me)}`;
        // 観戦している人には「もう一度」を出さない
        $('online-again').hidden = view.you === null;
        if (view.you !== null) music.play(view.winner === 'draw' ? 'notify' : won ? 'win' : 'lose');
        this.ui.openDialog(dialog);
    }
}
