/**
 * 置く側と動かす側の対戦の画面。1台で2人・CPU と・オンライン（online.js が view と send を渡す）
 * 端末の中の対戦は、操作の列を game-2048.duel に持ち、待った・続きからはそこから作り直す
 */

import {
    createDuel, applyDuel, replayDuel, chooseDuel, placerOf, moverOf, actorOf, DUEL_LEVELS, MOVE_LIMIT
} from './duel.js';
import { emptyBoard, DIR_ARROWS, DIR_LABELS } from './game.js';
import { tileClass } from './art.js';
import { load, save, saveResume } from './storage.js';
import { music } from './music.js';
import { createSeed } from './random.js';
import { formatScore } from './stats.js';
import { recordResult } from './netplay/user-stats.js';

export const FOES = ['human', ...DUEL_LEVELS];
export const FOE_LABELS = { human: '2人で', easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const normalizeFoe = (foe) => (FOES.includes(foe) ? foe : 'normal');

const CPU_DELAY_MS = 500;
const SWIPE_MIN = 22;
const $ = (id) => document.getElementById(id);

export default class DuelView {
    constructor(ui) {
        this.ui = ui;
        this.game = null;
        this.foe = 'normal';
        this.online = null; // { seat, names, send }
        this.tile = 2;      // 置く側が選んでいる数
        this.timer = null;
        this.hint = null;
        this.swipe = null;
        this.bind();
    }

    // ---- タイトル ----

    saved() {
        const raw = load('duel');
        return raw && Number.isInteger(raw.seed) && Array.isArray(raw.commands) && raw.commands.length ? raw : null;
    }

    recordText(foe) {
        if (foe === 'human') return '1台を2人で遊びます';
        const row = load('duelStats')?.[foe];
        return row?.played ? `CPU（${FOE_LABELS[foe]}）と ${row.played}回・${row.won}勝` : '';
    }

    // ---- 始める ----

    start(foe = this.ui.settings.foe) {
        saveResume('duel', null);
        this.counted = false;
        this.open(createDuel({ seed: createSeed() }), normalizeFoe(foe));
    }

    resume() {
        const raw = this.saved();
        if (!raw) return this.start();
        const game = replayDuel(raw);
        if (game.over) return this.start(normalizeFoe(raw.foe));
        this.counted = raw.counted === true;
        this.open(game, normalizeFoe(raw.foe));
    }

    open(game, foe) {
        this.stop();
        this.online = null;
        this.foe = foe;
        this.show(game);
    }

    show(game) {
        this.game = game;
        this.hint = null;
        this.tile = 2;
        this.ui.closeDialogs();
        this.ui.showDuel();
        this.render();
        this.layout();
        this.schedule();
    }

    // オンライン：サーバーの局面（view）を映す。view.seat は自分の席
    showOnline(view, send) {
        const fresh = !this.online || this.matchId !== view.seed;
        const before = fresh ? null : this.game?.commands.length;
        this.stop();
        this.matchId = view.seed;
        this.online = { seat: view.seat, names: view.names, send };
        this.foe = 'human';
        if (fresh) {
            this.over = false;
            this.show(view);
        } else {
            this.game = view;
            this.hint = null;
            if (view.commands.length !== before) this.playSound(view.last);
            this.render();
        }
        if (view.over && !this.over) {
            this.over = true;
            this.finish();
        }
    }

    stop() {
        clearTimeout(this.timer);
        this.timer = null;
    }

    leave() {
        this.stop();
        this.game = null;
        this.online = null;
        $('screen-duel').hidden = true;
    }

    // ---- 手番 ----

    get humanSeat() {
        return this.online ? this.online.seat : 0;
    }

    isCpu(seat) {
        return !this.online && this.foe !== 'human' && seat !== 0;
    }

    canPlay() {
        const { game } = this;
        if (!game || game.over || $('screen-duel').hidden || document.querySelector('dialog[open]')) return false;
        const actor = actorOf(game);
        return this.online ? actor === this.online.seat : !this.isCpu(actor);
    }

    name(seat) {
        if (this.online) return `${this.online.names[seat] ?? ''}${seat === this.online.seat ? '（あなた）' : ''}`;
        if (this.foe === 'human') return `${seat + 1}人目`;
        return seat === 0 ? 'あなた' : 'CPU';
    }

    play(command) {
        if (!this.canPlay()) return;
        if (this.online) {
            this.online.send(command);
            return;
        }
        this.apply(command);
    }

    apply(command) {
        const result = applyDuel(this.game, command);
        if (!result.ok) {
            music.play('error');
            return;
        }
        this.hint = null;
        this.playSound(this.game.last);
        if (result.roundOver && !this.game.over) this.ui.toast('役を入れ替えて、2回目です', 3200);
        this.persist();
        this.render();
        if (this.game.over) this.finish();
        else this.schedule();
    }

    playSound(last) {
        if (!last) return;
        music.play(last.type === 'move' && last.gained ? 'capture' : 'place');
    }

    schedule() {
        this.stop();
        const { game } = this;
        if (this.online || !game || game.over || !this.isCpu(actorOf(game))) return;
        this.timer = setTimeout(() => {
            if (this.game !== game || $('screen-duel').hidden) return;
            if (document.querySelector('dialog[open]')) { this.schedule(); return; }
            this.apply(chooseDuel(game, this.foe));
        }, CPU_DELAY_MS);
    }

    persist() {
        const { game } = this;
        if (!game || this.online) return;
        if (game.over) saveResume('duel', null);
        else if (game.commands.length) saveResume('duel', { seed: game.seed, first: game.first, foe: this.foe, commands: game.commands, ...(this.counted && { counted: true }) });
    }

    // 待った：自分（2人なら直前の人）の手の前まで戻す
    undo() {
        if (this.online || !this.game?.commands.length) return;
        this.stop();
        let commands = this.game.commands;
        const make = (list) => replayDuel({ seed: this.game.seed, first: this.game.first, commands: list });
        do commands = commands.slice(0, -1);
        while (commands.length && this.isCpu(actorOf(make(commands))));
        this.game = make(commands);
        this.hint = null;
        saveResume('duel', null);
        this.persist();
        music.play('cancel');
        this.ui.closeDialogs();
        this.render();
        this.schedule();
    }

    showHint() {
        if (this.online || !this.canPlay()) return;
        this.hint = chooseDuel(this.game, 'strong');
        if (this.hint.type === 'place') this.tile = this.hint.value;
        this.ui.toast(this.hint.type === 'place' ? `おすすめ：光るマスに ${this.hint.value} を置く` : `おすすめ：${DIR_ARROWS[this.hint.dir]} ${DIR_LABELS[this.hint.dir]}`, 3000);
        this.render();
    }

    // ---- 表示 ----

    layout() {
        const stage = $('duel-stage');
        if (!stage.clientWidth || !stage.clientHeight) return;
        $('duel-board').style.setProperty('--b', `${Math.max(120, Math.floor(Math.min(stage.clientWidth - 16, stage.clientHeight - 14, 560)))}px`);
    }

    render() {
        const { game } = this;
        if (!game) return;
        const n = game.size;
        const board = $('duel-board');
        board.style.setProperty('--n', String(n));
        const bg = $('duel-bg');
        if (bg.childElementCount !== n * n) bg.innerHTML = '<i></i>'.repeat(n * n);
        const placing = !game.over && game.turn === 'place' && this.canPlay();
        const cells = $('duel-cells');
        if (cells.childElementCount !== n * n) {
            cells.innerHTML = Array.from({ length: n * n }, (_, i) => `<button type="button" data-cell="${i}" aria-label="${Math.floor(i / n) + 1}行${(i % n) + 1}列に置く"></button>`).join('');
        }
        [...cells.children].forEach((button, i) => {
            button.disabled = !placing || game.board[i] !== 0;
            button.classList.toggle('recommended', this.hint?.type === 'place' && this.hint.i === i);
        });
        const tiles = $('duel-tiles');
        tiles.textContent = '';
        game.board.forEach((value, i) => {
            if (!value) return;
            const el = document.createElement('div');
            const fresh = game.last?.type === 'place' && game.last.i === i && game.last.round === game.round;
            el.className = `${tileClass(value)}${fresh ? ' spawn' : ''}`;
            el.style.setProperty('--x', String(i % n));
            el.style.setProperty('--y', String(Math.floor(i / n)));
            const span = document.createElement('span');
            span.textContent = String(value);
            el.append(span);
            tiles.append(el);
        });
        for (const seat of [0, 1]) {
            const role = game.over ? '' : seat === placerOf(game) ? '置く側' : '動かす側';
            $(`duel-name-${seat}`).textContent = `${this.name(seat)}${role && `・${role}`}`;
            $(`duel-score-${seat}`).textContent = formatScore(game.scores[seat]);
            $(`duel-stat-${seat}`).classList.toggle('turn', !game.over && actorOf(game) === seat);
        }
        $('duel-label').textContent = `${game.round + 1}回目　${game.moves}手（${MOVE_LIMIT}手まで）`;
        const who = this.name(actorOf(game));
        $('duel-status').textContent = game.over ? '対戦は終わりです'
            : game.turn === 'place' ? `${who}の番：空きマスに ${this.tile} を置く${game.toPlace > 1 ? `（あと${game.toPlace}枚）` : ''}`
                : `${who}の番：スワイプかボタンで動かす`;
        const moving = !game.over && game.turn === 'move';
        $('duel-values').hidden = moving;
        $('duel-dpad').hidden = !moving;
        document.querySelectorAll('#duel-values button').forEach(button => button.setAttribute('aria-checked', String(Number(button.dataset.value) === this.tile)));
        document.querySelectorAll('#duel-dpad button').forEach(button => {
            button.disabled = !this.canPlay();
            button.classList.toggle('recommended', this.hint?.type === 'move' && this.hint.dir === button.dataset.duelDir);
        });
        $('duel-undo').hidden = Boolean(this.online);
        $('duel-undo').disabled = !game.commands.length;
        $('duel-hint').hidden = Boolean(this.online);
        $('duel-new').hidden = Boolean(this.online);
    }

    finish() {
        const { game } = this;
        const me = this.humanSeat;
        const solo = !this.online && this.foe !== 'human';
        const mine = this.online || solo;
        const title = game.winner === -1 ? '引き分け' : mine ? (game.winner === me ? '勝ち！' : '負け') : `${this.name(game.winner)}の勝ち！`;
        music.play(mine && game.winner !== me && game.winner !== -1 ? 'lose' : 'win');
        // 終わったあとに待ったして打ち直しても、同じ対戦は1回だけ数える
        if (!this.online && !this.counted) {
            this.counted = true;
            if (solo) {
                const stats = load('duelStats') ?? {};
                const row = stats[this.foe] ?? { played: 0, won: 0 };
                stats[this.foe] = { played: row.played + 1, won: row.won + (game.winner === 0 ? 1 : 0) };
                save('duelStats', stats);
            }
            const outcome = !solo ? null : game.winner === -1 ? 'draw' : game.winner === 0 ? 'win' : 'loss';
            recordResult({ game: 'game-2048', id: `game-2048-duel-${game.seed}`, outcome });
        }
        $('duel-result-title').textContent = title;
        $('duel-result-list').innerHTML = '';
        for (const seat of [0, 1]) {
            const dt = document.createElement('dt');
            dt.textContent = this.name(seat);
            const dd = document.createElement('dd');
            dd.textContent = `${formatScore(game.scores[seat])}点`;
            $('duel-result-list').append(dt, dd);
        }
        if (!$('duel-result').open) $('duel-result').showModal();
    }

    bind() {
        $('duel-cells').addEventListener('click', (event) => {
            const cell = event.target.closest('button[data-cell]');
            if (cell) this.play({ type: 'place', i: Number(cell.dataset.cell), value: this.tile });
        });
        $('duel-values').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.tile = Number(button.dataset.value);
            this.render();
        });
        document.querySelectorAll('#duel-dpad button').forEach(button => button.addEventListener('click', () => this.play({ type: 'move', dir: button.dataset.duelDir })));
        $('duel-undo').addEventListener('click', () => this.undo());
        $('duel-hint').addEventListener('click', () => this.showHint());
        $('duel-new').addEventListener('click', (event) => {
            const playing = Boolean(this.game && !this.game.over && this.game.commands.length);
            this.ui.confirmTwice($('duel-new'), event, playing, '消えます。もう一度', () => this.start(this.foe));
        });
        const home = () => (this.online && this.ui.onlineLeave ? this.ui.onlineLeave() : this.ui.showTitle());
        $('duel-home').addEventListener('click', home);
        $('duel-help').addEventListener('click', () => $('help').showModal());
        $('duel-again').addEventListener('click', () => {
            $('duel-result').close();
            if (this.online) this.ui.onlineRematch?.();
            else this.start(this.foe);
        });
        $('duel-result-home').addEventListener('click', () => {
            $('duel-result').close();
            if (this.online) this.ui.onlineHome?.();
            else this.ui.showTitle();
        });
        $('duel-result-view').addEventListener('click', () => $('duel-result').close());

        const stage = $('duel-stage');
        stage.addEventListener('pointerdown', (event) => {
            this.swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
        });
        stage.addEventListener('pointermove', (event) => {
            const s = this.swipe;
            if (!s || s.id !== event.pointerId || this.game?.turn !== 'move') return;
            const dx = event.clientX - s.x;
            const dy = event.clientY - s.y;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_MIN) return;
            this.swipe = null;
            this.play({ type: 'move', dir: Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up') });
        });
        stage.addEventListener('pointerup', () => { this.swipe = null; });
        stage.addEventListener('pointercancel', () => { this.swipe = null; });
        new ResizeObserver(() => { if (!$('screen-duel').hidden) this.layout(); }).observe(stage);
    }
}
