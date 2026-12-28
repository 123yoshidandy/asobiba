/**
 * 海戦ゲームの画面
 * - 大きな海（#sea-main）と、小さな海（#sea-mini）。ふだんは、大きい方に相手の海、小さい方に自分の海。小さい方を押すと入れ替わる
 * - 配置：艦のボタンを選んで海を押すと置く（指でずらして位置を決められる）。置いた艦を押すと向きが変わり、ドラッグで動かせる。「おまかせ」で全部置く
 * - 撃ち合い：相手の海のマスを押すと照準が付く。「発射」か、同じマスをもう一度押すと撃つ
 * - 一斉射撃：決まった数のマスに照準を付けて（押し直すと外れる）、「発射」でまとめて撃つ
 * - 命中・はずれ・撃沈は、海の上に大きく出し、水柱・炎を絵で出す
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import * as Motion from './motion/motion.js';
import { FLEET, CELLS, NONE, cellOf, xOf, yOf, cellName, shipCells, shipProblem, randomFleet } from './rules.js';
import { placeMessage, moveMessage, resultText } from './game.js';
import { watchPerspective } from './game-view.js';
import { normalizeLevel } from './cpu-player.js';
import { createRandom, createSeed } from './random.js';
import * as art from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl } from './online-config.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'battleship';
const SETTINGS_KEY = 'battleship.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const s = loadJson(key, null);
        return { level: normalizeLevel(s?.level), chain: s?.chain === true, salvo: s?.salvo === true, mobile: s?.mobile === true };
    } catch {
        return { level: 'normal', chain: false, salvo: false, mobile: false };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// 配置の途中の状態（画面だけが持つ。決めたら place の操作で送る）
const newPlacement = () => ({ ships: FLEET.map(() => null), hand: 0, orient: 'h', preview: null, drag: null, lifted: null });

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.swapped = false;     // true なら、大きい海が自分の海
        this.target = null;       // 狙っているマス { x, y }
        this.targets = [];        // 一斉射撃で狙っているマス [{ x, y }]
        this.hint = null;         // ヒントのマス { seq, cells: [{ x, y }] }
        this.moving = null;       // 艦を動かしている間 { ship: 選んだ艦の番号か null }
        this.place = newPlacement();
        this.drag = null;
        this.resultShown = false;
        this.resultTimer = null;  // 結果の表示の予約（Motion.afterIdle の取り消し）
        this.lastSeq = 0;         // 描いた最後の出来事の番号
        this.log = [];            // 履歴の行（ビューの出来事から作る）
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。2人で、足りない席は CPU
        this.online = new NetplayLobby({
            title: '海戦ゲーム',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            hydrate: watchPerspective,
            minPlayers: 2,
            maxPlayers: 2,
            settings: [
                { key: 'level', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] },
                { key: 'chain', label: '命中したらもう一度撃つ', options: [{ value: false, label: 'しない' }, { value: true, label: 'する' }] },
                { key: 'salvo', label: '一斉射撃', options: [{ value: false, label: 'しない' }, { value: true, label: 'する' }] },
                { key: 'mobile', label: '艦が動ける', options: [{ value: false, label: 'しない' }, { value: true, label: 'する' }] }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onControllerUpdate(),
            onError: (message) => this.onControllerError(message),
            onExit: () => this.showTitle()
        });
        this.bind();
        this.drawStaticArt();
        // 動き：CSS の動きの長さに倍率を掛け、「視差効果を減らす」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
    }

    drawStaticArt() {
        $('title-art').appendChild(art.seaSvg({
            cols: 6, rows: 6, labels: false,
            ships: [{ x: 0, y: 1, o: 'h', len: 4 }, { x: 4, y: 2, o: 'v', len: 3, state: 'wreck' }, { x: 1, y: 4, o: 'h', len: 2 }],
            shots: [{ x: 2, y: 1, v: 2 }, { x: 4, y: 2, v: 2 }, { x: 4, y: 3, v: 2 }, { x: 4, y: 4, v: 2 }, { x: 0, y: 3, v: 1 }, { x: 3, y: 0, v: 1 }, { x: 5, y: 5, v: 1 }]
        }));
        renderHelpPictures($('help'));
    }

    bind() {
        // 設定
        $('level').addEventListener('click', e => {
            const b = e.target.closest('button[data-level]');
            if (!b) return;
            this.settings.level = b.dataset.level;
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('chain').addEventListener('change', e => {
            this.settings.chain = e.target.checked;
            saveSettings(this.settings);
        });
        $('salvo').addEventListener('change', e => {
            this.settings.salvo = e.target.checked;
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('mobile').addEventListener('change', e => {
            this.settings.mobile = e.target.checked;
            saveSettings(this.settings);
        });
        guardStart($('start'), peekSavedGame, () => this.startNew());
        $('resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (!saved) {
                notifyBrokenSave();
                this.showTitle();
                return;
            }
            try {
                this.start(saved);
            } catch (error) {
                // 前の版で保存した、いまは再現できない記録：捨てて、タイトルに戻る
                console.error(error);
                clearSavedGame();
                this.showTitle();
            }
        });
        // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
        $('home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('online-button').addEventListener('click', () => this.online.open());
        $('hint').addEventListener('click', () => this.showHint());
        $('open-log').addEventListener('click', () => {
            this.renderLog();
            $('log-dialog').showModal();
        });
        // 遊び方
        const help = $('help');
        $('open-help-title').addEventListener('click', () => help.showModal());
        $('open-help-game').addEventListener('click', () => {
            this.controller?.pause?.(); // ローカル対戦だけ、読んでいる間 CPU を止める
            help.showModal();
        });
        help.addEventListener('close', () => this.controller?.resume?.());
        document.querySelectorAll('dialog').forEach(d => {
            d.querySelector('.close')?.addEventListener('click', () => d.close());
            // 外側を押したら閉じる（結果は閉じない）
            if (d.id !== 'result') d.addEventListener('click', e => { if (e.target === d) d.close(); });
        });
        // 結果
        $('look').addEventListener('click', () => $('result').close());
        $('again').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
            else this.playAgain();
        });
        $('result-home').addEventListener('click', () => {
            $('result').close();
            if (this.controller?.isOnline) this.online.leave();
            else this.showTitle();
        });
        // 海
        const sea = $('sea-main');
        sea.addEventListener('pointerdown', e => this.onPointerDown(e));
        sea.addEventListener('pointermove', e => this.onPointerMove(e));
        sea.addEventListener('pointerup', e => this.onPointerUp(e));
        sea.addEventListener('pointercancel', () => this.cancelDrag());
        $('mini-btn').addEventListener('click', () => {
            if (!this.view || this.mainMode === 'place') return;
            music.play('select');
            if (this.moving) {
                this.stopMoving();
                return;
            }
            this.swapped = !this.swapped;
            this.renderSeas();
            this.renderTurn();
        });
        $('actions').addEventListener('click', e => {
            const b = e.target.closest('button[data-act]');
            if (b) this.onAction(b.dataset.act);
        });
        $('place-actions').addEventListener('click', e => {
            const b = e.target.closest('button[data-act]');
            if (b) this.onPlaceAction(b.dataset.act);
        });
        $('tray').addEventListener('click', e => {
            const b = e.target.closest('button[data-ship]');
            if (b) this.pickShip(Number(b.dataset.ship));
        });
        // 長押しのメニューを出さない
        document.addEventListener('contextmenu', e => e.preventDefault());
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.controller?.stop();
        this.controller = null;
        this.resultTimer?.();
        this.resultTimer = null;
        this.renderSettings();
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
        $('screen-game').hidden = true;
        $('screen-title').hidden = false;
    }

    renderSettings() {
        document.querySelectorAll('#level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
        // 一斉射撃は1回の番でまとめて撃つので、「もう一度撃つ」は選べない
        $('chain').checked = this.settings.chain && !this.settings.salvo;
        $('chain').disabled = this.settings.salvo;
        $('salvo').checked = this.settings.salvo;
        $('mobile').checked = this.settings.mobile;
    }

    startNew() {
        saveStartSettings(START_KEY, this.settings);
        const { level, chain, salvo, mobile } = this.settings;
        clearSavedGame();
        this.start({ players: [{ name: currentUser() || 'あなた' }, { name: 'CPU', isCPU: true }], options: { chain, salvo, ...(mobile && { mobile }) }, level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.startNew();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.startNew();
        } finally {
            this.settings = chosen;
        }
    }

    start(setup) {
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
        this.resultTimer?.();
        this.resultTimer = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        const view = controller.getView();
        this.view = null;
        this.resultShown = view.over;
        this.lastSeq = view.eventSeq;
        this.hint = null;
        this.target = null;
        this.targets = [];
        this.moving = null;
        this.swapped = false;
        this.log = [];
        this.place = newPlacement();
        $('callout').classList.remove('show');
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.render({ still: true });
    }

    // ---- 描画 ----

    get myTurn() {
        const v = this.view;
        return !!v && !v.watching && v.phase === 'battle' && v.current === v.seat;
    }

    // 一斉射撃で、この番に撃つマスの数（沈んでいない自分の艦の数。撃てるマスが足りなければ残りのぶん）
    get salvoSize() {
        const v = this.view;
        return Math.min(v.players[v.seat].shipsLeft, v.theirs.shots.filter(s => s === NONE).length);
    }

    // 配置を決める前か
    get placing() {
        const v = this.view;
        return !!v && !v.watching && v.phase === 'place' && !v.players[v.seat].placed;
    }

    // 大きい海の使い道：place（配置を決める）・fire（相手の海を撃つ）・null（見るだけ）
    get mainMode() {
        if (this.placing) return 'place';
        if (this.moving) return 'move';
        if (this.view?.phase === 'battle' && !this.swapped && !this.view.watching) return 'fire';
        return null;
    }

    render({ still = false } = {}) {
        const view = this.controller.getView();
        this.view = view;
        if (!this.myTurn) {
            this.target = null;
            this.targets = [];
        }
        if (this.moving && !(this.myTurn && view.mine.moves?.length)) {
            this.moving = null;
            this.swapped = false;
        }
        if (this.hint && this.hint.seq !== view.eventSeq) this.hint = null;
        $('hint').disabled = !this.myTurn;
        $('hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        this.collectLog(view);
        // 新しく撃たれたマス（現れる動きを付ける）
        const fresh = { mine: new Set(), theirs: new Set() };
        const fired = view.events.filter(e => e.seq > this.lastSeq && e.type === 'fire');
        if (!still) fired.forEach(e => (e.seat === view.seat ? fresh.theirs : fresh.mine).add(`${e.x},${e.y}`));
        const rivalMoved = !still && view.events.findLast(e => e.seq > this.lastSeq && e.type === 'move' && (view.watching || e.seat !== view.seat));
        this.lastSeq = view.eventSeq;
        this.renderTurn();
        this.renderPanels();
        this.renderSeas(fresh);
        this.renderBottom();
        if (rivalMoved) this.toast(`${view.watching ? this.nameOf(rivalMoved.seat) : '相手'}の艦が1隻動いた`);
        if (!still && fired.length) {
            if (view.options.salvo) this.announceSalvo(this.lastVolley(fired.at(-1).seat));
            else this.announce(fired.at(-1));
        }
        if (view.over && !this.resultShown) {
            this.resultShown = true;
            this.swapped = false;
            this.renderSeas(fresh);
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, 1100);
        }
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1台で人が交代する対戦（人が2人以上）は送らない
    recordLocalResult(v) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({ game: GAME, id: `${GAME}-${controller.game.options.seed}`, outcome: outcomeFromWinners([v.winner], v.seat, v.players.length) });
    }

    // 1回の更新に1つの音。撃った結果の音を優先し、なければ、自分の番になったときのチャイム
    playUpdateSound(previous) {
        const v = this.view;
        if (!previous) return;
        if (v.over) {
            if (!previous.over) {
                music.play(v.watching || v.winner === v.seat ? 'win' : 'lose');
                this.recordLocalResult(v);
            }
            return;
        }
        const news = v.events.filter(e => e.type === 'fire' && e.seq > previous.eventSeq);
        // 一斉射撃は、当たった弾があれば、その音を出す
        const last = v.options.salvo ? news.find(e => e.result !== 'miss') ?? news.at(-1) : news.at(-1);
        if (last) {
            const mine = last.seat === v.seat;
            if (last.result === 'miss') music.play(mine ? 'place' : 'notify');
            else music.play(mine ? 'capture' : 'pay');
            return;
        }
        const wasMine = previous.phase === 'battle' && previous.current === previous.seat;
        if (this.myTurn && !wasMine) music.play('turn');
        else if (previous.players[previous.seat].placed !== v.players[v.seat].placed) music.play('place');
    }

    nameOf(seat) {
        return !this.view.watching && seat === this.view.seat ? (currentUser() || 'あなた') : this.view.players[seat].name;
    }

    renderTurn() {
        const v = this.view;
        const opp = 1 - v.seat;
        let text;
        if (v.over) text = !v.watching && v.winner === v.seat ? 'あなたの勝ち' : `${this.nameOf(v.winner)}の勝ち`;
        else if (v.watching) text = v.phase === 'place' ? '観戦中：艦隊の配置を待っています' : `観戦中：${this.nameOf(v.current)}の番`;
        else if (this.placing) text = '艦隊を配置しよう';
        else if (v.phase === 'place') text = `${this.nameOf(opp)}の配置を待っています`;
        else if (this.moving) text = '動かす艦を選ぼう';
        else if (this.myTurn) {
            const pick = v.options.salvo ? `${this.salvoSize}マス選ぼう` : '撃つマスを選ぼう';
            text = this.swapped ? 'あなたの番（相手の海へ戻そう）' : `あなたの番：${pick}`;
        }
        else text = `${this.nameOf(opp)}の番`;
        $('turn-info').textContent = text;
    }

    chipsHtml(sunk) {
        return FLEET.map((f, i) => `<span class="chip${sunk.has(i) ? ' sunk' : ''}" title="${f.name}${sunk.has(i) ? '（沈没）' : ''}">${'<i></i>'.repeat(f.len)}</span>`).join('');
    }

    panelHtml(seat, sunk) {
        const v = this.view;
        const p = v.players[seat];
        const cls = ['panel', v.phase === 'battle' && v.current === seat ? 'active' : '', v.winner === seat ? 'won' : '', !v.watching && seat === v.seat ? 'me' : 'rival'].join(' ');
        return `<div class="${cls}" data-seat="${seat}">
            <div class="who"><span class="name">${escapeHtml(this.nameOf(seat))}</span>
            <span class="stats"><b>${p.shipsLeft}</b>隻<span class="muted">・${p.shots}発</span></span></div>
            <div class="fleet" aria-label="艦隊">${this.chipsHtml(sunk)}</div>
        </div>`;
    }

    renderPanels() {
        const v = this.view;
        const mineSunk = new Set((v.mine?.ships ?? []).filter(s => s.sunk).map(s => s.index));
        const theirSunk = new Set((v.theirs?.sunk ?? []).map(s => s.index));
        $('status').innerHTML = this.panelHtml(v.seat, mineSunk) + this.panelHtml(1 - v.seat, theirSunk);
    }

    // 自分の海の見え方
    mineOpts(fresh) {
        const m = this.view.mine;
        const ships = (m.ships ?? []).map(s => ({ ...s, state: s.sunk ? 'wreck' : 'ship' }));
        return { ships, shots: shotList(m.incoming), fresh, last: this.lastVolley(1 - this.view.seat) };
    }

    // 相手の海の見え方（沈めた艦と、撃った結果。終わったら、残っていた艦も見せる）
    theirOpts(fresh) {
        const t = this.view.theirs;
        const ships = t.sunk.map(s => ({ ...s, state: 'wreck' }));
        if (t.fleet) t.fleet.filter(s => !t.sunk.some(k => k.index === s.index)).forEach(s => ships.push({ ...s, state: 'reveal' }));
        return { ships, shots: shotList(t.shots), fresh, last: this.lastVolley(this.view.seat) };
    }

    // seat がいちばん新しい番に撃った出来事（続けて撃ったぶんは全部。古い順）
    lastVolley(seat) {
        const fired = this.view.events.filter(e => e.type === 'fire');
        let end = fired.length - 1;
        while (end >= 0 && fired[end].seat !== seat) end--;
        let start = end;
        while (start > 0 && fired[start - 1].seat === seat) start--;
        return end < 0 ? [] : fired.slice(start, end + 1);
    }

    // 相手が直前の番に撃ったマス（次に相手が撃つまで残す。新しい順）
    rivalShotsHtml() {
        const shots = this.lastVolley(1 - this.view.seat).reverse();
        const moved = this.rivalMoved() ? '艦が動いた・' : '';
        if (!shots.length) return moved ? '<span class="rival-shot">相手の艦が動いた</span>' : '';
        if (this.view.options.salvo) return `<span class="rival-shot">${moved}相手：${shots.length}発（${salvoSummary(shots)}）</span>`;
        const words = { miss: 'はずれ', hit: '命中', sunk: '撃沈された' };
        return `<span class="rival-shot">${moved}相手：${shots.map(e => `${cellName(e.x, e.y)} ${words[e.result]}`).join('・')}</span>`;
    }

    // 自分の直前の射撃より後に、相手が艦を動かしたか
    rivalMoved() {
        const v = this.view;
        const after = v.events.findLast(e => e.type === 'fire' && e.seat === v.seat)?.seq ?? 0;
        return v.events.some(e => e.type === 'move' && e.seat !== v.seat && e.seq > after);
    }

    placeOpts() {
        const P = this.place;
        const ships = P.ships.map((s, i) => (s ? { ...s, len: FLEET[i].len, state: 'ship' } : null)).filter(Boolean);
        let preview = null;
        if (P.preview && P.hand !== null) {
            const ship = { ...P.preview, o: P.orient };
            const ok = !shipProblem(ship, P.hand, P.ships);
            preview = { cells: shipCells({ ...ship, len: FLEET[P.hand].len }), ok };
        }
        return { labels: true, ships, shots: [], preview };
    }

    renderSeas(fresh = { mine: new Set(), theirs: new Set() }) {
        const v = this.view;
        const main = $('sea-main');
        const mini = $('sea-mini');
        const miniBtn = $('mini-btn');
        const wrap = $('sea-wrap');
        wrap.dataset.mode = this.mainMode ?? 'view';
        if (this.placing) {
            art.drawSea(main, this.placeOpts());
            miniBtn.hidden = true;
        } else if (v.phase === 'place') {
            // 自分は置き終えた。相手を待つあいだ、自分の海を見せる
            art.drawSea(main, { ...this.mineOpts(fresh.mine), labels: true });
            miniBtn.hidden = true;
        } else {
            const theirs = this.theirOpts(fresh.theirs);
            const mine = this.mineOpts(fresh.mine);
            if (!this.swapped) {
                const aim = v.options.salvo ? this.targets : this.target;
                art.drawSea(main, { ...theirs, labels: true, target: this.mainMode === 'fire' ? aim : null, hint: this.hint?.cells });
                art.drawSea(mini, { ...mine, labels: false });
            } else {
                const ship = this.moving && this.moving.ship !== null ? v.mine.ships[this.moving.ship] : null;
                art.drawSea(main, { ...mine, labels: true, preview: ship ? { cells: shipCells(ship), ok: true } : null });
                art.drawSea(mini, { ...theirs, labels: false });
            }
            miniBtn.hidden = false;
            // 観戦者には、どちらの海かを名前で出す
            const [near, far] = v.watching ? [`${this.nameOf(0)}の海`, `${this.nameOf(1)}の海`] : ['自分の海', '相手の海'];
            $('mini-cap').textContent = this.swapped ? far : near;
            miniBtn.setAttribute('aria-label', `${this.swapped ? far : near}を大きく見る`);
        }
        wrap.dataset.sea = this.placing || v.phase === 'place' || this.swapped ? 'mine' : 'theirs';
    }

    renderBottom() {
        const v = this.view;
        const actions = $('actions');
        const tools = $('place-tools');
        tools.hidden = !this.placing;
        actions.hidden = this.placing || v.phase === 'place';
        if (this.placing) {
            this.renderPlaceTools();
            return;
        }
        if (v.phase === 'place') return;
        if (v.watching) {
            actions.innerHTML = v.over
                ? '<button class="btn secondary" data-act="result">結果</button>'
                : `<span class="aim">大きい海は${escapeHtml(this.nameOf(this.swapped ? 0 : 1))}の海です</span>`;
            return;
        }
        const moveButton = this.myTurn && v.mine.moves?.length ? '<button class="btn ghost small move-btn" data-act="move">艦を動かす</button>' : '';
        if (this.moving) {
            const can = (dir) => v.mine.moves.some(m => m.ship === this.moving.ship && m.dir === dir);
            actions.innerHTML = '<div class="move-pad">' + ['↑', '→', '↓', '←'].map((mark, dir) =>
                `<button class="btn ghost small" data-act="move-${dir}" aria-label="${['上', '右', '下', '左'][dir]}へ1マス" ${can(dir) ? '' : 'disabled'}>${mark}</button>`).join('') +
                '<button class="btn secondary small" data-act="move-cancel">戻る</button></div>';
        } else if (this.myTurn && !this.swapped && v.options.salvo) {
            const need = this.salvoSize;
            const n = this.targets.length;
            actions.innerHTML = `
                ${this.rivalShotsHtml()}
                ${moveButton}
                <span class="aim">狙い：<b>${n} / ${need}</b></span>
                <button class="btn primary${this.hintedTarget() ? ' suggested' : ''}" data-act="fire" ${n === need ? '' : 'disabled'}>一斉に発射</button>`;
        } else if (this.myTurn && !this.swapped) {
            const t = this.target;
            actions.innerHTML = `
                ${this.rivalShotsHtml()}
                ${moveButton}
                <span class="aim">${t ? `狙い：<b>${cellName(t.x, t.y)}</b>` : 'マスを押して狙いを決める'}</span>
                <button class="btn primary${this.hintedTarget() ? ' suggested' : ''}" data-act="fire" ${t ? '' : 'disabled'}>発射</button>`;
        } else if (this.myTurn) {
            actions.innerHTML = '<span class="aim">相手の海を押すと戻ります</span>';
        } else if (v.over) {
            actions.innerHTML = '<button class="btn secondary" data-act="result">結果</button>';
        } else {
            actions.innerHTML = `<span class="aim">${escapeHtml(this.nameOf(1 - v.seat))}が狙っています…</span>`;
        }
    }

    // 撃った結果を、海の上に大きく出す
    announce(event) {
        const v = this.view;
        const mine = event.seat === v.seat;
        const name = event.result === 'sunk' ? FLEET[event.ship.index].name : '';
        const word = mine
            ? (event.result === 'sunk' ? `${name}を撃沈！` : event.result === 'hit' ? '命中！' : 'はずれ')
            : (event.result === 'sunk' ? `あなたの${name}が沈んだ` : event.result === 'hit' ? '当てられた！' : 'はずれ');
        let text = mine ? word : `${cellName(event.x, event.y)} ${word}`;
        if (mine && event.result !== 'miss' && v.options.chain && !v.over) text += ' もう一度！';
        if (v.watching) text = `${this.nameOf(event.seat)}　${resultText(event)}`;
        this.showCallout(text, event.result, mine);
    }

    // 一斉射撃の結果は、まとめて出す
    announceSalvo(shots) {
        if (!shots.length) return;
        const mine = shots[0].seat === this.view.seat;
        const result = shots.some(e => e.result === 'sunk') ? 'sunk' : shots.some(e => e.result === 'hit') ? 'hit' : 'miss';
        const names = shots.filter(e => e.result === 'sunk').map(e => FLEET[e.ship.index].name);
        const sunk = names.length ? (mine ? ` ${names.join('・')}を撃沈！` : ` ${names.join('・')}が沈んだ`) : '';
        const who = this.view.watching ? `${this.nameOf(shots[0].seat)}：` : mine ? '' : '相手の弾：';
        const fallen = this.view.watching && names.length ? ` ${names.join('・')}を撃沈！` : sunk;
        this.showCallout(`${who}${salvoSummary(shots)}${fallen}`, result, mine);
    }

    showCallout(text, result, mine) {
        const callout = $('callout');
        callout.textContent = text;
        callout.className = `callout ${result} ${mine ? 'mine' : 'rival'}`;
        void callout.offsetWidth; // 動きを最初からやり直す
        callout.classList.add('show');
        clearTimeout(this.calloutTimer);
        this.calloutTimer = setTimeout(() => callout.classList.remove('show'), 1500);
        Motion.hold(480);
    }

    // ---- 配置 ----

    renderPlaceTools() {
        const P = this.place;
        $('tray').innerHTML = FLEET.map((f, i) => {
            const cls = ['ship-chip', P.ships[i] ? 'placed' : '', P.hand === i ? 'selected' : ''].join(' ');
            return `<button type="button" class="${cls}" data-ship="${i}" aria-pressed="${P.hand === i}"><span class="nm">${f.name}${P.ships[i] ? '✓' : ''}</span><span class="pips">${'<i></i>'.repeat(f.len)}</span></button>`;
        }).join('');
        const all = P.ships.every(Boolean);
        $('place-actions').innerHTML = `
            <button class="btn ghost small" data-act="rotate" ${P.hand === null ? 'disabled' : ''}>向き：${P.orient === 'h' ? '横' : '縦'}</button>
            <button class="btn ghost small" data-act="random">おまかせ</button>
            <button class="btn ghost small" data-act="clear">${P.cleared ? '元に戻す' : 'やり直し'}</button>
            <button class="btn primary small${all ? ' suggested' : ''}" data-act="done" ${all ? '' : 'disabled'}>決定</button>`;
    }

    pickShip(index) {
        const P = this.place;
        P.cleared = null;
        if (P.ships[index]) {
            // 置いた艦は、持ち上げて置き直す
            P.orient = P.ships[index].o;
            P.ships[index] = null;
        }
        P.hand = index;
        music.play('select');
        this.afterPlaceChange();
    }

    nextHand() {
        const i = this.place.ships.findIndex(s => !s);
        return i < 0 ? null : i;
    }

    afterPlaceChange() {
        this.renderSeas();
        this.renderPlaceTools();
    }

    onPlaceAction(act) {
        if (!this.placing) return;
        const P = this.place;
        // 「元に戻す」は、全部消した直後だけ
        const cleared = P.cleared;
        P.cleared = null;
        if (act === 'rotate') {
            if (P.hand === null) return;
            P.orient = P.orient === 'h' ? 'v' : 'h';
            music.play('select');
        } else if (act === 'random') {
            P.ships = randomFleet(createRandom(createSeed()));
            P.hand = null;
            P.preview = null;
            music.play('place');
        } else if (act === 'clear') {
            if (cleared) {
                Object.assign(P, cleared);
            } else {
                if (P.ships.some(Boolean)) P.cleared = { ships: P.ships, hand: P.hand, orient: P.orient };
                P.ships = FLEET.map(() => null);
                P.hand = 0;
            }
            P.preview = null;
            music.play('cancel');
        } else if (act === 'done') {
            if (!P.ships.every(Boolean)) return;
            this.controller.send({ type: 'place', ships: P.ships.map(s => ({ x: s.x, y: s.y, o: s.o })) });
            return;
        }
        this.afterPlaceChange();
    }

    // 海の上のマス（見る人の座標）。海の外なら null
    cellAt(e) {
        const svg = $('sea-main');
        const pt = svg.createSVGPoint();
        pt.x = e.clientX;
        pt.y = e.clientY;
        const p = pt.matrixTransform(svg.getScreenCTM().inverse());
        const x = Math.floor((p.x - art.MARGIN) / art.CELL);
        const y = Math.floor((p.y - art.MARGIN) / art.CELL);
        return x >= 0 && y >= 0 && x < 10 && y < 10 ? { x, y } : null;
    }

    shipAt(c) {
        return this.place.ships.findIndex((s, i) => s && shipCells({ ...s, len: FLEET[i].len }).some(k => k.x === c.x && k.y === c.y));
    }

    onPointerDown(e) {
        if (e.button > 0 || !this.view) return;
        const c = this.cellAt(e);
        if (this.mainMode === 'place') this.placeDown(e, c);
        else if (this.mainMode === 'move' && c) this.pickMoveShip(c);
        else if (this.mainMode === 'fire' && this.myTurn && c) this.fireDown(e, c);
    }

    onPointerMove(e) {
        if (!this.drag || this.drag.id !== e.pointerId) return;
        const c = this.cellAt(e);
        if (!c) return;
        if (this.drag.kind === 'place') {
            const P = this.place;
            const next = { x: c.x - this.drag.offset.x, y: c.y - this.drag.offset.y };
            if (next.x === P.preview?.x && next.y === P.preview?.y) return;
            if (c.x !== this.drag.start.x || c.y !== this.drag.start.y) this.drag.moved = true;
            P.preview = next;
            this.renderSeas();
        } else if (this.drag.kind === 'fire') {
            if (c.x === this.target?.x && c.y === this.target?.y) return;
            this.drag.moved = true;
            this.setTarget(c);
        }
    }

    onPointerUp(e) {
        if (!this.drag || this.drag.id !== e.pointerId) return;
        const drag = this.drag;
        this.drag = null;
        if (drag.kind === 'place') this.placeUp(drag);
        else if (drag.kind === 'fire' && drag.again && !drag.moved && this.target) this.onAction('fire');
    }

    cancelDrag() {
        if (this.drag?.kind === 'place') this.placeUp(this.drag, true);
        this.drag = null;
    }

    // 配置：押した所から、艦を動かし始める
    placeDown(e, c) {
        const P = this.place;
        if (!c || !e.isPrimary) return;
        let offset = { x: 0, y: 0 };
        P.lifted = null;
        P.held = null;
        const i = this.shipAt(c);
        if (i < 0 && P.hand === null) return;
        P.cleared = null;
        if (i >= 0) {
            const s = P.ships[i];
            P.lifted = s;
            P.held = { hand: P.hand, orient: P.orient };   // 手に持っていた艦は、動かし終えたら持ち直す
            P.hand = i;
            P.orient = s.o;
            P.ships[i] = null;
            offset = { x: c.x - s.x, y: c.y - s.y };
        }
        this.drag = { id: e.pointerId, kind: 'place', offset, start: c, moved: false };
        P.preview = { x: c.x - offset.x, y: c.y - offset.y };
        try {
            $('sea-main').setPointerCapture(e.pointerId);
        } catch { /* 取れなくても動く */ }
        this.afterPlaceChange();
    }

    // 配置：離した所に置く。置けなければ、持っていた艦は元の所へ戻す
    placeUp(drag, cancelled = false) {
        const P = this.place;
        const i = P.hand;
        if (i === null || !P.preview) return;
        let ship = { x: P.preview.x, y: P.preview.y, o: P.orient };
        const lifted = P.lifted;
        // 動かさずに離した（艦を押しただけ）なら、向きを変える
        if (lifted && !drag.moved && !cancelled) ship = { ...lifted, o: lifted.o === 'h' ? 'v' : 'h' };
        const problem = shipProblem(ship, i, P.ships);
        if (!problem && !cancelled) {
            P.ships[i] = ship;
            if (lifted) this.restoreHand();
            else {
                P.hand = this.nextHand();
                if (P.hand !== null) P.orient = ship.o;
            }
            music.play('place');
        } else if (lifted) {
            // 置けない：元の所へ戻す（向きを変えられなかったときは、理由も出す）
            P.ships[i] = lifted;
            this.restoreHand();
            if (!cancelled) {
                music.play('error');
                this.toast(placeMessage(problem));
            }
        } else if (!cancelled) {
            music.play('error');
            this.toast(placeMessage(problem));
        }
        P.lifted = null;
        P.held = null;
        P.preview = null;
        this.afterPlaceChange();
    }

    // 置いた艦を動かし終えた：その前に手に持っていた艦（なければ、次の未配置の艦）を持つ
    restoreHand() {
        const P = this.place;
        const held = P.held;
        if (held && held.hand !== null && !P.ships[held.hand]) {
            P.hand = held.hand;
            P.orient = held.orient;
        } else P.hand = this.nextHand();
    }

    // ---- 撃つ ----

    fireDown(e, c) {
        const shots = this.view.theirs.shots;
        if (shots[cellOf(c.x, c.y)] !== NONE) {
            this.toast('そこはもう撃っています');
            return;
        }
        if (this.view.options.salvo) {
            this.toggleTarget(c);
            return;
        }
        const again = this.target?.x === c.x && this.target?.y === c.y;
        this.drag = { id: e.pointerId, kind: 'fire', again, moved: false };
        if (!again) {
            music.play('select');
            this.setTarget(c);
        }
        try {
            $('sea-main').setPointerCapture(e.pointerId);
        } catch { /* 取れなくても動く */ }
    }

    // 一斉射撃：照準を付ける・外す
    toggleTarget(c) {
        const i = this.targets.findIndex(t => t.x === c.x && t.y === c.y);
        if (i >= 0) this.targets.splice(i, 1);
        else if (this.targets.length < this.salvoSize) this.targets.push({ x: c.x, y: c.y });
        else {
            this.toast(`撃てるのは${this.salvoSize}マスです（選んだマスを押すと外れます）`);
            return;
        }
        music.play('select');
        this.renderSeas();
        this.renderBottom();
    }

    setTarget(c) {
        if (this.view.theirs.shots[cellOf(c.x, c.y)] !== NONE) return;
        this.target = { x: c.x, y: c.y };
        this.renderSeas();
        this.renderBottom();
    }

    onAction(act) {
        if (act === 'result') {
            this.showResult();
            return;
        }
        if (act.startsWith('move')) {
            this.onMoveAction(act);
            return;
        }
        if (act !== 'fire' || !this.myTurn) return;
        if (this.view.options.salvo) {
            if (this.targets.length !== this.salvoSize) return;
            const cells = this.targets;
            this.targets = [];
            this.hint = null;
            this.controller.send({ type: 'salvo', cells });
            return;
        }
        if (!this.target) return;
        const { x, y } = this.target;
        this.target = null;
        this.hint = null;
        this.controller.send({ type: 'fire', x, y });
    }

    // ---- 艦を動かす ----

    onMoveAction(act) {
        if (!this.myTurn) return;
        if (act === 'move') {
            this.moving = { ship: null };
            this.swapped = true;
            this.hint = null;
            music.play('select');
        } else if (act === 'move-cancel') {
            music.play('cancel');
            this.stopMoving();
            return;
        } else {
            const ship = this.moving?.ship;
            if (ship === null || ship === undefined) return;
            const dir = Number(act.slice('move-'.length));
            this.moving = null;
            this.swapped = false;
            music.play('place');
            this.controller.send({ type: 'move', ship, dir });
            return;
        }
        this.renderSeas();
        this.renderBottom();
        this.renderTurn();
    }

    stopMoving() {
        this.moving = null;
        this.swapped = false;
        this.renderSeas();
        this.renderBottom();
        this.renderTurn();
    }

    pickMoveShip(c) {
        const index = this.view.mine.ships.findIndex(s => shipCells(s).some(k => k.x === c.x && k.y === c.y));
        if (index < 0) return;
        if (!this.view.mine.moves.some(m => m.ship === index)) {
            this.toast(this.view.mine.ships[index].hits ? moveMessage({ code: 'damaged' }) : 'この艦は、どこへも動けません');
            return;
        }
        this.moving.ship = index;
        music.play('select');
        this.renderSeas();
        this.renderBottom();
    }

    // ---- ヒント・履歴 ----

    // おすすめのマスを示す（その手番の間だけ）。照準も、そのマスに合わせる
    showHint() {
        if (!this.myTurn) return;
        const command = this.controller.suggest();
        if (!command || (command.type !== 'fire' && command.type !== 'salvo')) return;
        this.moving = null;
        if (this.swapped) this.swapped = false;
        const cells = command.cells ?? [{ x: command.x, y: command.y }];
        this.hint = { seq: this.view.eventSeq, cells };
        if (command.type === 'salvo') this.targets = cells.map(c => ({ ...c }));
        else this.target = { x: command.x, y: command.y };
        music.play('select');
        this.renderSeas();
        this.renderBottom();
        this.renderTurn();
    }

    // 照準が、ヒントのマスと同じか
    hintedTarget() {
        const aim = this.view.options.salvo ? this.targets : [this.target ?? []].flat();
        return !!this.hint && aim.length === this.hint.cells.length &&
            this.hint.cells.every(c => aim.some(t => t.x === c.x && t.y === c.y));
    }

    // ビューの出来事から、履歴の行を足していく（同じ出来事は1度だけ）
    collectLog(view) {
        const last = this.log.at(-1)?.seq ?? 0;
        for (const e of view.events) {
            if (e.seq <= last) continue;
            let text = null;
            if (e.type === 'start') text = `${this.nameOf(e.first)}の先攻で始まった`;
            else if (e.type === 'move') text = `${this.nameOf(e.seat)}　艦を1隻動かした`;
            else if (e.type === 'fire') text = `${this.nameOf(e.seat)}　${resultText(e)}`;
            else if (e.type === 'end') text = `${this.nameOf(e.winner)}の勝ち`;
            if (text) this.log.push({ seq: e.seq, text });
        }
    }

    renderLog() {
        $('log').innerHTML = this.log.length
            ? this.log.map(l => `<li>${escapeHtml(l.text)}</li>`).reverse().join('')
            : '<li class="empty">まだ何も起きていません</li>';
    }

    // ---- 結果・知らせ ----

    showResult() {
        const v = this.view;
        if (!v?.over || $('screen-game').hidden) return;
        const won = !v.watching && v.winner === v.seat;
        $('again').hidden = Boolean(v.watching); // 観戦者は再戦を始められない
        const mine = v.players[v.seat];
        $('result-title').textContent = won ? 'あなたの勝ち' : `${this.nameOf(v.winner)}の勝ち`;
        $('result-detail').textContent = won
            ? `${mine.shots}発で、相手の全艦を沈めました`
            : `あなたの艦隊は全滅しました（相手の艦は、あと${v.players[1 - v.seat].shipsLeft}隻）`;
        if (v.watching) $('result-detail').textContent = `${this.nameOf(v.winner)}が、${this.nameOf(1 - v.winner)}の全艦を沈めました（${v.players[v.winner].shots}発）`;
        $('result').showModal();
    }

    toast(message) {
        const t = $('toast');
        t.textContent = message;
        t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
    }
}

// まとめて撃った結果の数（撃沈させた弾も命中に数える）
function salvoSummary(shots) {
    const hit = shots.filter(e => e.result !== 'miss').length;
    return `命中${hit}・はずれ${shots.length - hit}`;
}

// 海のマスごとの結果の配列から、描く弾の一覧を作る
function shotList(cells) {
    const list = [];
    for (let c = 0; c < CELLS; c++) if (cells[c] !== NONE) list.push({ x: xOf(c), y: yOf(c), v: cells[c] });
    return list;
}
