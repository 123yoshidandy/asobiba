/**
 * 画面（タイトル・ゲーム・ダイアログ）
 * 画面はビューだけを見て描く。操作はコントローラーの send() に渡す
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import { MIN_PLAYERS, MAX_PLAYERS, normalizeLevel } from './game.js';
import {
    SIZE, ROUNDS, MAX_SPECIALS, TILES, SPECIALS, index, placementError, legalPlacements, canPlaceAnywhere, firstDrawableDie
} from './tiles.js';
import { decidedByErrors } from './scoring.js';
import { tileSvg, boardSvg, LINE_ICONS } from './art.js';
import { HELP_HTML } from './help.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'railroad-ink';

const SETTINGS_KEY = 'railroad-ink.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
// 動き（普通の速さでの長さ。部品が速さの設定を掛ける）
const FLY_MS = 400;      // タイルがダイスの欄から盤のマスへ
const DICE_MS = 380;     // ダイスが転がる
const STAGGER_MS = 80;   // 何個も動くときの間
const RESULT_DELAY_MS = 600;   // 動きが終わってから数える
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4', 'CPU5'];

const $ = (id) => document.getElementById(id);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const s = loadJson(key, {});
        return {
            count: Number.isInteger(s.count) && s.count >= MIN_PLAYERS && s.count <= MAX_PLAYERS ? s.count : 3,
            level: normalizeLevel(s.level)
        };
    } catch {
        return { count: 3, level: 'normal' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// 得点の内訳（短い表記）
export function scoreParts(s) {
    return [['出口', s.network], ['道', s.road], ['線路', s.rail], ['中央', s.center]]
        .map(([k, v]) => `<span class="sp">${k}<b>${v}</b></span>`).join('')
        + `<span class="sp minus">減点<b>${s.errors > 0 ? '−' : ''}${s.errors}</b></span>`;
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.sel = { source: null, o: 0, cell: null };   // 選んだダイス・向き・マス
        this.round = 0;
        this.resultShown = false;
        this.flying = new Set();   // 飛んでいる最中のタイルのマス（描き直しても隠し続ける）
        $('home').innerHTML = LINE_ICONS.home;
        $('open-help-game').innerHTML = LINE_ICONS.help;
        $('hint').innerHTML = LINE_ICONS.hint;
        $('open-others').innerHTML = LINE_ICONS.people;
        $('rotate').innerHTML = LINE_ICONS.rotate;
        $('flip').innerHTML = LINE_ICONS.flip;
        $('undo').innerHTML = LINE_ICONS.undo;
        $('help-body').innerHTML = HELP_HTML;
        $('title-art').innerHTML = this.titleArt();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人から。足りない席は CPU
        this.online = new NetplayLobby({
            title: 'レイルロードインク',
            game: 'railroad-ink',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: Math.max(2, MIN_PLAYERS),
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => this.showTitle()
        });
        this.bindTitle();
        this.bindGame();
        document.addEventListener('contextmenu', event => event.preventDefault());
    }

    // タイトルの絵：出口どうしを道と線路でつないだ小さな盤
    titleArt() {
        const cells = Array(SIZE * SIZE).fill(null);
        const put = (x, y, kind, o) => { cells[index(x, y)] = { kind, o }; };
        for (let y = 0; y < SIZE; y++) put(1, y, y === 3 ? 'road-t' : 'road-straight', y === 3 ? 3 : 0);
        put(2, 3, 'road-straight', 1);
        put(3, 3, 's1', 1);
        for (let x = 4; x < SIZE; x++) put(x, 3, 'rail-straight', 1);
        for (let y = 0; y < 3; y++) put(3, y, 'road-straight', 0);
        put(3, 0, 'station-straight', 0);
        for (let y = 5; y < SIZE; y++) put(5, y, 'road-straight', 0);
        put(5, 4, 'station-curve', 6);
        return boardSvg(cells, { small: true });
    }

    // ---- タイトル ----

    bindTitle() {
        $('count-down').addEventListener('click', () => this.changeCount(-1));
        $('count-up').addEventListener('click', () => this.changeCount(1));
        $('level').addEventListener('click', event => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = button.dataset.level;
            saveSettings(this.settings);
            this.renderTitle();
        });
        guardStart($('start'), peekSavedGame, () => this.start());
        $('resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (!saved) {
                notifyBrokenSave();
                this.renderTitle();
                return;
            }
            try {
                this.startWith(saved);
            } catch (error) {
                // 前の版で保存した、いまは再現できない記録：捨てて、タイトルに戻る
                console.error(error);
                clearSavedGame();
                this.showTitle();
            }
        });
        $('open-help-title').addEventListener('click', () => this.openDialog('help'));
        $('online-button').addEventListener('click', () => this.online.open());
    }

    changeCount(delta) {
        this.settings.count = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, this.settings.count + delta));
        saveSettings(this.settings);
        this.renderTitle();
    }

    renderTitle() {
        $('count-value').textContent = this.settings.count === 1 ? '1人' : `${this.settings.count}人`;
        $('count-down').disabled = this.settings.count <= MIN_PLAYERS;
        $('count-up').disabled = this.settings.count >= MAX_PLAYERS;
        $('level').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.level === this.settings.level));
        $('level').closest('.setup-row').classList.toggle('off', this.settings.count === 1);
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
    }

    showTitle() {
        this.controller?.stop();
        this.controller = null;
        this.cancelResult?.();
        this.cancelResult = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        $('screen-game').hidden = true;
        this.renderTitle();
        $('screen-title').hidden = false;
    }

    start() {
        saveStartSettings(START_KEY, this.settings);
        clearSavedGame();
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, this.settings.count - 1).map(name => ({ name, isCPU: true }))];
        this.startWith({ players, options: { level: this.settings.level } });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.start();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.start();
        } finally {
            this.settings = chosen;
        }
    }

    startWith(setup) {
        const controller = new LocalGameController(setup, {
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message)
        });
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    onControllerUpdate() {
        const previous = this.view;
        this.render();
        this.playUpdateSound(previous);
    }

    onControllerError(message) {
        music.play('error');
        this.toast(message);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.controller?.stop();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.cancelResult?.();
        this.cancelResult = null;
        this.sel = { source: null, o: 0, cell: null };
        this.round = 0;
        this.resultShown = false;
        this.flying.clear();
        this.controller = controller;
        this.view = null;
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.render();
    }

    // ---- ゲーム ----

    bindGame() {
        // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
        $('home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('open-help-game').addEventListener('click', () => this.openDialog('help'));
        $('open-others').addEventListener('click', () => this.showOthers());
        $('hint').addEventListener('click', () => this.showHint());
        $('tray').addEventListener('click', event => {
            const b = event.target.closest('[data-source]');
            if (b && !b.disabled) this.selectSource(b.dataset.source);
        });
        $('specials').addEventListener('click', event => {
            const b = event.target.closest('[data-source]');
            if (!b) return;
            if (b.classList.contains('locked')) return b.dataset.reason ? this.toast(b.dataset.reason) : undefined;
            this.selectSource(b.dataset.source);
        });
        $('board').addEventListener('click', event => {
            const cell = event.target.closest('[data-cell]');
            if (cell) this.tapCell(Number(cell.dataset.cell));
        });
        $('rotate').addEventListener('click', () => this.turn(o => (o % 4 + 1) % 4 + (o >= 4 ? 4 : 0)));
        $('flip').addEventListener('click', () => this.turn(o => (o + 4) % 8));
        $('undo').addEventListener('click', () => {
            this.sel.cell = null;
            this.send({ type: 'undo' });
        });
        $('place').addEventListener('click', () => this.place());
        $('end').addEventListener('click', () => {
            this.sel = { source: null, o: 0, cell: null };
            this.send({ type: 'end' });
        });
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelectorAll('.close').forEach(b => b.addEventListener('click', () => dialog.close()));
            dialog.addEventListener('click', event => {
                if (event.target === dialog && dialog.id !== 'result') dialog.close();
            });
        });
        // 結果の窓を閉じたら（盤を見る・戻る操作）、操作の欄に「結果」と「もう一度」を出す
        $('result-look').addEventListener('click', () => $('result').close());
        $('result').addEventListener('close', () => {
            if (!this.controller || $('result').open || !(this.view?.phase === 'end')) return;
            this.resultClosed = true;
            this.renderActions(this.view);
        });
        $('end-actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('result').showModal();
            else if (act === 'again') $('again').click();
        });
        $('again').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
            else this.playAgain();
        });
        $('result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        // 結果を閉じて盤を見たあとの戻り口
        $('result-open').addEventListener('click', () => this.showResult());
    }

    openDialog(id) {
        const dialog = $(id);
        if (!dialog.open) dialog.showModal();
        dialog.querySelector('.help-body, .others-list')?.scrollTo?.(0, 0);
    }

    me() {
        return this.view.players[this.view.you];
    }

    // 選んだもの（ダイス・特別なタイル）の形の名前
    kindOf(source) {
        if (!source) return null;
        return source.startsWith('d') ? this.view.dice[Number(source[1])] : source;
    }

    selectSource(source) {
        if (!this.view.actors.includes(this.view.you)) return;
        if (this.sel.source === source) {
            this.sel = { source: null, o: 0, cell: null };
            music.play('cancel');
        } else {
            this.sel = { source, o: 0, cell: this.sel.cell };
            this.fitOrientation();
            music.play('select');
        }
        this.render();
    }

    tapCell(i) {
        if (!this.view.actors.includes(this.view.you)) return;
        if (!this.sel.source) {
            music.play('error');
            return this.toast('先に、上のダイスを選んでください');
        }
        if (this.sel.cell === i && this.previewOk()) return this.place();
        this.sel.cell = i;
        this.fitOrientation();
        music.play('select');
        this.render();
    }

    // 今の向きで描けなければ、そのマスで描ける向きに合わせる
    fitOrientation() {
        const { source, cell } = this.sel;
        if (!source || cell === null) return;
        const kind = this.kindOf(source);
        const cells = this.me().cells;
        const x = cell % SIZE;
        const y = Math.floor(cell / SIZE);
        if (!placementError(cells, kind, x, y, this.sel.o)) return;
        for (let k = 1; k < 8; k++) {
            const o = (this.sel.o + k) % 8;
            if (!placementError(cells, kind, x, y, o)) {
                this.sel.o = o;
                return;
            }
        }
    }

    turn(next) {
        if (!this.sel.source) return;
        this.sel.o = next(this.sel.o);
        music.play('select');
        this.render();
    }

    previewOk() {
        const { source, cell, o } = this.sel;
        if (!source || cell === null) return false;
        return !placementError(this.me().cells, this.kindOf(source), cell % SIZE, Math.floor(cell / SIZE), o);
    }

    place() {
        const { source, cell, o } = this.sel;
        if (!source || cell === null) return;
        this.send({ type: 'place', source, x: cell % SIZE, y: Math.floor(cell / SIZE), o });
    }

    // ヒント：おすすめの手を、選んだ状態（ダイス・マス・向き）にして見せる。決めるのは人（記録には入れない）
    showHint() {
        const command = this.controller?.hint();
        if (!command) return this.toast('いまは描く番ではありません');
        if (command.type === 'end') {
            this.sel = { source: null, o: 0, cell: null };
            this.hintEnd = true;
            this.render();
            return this.toast('おすすめ：このラウンドは終える（次へ）');
        }
        this.sel = { source: command.source, o: command.o, cell: command.y * SIZE + command.x };
        this.hintEnd = false;
        music.play('select');
        this.render();
        this.toast('おすすめ：この形をここに描く');
    }

    send(command) {
        if (!this.controller) return false;
        this.hintEnd = false;
        const ok = this.controller.send(command);
        // ラウンドを終えた音は、次のラウンドのダイス（playUpdateSound）にまかせる
        if (ok && this.view.phase !== 'end' && command.type !== 'end') music.play(command.type === 'undo' ? 'cancel' : 'place');
        return ok;
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1台で人が交代する対戦（人が2人以上）は送らない
    recordLocalResult(v) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome: outcomeFromWinners(v.winners, v.you, v.players.length) });
    }

    // 1回の更新に1つの音。新しいラウンドはダイス、ほかの人が描き終えたら知らせ、終わったら勝ち負け
    playUpdateSound(previous) {
        const view = this.view;
        if (!previous) return;
        if (view.phase === 'end') {
            if (previous.phase !== 'end') {
                music.play(view.winners.includes(view.you) ? 'win' : 'lose');
                this.recordLocalResult(view);
            }
        } else if (view.round !== previous.round) {
            music.play('dice');
        } else {
            // 自分の盤が変わった更新は、自分の操作の結果（オンラインは、送ったあとで届く）。描く・取り消すの音は send() で鳴らしている
            const mine = view.players[view.you], before = previous.players[previous.you];
            if (mine.done && !before.done) music.play('select');
            else if (mine.placed.length === before.placed.length && mine.done === before.done) music.play('notify');
        }
    }

    // ---- 描画 ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const prev = this.view;
        // 描き直す前に、動きの出発点（ダイスと特別なタイルの欄）を測る
        const before = prev && Motion.enabled() ? this.measure() : null;
        this.view = view;
        $('hint').hidden = Boolean(this.controller.isOnline) || view.phase === 'end'; // ヒントはローカル対戦だけ
        // 終局のあとは、使えなくなるヒントの代わりに「結果」を出す（結果を閉じて盤を見ても戻れる）
        $('result-open').hidden = view.phase !== 'end';
        const me = this.me();
        if (view.round !== this.round) {
            // 新しいラウンド：描ける最初のダイスを選んでおく
            this.round = view.round;
            this.sel = { source: firstDrawableDie(me.cells, view.dice, me.placed), o: 0, cell: null };
        }
        const mine = view.actors.includes(view.you);
        // 選んでいたもの（描いたダイス・特別なタイル）が使えなくなったら、次に描けるダイスを選ぶ
        // オンラインは返事が届いてから盤が変わるので、描いた直後ではなく、ここで選び直す
        if (this.sel.source && !this.sourceUsable(this.sel.source)) {
            this.sel = { source: firstDrawableDie(me.cells, view.dice, me.placed), o: 0, cell: null };
        }
        if (!mine) this.sel = { source: null, o: 0, cell: null };

        $('round').innerHTML = view.phase === 'end' ? '終了' : `ラウンド <b>${view.round}</b>/${ROUNDS}`;
        const others = view.players.filter(p => p.id !== view.you);
        $('others').textContent = others.length === 0 ? '' : view.phase === 'end' ? '' : `済 ${others.filter(p => p.done).length}/${others.length}`;
        $('others').title = '描き終えた人';
        $('open-others').hidden = others.length === 0;

        this.renderTray(view, me, mine);
        this.renderBoard(view, me);
        const s = me.score;
        $('score').innerHTML = `${scoreParts(s)}<span class="sp total">見込み<b>${s.total}</b>点</span>`;
        this.renderActions(view, me, mine);
        if (before) this.animateUpdate(prev, view, before);

        if (view.phase === 'end' && !this.resultShown) {
            this.resultShown = true;
            const controller = this.controller;
            this.cancelResult = Motion.afterIdle(() => {
                this.cancelResult = null;
                if (this.controller === controller) this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ---- 動き ----

    measure() {
        const sources = new Map();
        document.querySelectorAll('#tray [data-source], #specials [data-source]').forEach(el => sources.set(el.dataset.source, { rect: Motion.rectOf(el), el }));
        return { sources };
    }

    // ダイスが転がって現れる
    tumble(el, delay) {
        if (!Motion.enabled() || !el) return;
        const length = Motion.ms(DICE_MS);
        const animation = el.animate([
            { transform: 'rotate(-220deg) scale(.4)', opacity: 0 },
            { transform: 'rotate(18deg) scale(1.12)', opacity: 1, offset: 0.7 },
            { transform: 'rotate(0) scale(1)', opacity: 1 }
        ], { duration: length, delay: Motion.ms(delay), easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'backwards' });
        Motion.track(animation, length + Motion.ms(delay));
    }

    // 描いたタイルを、ダイス（特別なタイル）の欄から盤のマスへ飛ばす。飛んでいる間、マスのタイルは隠す（描き直しても隠し続ける）
    flyTile(from, content, cell, delay) {
        const to = Motion.rectOf($('board').querySelector(`[data-cell="${cell}"]`));
        if (!from || !to) return;
        this.flying.add(cell);
        this.hideFlying();
        Motion.fly(from, to, { content, delay, duration: FLY_MS }).then(() => {
            this.flying.delete(cell);
            const tile = $('board').querySelector(`[data-cell="${cell}"] .b-tile`);
            if (tile) tile.style.visibility = '';
        });
    }

    hideFlying() {
        this.flying.forEach(cell => {
            const tile = $('board').querySelector(`[data-cell="${cell}"] .b-tile`);
            if (tile) tile.style.visibility = 'hidden';
        });
    }

    // 前のビューから増えた出来事（events の seq で見る）を動かす
    // 自分が描いたタイルは欄から盤へ飛び、新しいラウンドではダイスが転がる。見込みの点が変わったら弾ませる
    animateUpdate(prev, v, before) {
        const lastSeq = Math.max(0, ...(prev.events ?? []).map(e => e.seq));
        const fresh = (v.events ?? []).filter(e => e.seq > lastSeq);
        let n = 0;
        fresh.forEach(e => {
            if (e.type !== 'place' || e.seat !== v.you) return;
            const src = before.sources.get(e.source);
            if (!src) return;
            this.flyTile(src.rect, src.el, index(e.x, e.y), n++ * STAGGER_MS);
        });
        if (v.round !== prev.round) {
            document.querySelectorAll('#tray .die').forEach((el, i) => this.tumble(el, i * 60));
        }
        const old = prev.players[prev.you]?.score?.total;
        const now = v.players[v.you]?.score?.total;
        if (old !== undefined && now !== undefined && old !== now) Motion.pulse(document.querySelector('#score .total b'), { delay: n ? FLY_MS : 0, scale: 1.5, duration: 400 });
    }

    sourceUsable(source) {
        const me = this.me();
        if (source.startsWith('d')) return !me.placed.some(p => p.source === source);
        return !this.specialLock(source);
    }

    // 特別なタイルを使えない理由（使えるなら null）
    specialLock(source) {
        const me = this.me();
        if (me.specialsUsed.includes(source)) return 'その特別なタイルはもう使いました';
        if (me.specialsUsed.length >= MAX_SPECIALS) return '特別なタイルは3つまでです';
        if (me.placed.some(p => SPECIALS.includes(p.source))) return '特別なタイルは1ラウンドに1つまでです';
        return null;
    }

    renderTray(view, me, mine) {
        $('tray').innerHTML = view.dice.map((kind, i) => {
            const source = `d${i}`;
            const used = me.placed.some(p => p.source === source);
            const stuck = !used && !canPlaceAnywhere(me.cells, kind);
            const classes = ['die'];
            if (used) classes.push('used');
            if (stuck) classes.push('stuck');
            if (this.sel.source === source) classes.push('selected');
            return `<button class="${classes.join(' ')}" data-source="${source}" ${used || stuck || !mine ? 'disabled' : ''} aria-label="${TILES[kind].name}${used ? '（描いた）' : stuck ? '（描ける場所がない）' : ''}" title="${TILES[kind].name}">${tileSvg(kind)}</button>`;
        }).join('');
        const left = MAX_SPECIALS - me.specialsUsed.length;
        $('specials').innerHTML = `<span class="sp-label">特別<b>${left}</b></span>` + SPECIALS.map(s => {
            const used = me.specialsUsed.includes(s);
            const lock = this.specialLock(s);
            const classes = ['special'];
            if (used) classes.push('used');
            else if (lock || !mine) classes.push('locked');
            if (this.sel.source === s) classes.push('selected');
            return `<button class="${classes.join(' ')}" data-source="${s}" data-reason="${escapeHtml(lock ?? (mine ? '' : 'ほかの人が描き終えるのを待っています'))}" aria-label="${TILES[s].name}" title="${TILES[s].name}">${tileSvg(s)}</button>`;
        }).join('');
    }

    renderBoard(view, me) {
        const { source, cell, o } = this.sel;
        const kind = this.kindOf(source);
        let legal = null;
        if (kind) legal = new Set(legalPlacements(me.cells, kind).map(p => index(p.x, p.y)));
        let preview = null;
        if (kind && cell !== null) {
            preview = { x: cell % SIZE, y: Math.floor(cell / SIZE), kind, o, ok: this.previewOk() };
            if (me.cells[cell]) preview.kind = null;
        }
        const fresh = new Set(me.placed.map(p => p.cell));
        $('board').innerHTML = boardSvg(me.cells, { legal, preview, fresh, ends: true });
        this.hideFlying();
        this.legalCount = legal?.size ?? 0;
    }

    // 終局の盤を見ている間の、操作の欄（観戦者には「もう一度」を出さない）
    renderEndActions() {
        const spectator = [this.view.you, this.view.seat].includes(null);
        const again = spectator ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
        $('end-actions').innerHTML = `<button type="button" class="btn secondary" data-end="result">結果</button>${again}`;
    }

    renderActions(view, me, mine) {
        // 終局の盤を見ている間は、操作の欄の代わりに「結果」と「もう一度」を出す
        if (this.view?.phase !== 'end') this.resultClosed = false;
        const ended = Boolean(this.resultClosed);
        $('actions').hidden = ended;
        $('end-actions').hidden = !ended;
        if (ended) return this.renderEndActions();
        const { source, cell } = this.sel;
        const kind = this.kindOf(source);
        const pending = [0, 1, 2, 3].filter(i => !me.placed.some(p => p.source === `d${i}`) && canPlaceAnywhere(me.cells, view.dice[i]));
        let prompt = '';
        let bad = false;
        if (view.phase === 'end') prompt = 'ゲーム終了';
        else if (!mine) prompt = `ほかの人が描き終えるのを待っています（${view.players.filter(p => p.id !== view.you && p.done).length}/${view.players.length - 1}）`;
        else if (!kind && pending.length > 0) prompt = `あと${pending.length}つ。上のダイスを選んでください`;
        else if (!kind) {
            // ここでの残りは、どれも描く場所がないダイス
            const stuck = view.dice.length - me.placed.filter(p => p.source.startsWith('d')).length;
            if (stuck === 0) prompt = '描き終えました。「次へ」でラウンドを終えます';
            else {
                prompt = me.placed.length > 0 ? `描けない目が${stuck}つ。取り消すと並べ直せます` : `描けない目が${stuck}つあります`;
                bad = true;
            }
        }
        else if (this.legalCount === 0) {
            prompt = 'この形は、描ける場所がありません';
            bad = true;
        } else if (cell === null) prompt = `${TILES[kind].name}：緑のマスを押してください`;
        else {
            const error = me.cells[cell] ? 'もう描いてあるマスです' : placementError(me.cells, kind, cell % SIZE, Math.floor(cell / SIZE), this.sel.o);
            if (error) {
                prompt = error;
                bad = true;
            } else prompt = '「描く」か、同じマスをもう一度押して描きます';
        }
        $('prompt').textContent = prompt;
        $('prompt').classList.toggle('bad', bad);
        $('rotate').disabled = !mine || !kind;
        $('flip').disabled = !mine || !kind;
        $('undo').disabled = !mine || me.placed.length === 0;
        $('place').disabled = !mine || !this.previewOk();
        $('end').disabled = !mine || pending.length > 0;
        $('end').textContent = view.round >= ROUNDS ? '終える' : '次へ';
        $('end').classList.toggle('recommended', Boolean(this.hintEnd) && mine);
    }

    showOthers() {
        const view = this.controller.getView();
        $('others-list').innerHTML = view.players.map(p => `<div class="other${p.id === view.you ? ' self' : ''}">
            <div class="other-head"><b>${escapeHtml(p.name)}</b>${view.phase !== 'end' && p.done && p.id !== view.you ? '<i class="done-mark" title="描き終えた">済</i>' : ''}<span>${p.score.total}点</span></div>
            ${boardSvg(p.cells, { small: true, ends: true })}
            <div class="other-score">${scoreParts(p.score)}</div></div>`).join('');
        this.openDialog('others-dialog');
    }

    showResult() {
        const view = this.controller?.getView();
        if (!view || view.phase !== 'end') return;
        const won = view.winners.includes(view.you);
        const solo = view.players.length === 1;
        $('result-title').textContent = solo ? `${view.players[0].score.total}点` : view.winners.length > 1 && view.winners.length === view.players.length ? '引き分け' : won ? (view.winners.length > 1 ? '同点で1位' : 'あなたの勝ち！') : `${view.winners.map(id => view.players[id].name).join('と')}の勝ち`;
        const byErrors = decidedByErrors(view.players.map(p => p.score.total), view.winners);
        $('result-note').textContent = byErrors ? '同点：減点が少ないほうの勝ち' : '';
        $('result-note').hidden = !byErrors;
        $('result-board').innerHTML = boardSvg(this.me().cells, { small: true, ends: true });
        const ranked = [...view.players].sort((a, b) => b.score.total - a.score.total || a.score.errors - b.score.errors);
        $('result-table').innerHTML = ranked.map(p => `<tr class="${view.winners.includes(p.id) && !solo ? 'win' : ''}${p.id === view.you ? ' self' : ''}">
            <td class="name">${escapeHtml(p.name)}</td><td class="total">${p.score.total}</td><td class="parts">${scoreParts(p.score)}</td></tr>`).join('');
        this.openDialog('result');
    }

    toast(message) {
        const el = $('toast');
        el.textContent = message;
        // 盤とおすすめの印を隠さないように、盤のすぐ下に出す。入らない画面（横向きなど）では、CSS の場所のまま
        const board = $('board').getBoundingClientRect();
        const top = board.bottom + 8;
        const fits = board.height > 0 && top + el.offsetHeight <= window.innerHeight - 8;
        el.style.top = fits ? `${top}px` : '';
        el.style.bottom = fits ? 'auto' : '';
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
