/**
 * 画面（タイトル・対局・結果・遊び方）
 * 画面はコントローラーのビューだけを見て描き、操作は send() で送る
 * 席の並びは自分から見た位置（rel）で描く。0：自分（下）・1：下家（右）・2：対面（上）・3：上家（左）
 */

import { previewDiscard } from './game-view.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { music } from './music.js';
import { DRAW_REASONS, roundName, PLAYER_COUNT, SANMA_PLAYERS, normalizeLevel } from './game.js';
import { SEVENTEEN_PLAYERS } from './seventeen.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import { windName, kindOf, doraFromIndicator, isClear } from './tiles.js';
import { handPoints } from './scoring.js';
import { symbolsSvg, tileHtml, kindTileHtml, titleArtHtml } from './art.js';
import { pic } from './help-pictures.js';
import SeventeenUI from './seventeen-ui.js';
import * as Motion from './motion/motion.js';
import { measure, animate, dealHand, relOf } from './animator.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'mahjong.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const NAMES = ['あなた', '下家', '対面', '上家'];
const SANMA_NAMES = ['あなた', '下家', '上家'];   // 3人打ちに対面はない
const S17_NAMES = ['あなた', '相手'];
const namesFor = ({ sanma, seventeen }) => (seventeen ? S17_NAMES : sanma ? SANMA_NAMES : NAMES);
const playersFor = (settings) => namesFor(settings).map((name, i) => ({ name, isCPU: i !== 0 }));
// 17歩（2人）は、3人打ちと透ける牌を使わない
const optionsFor = ({ length, level, sanma, clear, seventeen }) => (seventeen
    ? { length, level, seventeen: true }
    : { length, level, ...(sanma ? { sanma: true } : {}), ...(clear ? { clear: true } : {}) });
const WALL_SHOWN = 10;          // 透ける牌：次にツモる牌を何枚並べるか
// 手牌の段の幅：手牌1枚の幅を1としたときの牌の幅の合計（units）と、すき間の合計（gaps、px）。鳴いた牌の大きさは style.css の .hand .melds .tile と合わせる
function handWidth(count, melds, nuki) {
    const shown = melds.reduce((sum, m) => sum + m.tiles.length, 0) + nuki;
    const side = melds.filter(m => m.type !== 'ankan').length;   // 横に倒した牌（加えた牌も倒す）
    const added = melds.filter(m => m.added !== undefined && m.added !== null).length;
    const units = count + (shown - side - added) * .78 + (side + added) * 1.06;
    return { units: Math.max(1, Math.round(units * 100) / 100), gaps: count + 4 + (shown ? 6 + 8 * (melds.length + 1) : 0) };
}

const CALL_LABELS = { pon: 'ポン', chi: 'チー', kan: 'カン', riichi: 'リーチ', ron: 'ロン', tsumo: 'ツモ', kyuushu: '九種九牌', nuki: '北' };
const NEXT_GUARD_MS = 400;
const RESULT_DELAY_MS = 1100;   // 和了の声を見せてから結果を出す
const AUTO_DISCARD_MS = 550;    // 立直のあとのツモ切り

const $ = (id) => document.getElementById(id);

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return { length: saved.length === 'south' ? 'south' : 'east', level: normalizeLevel(saved.level), calls: saved.calls !== false, sanma: saved.sanma === true, clear: saved.clear === true, seventeen: saved.seventeen === true };
    } catch {
        return { length: 'east', level: 'normal', calls: true, sanma: false, clear: false, seventeen: false };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.selected = null;     // 選んで持ち上げた牌
        this.riichiMode = false;  // 立直の宣言牌を選んでいる
        this.chiOpen = false;     // チーの組み合わせを選んでいる
        this.lastSeq = 0;
        this.revealedResult = null;
        this.timers = {};
        $('symbols').innerHTML = symbolsSvg();
        $('title-art').innerHTML = titleArtHtml();
        $('help-body').innerHTML = helpHtml();
        this.seventeen = new SeventeenUI(this, $('seventeen'));
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: '麻雀',
            game: 'mahjong',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 600,
            minPlayers: SEVENTEEN_PLAYERS,
            maxPlayers: PLAYER_COUNT,
            settings: [
                { key: 'length', label: '長さ', options: [{ value: 'east', label: '東風戦' }, { value: 'south', label: '半荘戦' }] },
                { key: 'count', label: '人数', options: [{ value: 'auto', label: '部屋の人数で決める' }, { value: '4', label: '4人打ち' }, { value: '3', label: '3人打ち' }, { value: '2', label: '17歩（2人）' }] },
                { key: 'tiles', label: '牌', options: [{ value: 'normal', label: 'ふつうの牌' }, { value: 'clear', label: '透ける牌' }] },
                cpuLevelSetting()
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.render(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        // ロビーの人数の表示と「CPU を追加」は、部屋の設定に合わせる（サーバーの maxPlayersFor と同じ）
        Object.defineProperty(this.online, 'maxPlayers', {
            get: () => {
                const settings = this.online.controller?.lobby?.settings ?? {};
                return ['2', '3'].includes(settings.count) ? Number(settings.count) : PLAYER_COUNT;
            }
        });
        this.bind();
    }

    bind() {
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
        $('length').addEventListener('click', event => {
            const button = event.target.closest('button[data-length]');
            if (!button) return;
            this.settings.length = button.dataset.length;
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('count').addEventListener('click', event => {
            const button = event.target.closest('button[data-count]');
            if (!button) return;
            this.settings.sanma = button.dataset.count === '3';
            this.settings.seventeen = button.dataset.count === '2';
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('tiles').addEventListener('click', event => {
            const button = event.target.closest('button[data-tiles]');
            if (!button) return;
            this.settings.clear = button.dataset.tiles === 'clear';
            saveSettings(this.settings);
            this.renderSetup();
        });
        $('level').addEventListener('click', event => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = button.dataset.level;
            saveSettings(this.settings);
            this.renderSetup();
        });
        guardStart($('start'), peekSavedGame, () => this.startGame(null));
        $('online-button').addEventListener('click', () => this.online.open());
        $('resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) return this.startGame(saved);
            notifyBrokenSave();
            this.renderSetup();
        });
        $('home').addEventListener('click', () => this.goHome());
        $('open-help-title').addEventListener('click', () => this.openHelp());
        $('open-help-game').addEventListener('click', () => this.openHelp());
        $('close-help').addEventListener('click', () => this.closeHelp());
        $('overlay-help').addEventListener('click', event => {
            if (event.target === $('overlay-help')) this.closeHelp();
        });
        $('toggle-calls').addEventListener('click', () => {
            this.settings.calls = !this.settings.calls;
            saveSettings(this.settings);
            this.render();
        });
        $('hand').addEventListener('click', event => {
            const tile = event.target.closest('.hand-tile');
            if (tile) this.onTile(Number(tile.dataset.id));
        });
        $('actions').addEventListener('click', event => {
            const button = event.target.closest('button[data-act]');
            if (button?.dataset.act === 'hint') return this.showHint();
            if (button?.dataset.act === 'result') {
                this.boardView = false;
                return this.render();
            }
            // 結果の窓の「もう一度」と同じ
            if (button?.dataset.act === 'again') return void (this.controller?.isOnline ? this.online.rematch() : this.playAgain());
            // 「次へ」の直後の2回目の押しで流局にしない（戻せない。キーボードは detail が 0 なので通す）
            if (button?.dataset.act === 'kyuushu' && event.detail > 0 && performance.now() < this.kyuushuGuardUntil) return;
            if (button) this.onAction(button.dataset.act, button.dataset.arg);
        });
        $('result-buttons').addEventListener('click', event => {
            const button = event.target.closest('button[data-act]');
            if (!button) return;
            if (button.dataset.act === 'next') {
                this.kyuushuGuardUntil = performance.now() + NEXT_GUARD_MS;
                this.send({ type: 'next' });
            }
            if (button.dataset.act === 'look') {
                this.boardView = true;
                this.render();
            }
            if (button.dataset.act === 'again') {
                if (this.controller?.isOnline) this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
                else this.playAgain();
            }
            if (button.dataset.act === 'home') {
                if (this.controller?.isOnline) this.online.leave();
                else this.showTitle();
            }
        });
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('screen-game').hidden = true;
        $('overlay-result').hidden = true;
        $('screen-title').hidden = false;
        this.renderSetup();
    }

    renderSetup() {
        document.querySelectorAll('#length button').forEach(button => {
            button.setAttribute('aria-checked', String(button.dataset.length === this.settings.length));
        });
        document.querySelectorAll('#count button').forEach(button => {
            const chosen = this.settings.seventeen ? '2' : this.settings.sanma ? '3' : '4';
            button.setAttribute('aria-checked', String(button.dataset.count === chosen));
        });
        document.querySelectorAll('#tiles button').forEach(button => {
            button.setAttribute('aria-checked', String((button.dataset.tiles === 'clear') === this.settings.clear));
        });
        const seventeen = this.settings.seventeen;
        $('tiles').hidden = seventeen;
        $('tiles-note').hidden = !seventeen;
        $('subtitle').textContent = seventeen ? `17歩・2人（全${this.settings.length === 'south' ? 8 : 4}局）`
            : `リーチ麻雀・${this.settings.sanma ? 3 : 4}人打ち${this.settings.clear ? '・透ける牌' : ''}`;
        document.querySelectorAll('#level button').forEach(button => {
            button.setAttribute('aria-checked', String(button.dataset.level === this.settings.level));
        });
        $('resume').hidden = !peekSavedGame();
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        Object.values(this.timers).forEach(timer => (typeof timer === 'function' ? timer() : clearTimeout(timer)));
        this.timers = {};
    }

    startGame(saved) {
        if (!saved) saveStartSettings(START_KEY, this.settings);
        if (!saved) clearSavedGame();
        const setup = saved ?? { players: playersFor(this.settings), options: optionsFor(this.settings) };
        let controller;
        try {
            controller = new LocalGameController(setup, {
                onUpdate: () => this.render(),
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                }
            });
        } catch (error) {
            // 保存が壊れていたら、新しく始める
            console.error(error);
            clearSavedGame();
            controller = new LocalGameController({ players: playersFor(this.settings), options: optionsFor(this.settings) }, { onUpdate: () => this.render(), onError: (message) => {
                    music.play('error');
                    this.toast(message);
                } });
        }
        this.beginGame(controller);
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.startGame(null);
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY), calls: chosen.calls };
        try {
            this.startGame(null);
        } finally {
            this.settings = chosen;
        }
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        this.boardView = false; // 終局の結果を閉じて、卓を見ている
        if (this.controller !== controller) this.stopGame();
        this.controller = controller;
        this.hint = null;
        this.selected = null;
        this.riichiMode = false;
        this.chiOpen = false;
        this.seventeen.reset();
        this.revealedResult = null;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        this.noYakuTold = null;
        $('screen-title').hidden = true;
        $('screen-game').hidden = false;
        this.render();
        if (this.controller.game?.commands.length === 0) dealHand();
        // コントローラーは描く前に CPU を予約するので、配る動きを描いたあとで予約し直す（配り終わってから打つ）
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    send(command) {
        if (!this.controller) return false;
        this.selected = null;
        this.riichiMode = false;
        this.chiOpen = false;
        const ok = this.controller.send(command);
        if (!ok) this.render();
        return ok;
    }

    openHelp() {
        $('overlay-help').hidden = false;
        $('help-body').scrollTop = 0;
    }

    closeHelp() {
        $('overlay-help').hidden = true;
    }

    toast(message, ms = 1800) {
        const el = $('toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.timers.toast);
        this.timers.toast = setTimeout(() => el.classList.remove('show'), ms);
    }

    // ---- ヒント ----

    hintKey(view) {
        return `${view.handNo}:${view.wallCount}:${view.options?.type}:${view.call?.tile ?? ''}`;
    }

    // おすすめの手を示す。捨てる牌は選んでおき（もう一度押すと捨てる）、リーチは宣言牌を選んでおく。ほかはボタンを光らせる
    showHint() {
        const view = this.view;
        const command = this.controller?.isOnline ? null : this.controller?.suggest();
        if (!view || !command) return;
        music.play('select');
        this.hint = { at: this.hintKey(view), command };
        if (command.type === 'discard') {
            this.riichiMode = !!command.riichi;
            this.selected = command.tile;
        }
        this.render();
    }

    markHint(view) {
        if (this.hint?.at !== this.hintKey(view)) this.hint = null;
        const c = this.hint?.command;
        if (!c) return;
        const mark = (selector) => document.querySelector(selector)?.classList.add('suggested');
        if (c.type === 'discard') mark(`#hand [data-id="${c.tile}"]`);
        else if (c.type === 'kan') mark(`#actions [data-act="kan"][data-arg="${c.kind}"]`);
        else if (c.type === 'pon') mark('#actions [data-act="pon"]');
        else mark(`#actions [data-act="${c.type}"]`);
    }

    // ---- 操作 ----

    onTile(id) {
        const view = this.view;
        const o = view?.options;
        if (!o || o.type !== 'turn') return;
        const allowed = this.riichiMode ? o.riichi : o.discards;
        if (!allowed.includes(id)) return;
        if (this.selected === id) {
            this.send({ type: 'discard', tile: id, riichi: this.riichiMode });
            return;
        }
        music.play('select');
        this.selected = id;
        this.render();
    }

    onAction(act, arg) {
        const o = this.view?.options;
        if (!o) return;
        if (act === 'tsumo') this.send({ type: 'tsumo' });
        if (act === 'riichi') {
            this.riichiMode = true;
            this.selected = o.riichi.length === 1 ? o.riichi[0] : (o.riichi.includes(this.selected) ? this.selected : null);
            this.render();
        }
        if (act === 'cancel') {
            this.riichiMode = false;
            this.chiOpen = false;
            this.render();
        }
        if (act === 'kan') this.send({ type: 'kan', kind: Number(arg) });
        if (act === 'kyuushu') this.send({ type: 'kyuushu' });
        if (act === 'nuki') this.send({ type: 'nuki' });
        if (act === 'ron') this.send({ type: 'ron' });
        if (act === 'pon') this.send({ type: 'pon', tiles: o.pon[Number(arg)] });
        if (act === 'minkan') this.send({ type: 'minkan' });
        if (act === 'pass') this.send({ type: 'pass' });
        if (act === 'chi') {
            if (o.chi.length === 1) this.send({ type: 'chi', tiles: o.chi[0] });
            else {
                this.chiOpen = true;
                this.render();
            }
        }
        if (act === 'chi-pick') this.send({ type: 'chi', tiles: o.chi[Number(arg)] });
    }

    // 立直のあとのツモ切りと、鳴きの確認をしないときの見送りは、自動で行う
    autoActions(view) {
        const o = view.options;
        clearTimeout(this.timers.auto);
        if (!o) return;
        const me = view.players[view.you];
        if (o.type === 'turn' && me.riichi > 0 && !o.tsumo && !o.nuki && o.kans.length === 0 && o.discards.length === 1) {
            const key = `${view.handNo}:${view.wallCount}:${o.discards[0]}`;
            this.timers.auto = setTimeout(() => {
                if (this.view?.options?.type === 'turn' && `${this.view.handNo}:${this.view.wallCount}:${this.view.options.discards[0]}` === key) {
                    this.send({ type: 'discard', tile: o.discards[0] });
                }
            }, AUTO_DISCARD_MS);
        }
        if (o.type === 'call' && !o.ron && !this.settings.calls) {
            this.timers.auto = setTimeout(() => {
                if (this.view?.options?.type === 'call' && !this.view.options.ron) this.send({ type: 'pass' });
            }, 0);
        }
    }

    // ---- 描画 ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(winners) {
        const controller = this.controller;
        if (!controller || controller.isOnline || this.recordedController === controller) return;
        this.recordedController = controller;
        recordResult({
            game: GAME,
            id: `${GAME}-${controller.game.options.seed}`,
            outcome: outcomeFromWinners(winners, controller.humanSeat, controller.game.players.length)
        });
    }

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        // 新しいできごとがあれば、描き直す前に位置を測り、描いたあとで動かす
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        $('screen-game').classList.toggle('s17', !!view.seventeen);
        $('seventeen').hidden = !view.seventeen;
        if (view.seventeen) return this.renderSeventeen(view, fresh);
        const before = fresh.length ? measure() : null;
        this.view = view;
        const o = view.options;
        if (!o || o.type !== 'turn') { this.selected = null; this.riichiMode = false; }
        if (!o || o.type !== 'call') this.chiOpen = false;
        if (o?.type === 'turn' && this.selected !== null && !o.discards.includes(this.selected) && !o.riichi.includes(this.selected)) this.selected = null;
        $('toggle-calls').setAttribute('aria-pressed', String(this.settings.calls));
        this.renderTable(view);
        this.renderPanels(view);
        this.renderMine(view);
        this.renderHand(view);
        this.renderActions(view);
        this.tellNoYaku(view, fresh);
        this.renderBubbles(view);
        animate(before, view, fresh);
        this.renderResult(view);
        if (view.phase === 'end' && view.final) this.recordLocalResult(view.final.filter(f => f.rank === 1).map(f => f.seat)); // 東風・半荘の終了時、1位の席が勝ち
        this.autoActions(view);
    }

    renderSeventeen(view, fresh) {
        this.view = view;
        if (view.events.length) this.lastSeq = Math.max(this.lastSeq, view.events.at(-1).seq);
        if (view.phase !== 'end') this.boardView = false;
        this.seventeen.render(view, fresh);
        if (view.phase === 'end' && view.final) this.recordLocalResult(view.final.filter(f => f.rank === 1).map(f => f.seat));
    }

    // 当たり牌が出たのに役がなくて和了れないときは、局に1回だけ理由を知らせる
    tellNoYaku(view, fresh) {
        const key = view.handNo;
        if (this.noYakuTold === key || !view.me) return;
        const me = view.players[view.you];
        const o = view.options;
        // noYaku は、古いサーバーのビューにはない
        const noYaku = view.me.noYaku ?? [];
        const ron = noYaku.length && !(o?.type === 'call' && o.ron)
            && !me.discards.some(d => view.me.waits.includes(kindOf(d.tile)))
            && fresh.some(e => e.type === 'discard' && e.seat !== view.you && noYaku.includes(kindOf(e.tile)));
        const tsumo = o?.type === 'turn' && !o.tsumo && me.drawn !== null && view.drew && fresh.some(e => e.type === 'draw' && e.seat === view.you)
            && previewDiscard(view, me.drawn).waits.some(w => w.kind === kindOf(me.drawn));
        if (!ron && !tsumo) return;
        this.noYakuTold = key;
        this.toast(ron ? '役がないのでロンできません（ツモかリーチなら和了れます）' : '役がないので和了れません', 3600);
    }

    rel(view, seat) {
        return relOf(view, seat);
    }

    renderTable(view) {
        const target = view.call && view.options?.type === 'call' ? view.call : null;
        // 3人打ちは、対面の欄を空ける
        if (view.players.length === SANMA_PLAYERS) {
            document.querySelector('.pond[data-rel="2"]').innerHTML = '';
            document.querySelector('.seat-wind[data-rel="2"]').textContent = '';
        }
        document.querySelector('.seat-wind[data-rel="2"]').hidden = view.players.length === SANMA_PLAYERS;
        document.querySelector('.panel[data-rel="2"]').hidden = view.players.length === SANMA_PLAYERS;
        view.players.forEach(p => {
            const rel = this.rel(view, p.id);
            const rows = [];
            p.discards.forEach((d, i) => {
                const row = Math.floor(i / 6);
                rows[row] = rows[row] ?? [];
                const cls = [
                    d.called ? 'called' : '',
                    view.lastDiscard?.seat === p.id && i === p.discards.length - 1 && !d.called ? (target ? 'target' : 'last') : ''
                ].filter(Boolean).join(' ');
                rows[row].push(tileHtml(d.tile, { size: 'sm', side: d.riichi, cls }));
            });
            document.querySelector(`.pond[data-rel="${rel}"]`).innerHTML = rows.map(r => `<div class="pond-row">${r.join('')}</div>`).join('');
            const wind = document.querySelector(`.seat-wind[data-rel="${rel}"]`);
            wind.textContent = windName(p.seatWind);
            wind.classList.toggle('dealer', p.id === view.dealer);
            wind.classList.toggle('active', view.turn === p.id);
        });
        $('round-name').textContent = roundName(view.round);
        $('round-sub').textContent = `${view.round.honba}本場・供託${view.round.kyotaku}`;
        $('dora').innerHTML = view.doraIndicators.map(id => tileHtml(id, { size: 'xs' })).join('');
        $('wall-count').textContent = `残り ${view.wallCount}`;
    }

    whoHtml(view, p) {
        const dealer = p.id === view.dealer ? ' dealer' : '';
        const stick = p.riichi > 0 || p.riichiPending ? '<span class="riichi-stick" title="リーチ"></span>' : '';
        return `<div class="who"><span class="wind${dealer}">${windName(p.seatWind)}</span>`
            + `<span class="name">${escapeHtml(p.name)}</span>${stick}<span class="score">${p.score.toLocaleString()}</span></div>`;
    }

    meldsHtml(meld, owner, size) {
        const rel = relOf(this.view, meld.from, owner); // 1：下家から（右に倒す）・2：対面から（中央）・3：上家から（左）
        if (meld.type === 'ankan') {
            return `<span class="meld">${meld.tiles.map((id, i) => tileHtml(i === 0 || i === 3 ? null : id, { size })).join('')}</span>`;
        }
        const rest = meld.tiles.filter(id => id !== meld.called && id !== meld.added);
        const called = [tileHtml(meld.called, { size, side: true })];
        if (meld.added !== undefined && meld.added !== null) called.push(tileHtml(meld.added, { size, side: true }));
        const plain = rest.map(id => tileHtml(id, { size }));
        const at = rel === 3 ? 0 : rel === 2 ? 1 : plain.length;
        plain.splice(at, 0, ...called);
        return `<span class="meld">${plain.join('')}</span>`;
    }

    // 抜いた北（3人打ち）は、鳴きの並びに置く
    nukiHtml(player, size) {
        if (!player.nuki?.length) return '';
        return `<span class="meld nuki" title="抜きドラ">${player.nuki.map(id => tileHtml(id, { size })).join('')}</span>`;
    }

    renderPanels(view) {
        view.players.forEach(p => {
            if (p.id === view.you) return;
            const el = document.querySelector(`.panel[data-rel="${this.rel(view, p.id)}"]`);
            el.classList.toggle('active', view.turn === p.id);
            el.innerHTML = this.whoHtml(view, p)
                + this.clearHandHtml(p)
                + `<div class="melds">${p.melds.map(m => this.meldsHtml(m, p.id, 'xs')).join('')}${this.nukiHtml(p, 'xs')}</div>`;
        });
    }

    // 透ける牌：ほかの人の手。透けない牌は伏せて、右にまとめる
    clearHandHtml(player) {
        if (!player.clearHand) return '';
        const hidden = Math.max(0, player.handCount - player.clearHand.length);
        const tiles = [...player.clearHand, ...Array(hidden).fill(null)];
        return `<div class="clear-hand" aria-label="手牌（伏せた牌 ${hidden}枚）">${tiles.map(id => tileHtml(id, { size: 'xs' })).join('')}</div>`;
    }

    // 透ける牌：次にツモる順の山
    clearWallHtml(view) {
        if (!view.clearWall?.length) return '';
        return `<div class="clear-wall"><span class="label">山（左から）</span>${view.clearWall.slice(0, WALL_SHOWN).map(id => tileHtml(id, { size: 'xs' })).join('')}</div>`;
    }

    renderMine(view) {
        const me = view.players[view.you];
        const el = $('mine');
        el.classList.toggle('active', view.turn === me.id);
        const wait = (kind, note, cls = '') => `<span class="wait">${kindTileHtml(kind, { size: 'xs' })}<small class="${cls}">${note}</small></span>`;
        const line = (label, items, furiten) => `<div class="waits"><span class="label">${label}</span>${items.join('')}`
            + `${furiten ? '<span class="furiten">フリテン</span>' : ''}</div>`;
        let waits = '';
        if (view.options?.type === 'turn' && this.selected !== null) {
            // 切る牌（リーチの宣言牌）を選んでいる間は、切ったあとの待ちと、見えていない枚数を出す
            const next = previewDiscard(view, this.selected);
            if (next.waits.length) waits = line('切ると待ち', next.waits.map(w => wait(w.kind, `${w.left}枚`)), next.furiten);
        } else if (view.me?.waits.length) {
            const noYaku = new Set(view.me.noYaku ?? []);
            waits = line('待ち', view.me.waits.map(k => wait(k, noYaku.has(k) ? '役なし' : '', 'no-yaku')), view.me.furiten);
        }
        el.innerHTML = this.whoHtml(view, me) + waits + this.clearWallHtml(view);
    }

    renderHand(view) {
        const me = view.players[view.you];
        const o = view.options;
        const myTurn = o?.type === 'turn';
        const allowed = myTurn ? (this.riichiMode ? o.riichi : o.discards) : [];
        let tiles = [...(me.hand ?? [])];
        let drawn = null;
        if (myTurn && view.drew && me.drawn !== null && tiles.includes(me.drawn)) {
            tiles.splice(tiles.indexOf(me.drawn), 1);
            drawn = me.drawn;
        }
        const dora = new Set(view.doraIndicators.map(id => doraFromIndicator(kindOf(id), view.sanma)));
        const tile = (id, extra = '') => {
            const cls = ['hand-tile', extra];
            if (dora.has(kindOf(id))) cls.push('dora');
            if (myTurn && !allowed.includes(id)) cls.push('disabled');
            if (this.selected === id) cls.push('selected');
            if (view.clear && !isClear(id)) cls.push('opaque');
            return tileHtml(id, { size: 'lg', cls: cls.filter(Boolean).join(' '), attrs: `data-id="${id}"` });
        };
        const hand = tiles.map(id => tile(id)).join('') + (drawn !== null ? tile(drawn, 'drawn') : '');
        const melds = me.melds.length || me.nuki?.length
            ? `<div class="melds">${me.melds.map(m => this.meldsHtml(m, me.id, 'md')).join('')}${this.nukiHtml(me, 'md')}</div>` : '';
        $('hand').innerHTML = `<div class="hand-tiles">${hand}</div>${melds}`;
        const { units, gaps } = handWidth(tiles.length + (drawn !== null ? 1 : 0), me.melds, me.nuki?.length ?? 0);
        $('hand').style.setProperty('--units', units);
        $('hand').style.setProperty('--gaps', gaps);
        $('hand').classList.toggle('my-turn', myTurn);
    }

    renderActions(view) {
        const o = view.options;
        const el = $('actions');
        // 終局のあと：結果を閉じたあとも開き直せるように、「結果」と「もう一度」を出す
        if (view.phase === 'end') {
            el.innerHTML = `<button class="act skip" data-act="result">結果</button>${this.controller?.lobby?.spectator ? '' : '<button class="act" data-act="again" data-result-guard>もう一度</button>'}`;
            return;
        }
        if (!o || o.type === 'next') {
            el.innerHTML = '';
            return;
        }
        const button = (act, label, cls = '', arg = '') =>
            `<button class="act ${cls}" data-act="${act}"${arg !== '' ? ` data-arg="${arg}"` : ''}>${label}</button>`;
        const rows = [];
        let prompt = '';
        if (o.type === 'turn') {
            if (this.riichiMode) {
                prompt = '<div class="prompt">リーチの宣言牌を選択</div>';
                rows.push(button('cancel', 'キャンセル', 'skip'));
            } else {
                if (o.tsumo) rows.push(button('tsumo', 'ツモ', 'win'));
                if (o.riichi.length) rows.push(button('riichi', 'リーチ', 'riichi'));
                o.kans.forEach(k => rows.push(button('kan', `カン${kindTileHtml(k, {})}`, '', k)));
                if (o.nuki) rows.push(button('nuki', `抜き${kindTileHtml(30, {})}`));
                if (o.kyuushu) rows.push(button('kyuushu', '九種九牌', 'skip'));
            }
        } else if (o.type === 'call') {
            const from = view.players[view.call.from];
            prompt = `<div class="prompt">${escapeHtml(from.name)}の${view.call.kind === 'chankan' ? '加槓' : '打牌'}${tileHtml(view.call.tile, { size: 'sm' })}</div>`;
            if (this.chiOpen) {
                o.chi.forEach((pair, i) => rows.push(button('chi-pick', pair.map(id => tileHtml(id, {})).join(''), '', i)));
                rows.push(button('cancel', '戻る', 'skip'));
            } else {
                if (o.ron) rows.push(button('ron', 'ロン', 'win'));
                o.pon.forEach((pair, i) => rows.push(button('pon', o.pon.length > 1 ? `ポン${pair.map(id => tileHtml(id, {})).join('')}` : 'ポン', '', i)));
                if (o.chi.length) rows.push(button('chi', 'チー'));
                if (o.minkan) rows.push(button('minkan', 'カン'));
                rows.push(button('pass', 'スキップ', 'skip'));
            }
        }
        // 打牌と鳴きの場面には、ヒントのボタンを出す
        // ヒントはローカル対戦だけ
        if (!this.chiOpen && !this.riichiMode && !this.controller?.isOnline) rows.unshift('<button type="button" id="hint" class="act hint-button" data-act="hint" aria-label="ヒント" title="おすすめの手"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/></svg></button>');
        el.innerHTML = rows.length ? `${prompt}<div class="action-row">${rows.join('')}</div>` : '';
        this.markHint(view);
    }

    renderBubbles(view) {
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        if (view.events.length) this.lastSeq = Math.max(this.lastSeq, view.events.at(-1).seq);
        this.playSound(view, fresh);
        fresh.filter(e => e.type === 'call').forEach(e => {
            const el = document.createElement('div');
            el.className = `bubble${e.call === 'ron' || e.call === 'tsumo' ? ' win' : ''}`;
            el.dataset.rel = this.rel(view, e.seat);
            el.textContent = CALL_LABELS[e.call] ?? '';
            $('bubbles').appendChild(el);
            setTimeout(() => el.remove(), 1400);
        });
    }

    // 1つの更新に1つの音。自分は捨てる・鳴く・引く、局の終わりは点の増減、相手の鳴き・自分が鳴ける場面は notify
    // 相手が捨てるたびには鳴らさない（何度も続くので）
    playSound(view, fresh) {
        if (!fresh.length) return;
        if (fresh.some(e => e.type === 'end')) {
            const mine = view.final?.find(f => f.seat === view.you);
            return music.play(mine?.rank === 1 ? 'win' : 'lose');
        }
        if (fresh.some(e => e.type === 'result')) {
            const delta = view.result?.deltas?.[view.you] ?? 0;
            return music.play(delta > 0 ? 'gain' : delta < 0 ? 'pay' : 'notify');
        }
        const calls = fresh.filter(e => e.type === 'call');
        if (calls.some(e => e.seat === view.you && !['riichi', 'kyuushu'].includes(e.call))) return music.play('capture');
        if (fresh.some(e => e.type === 'discard' && e.seat === view.you)) return music.play('place');
        if (calls.length > 0 || view.options?.type === 'call') return music.play('notify');
        if (fresh.some(e => e.type === 'draw' && e.seat === view.you)) music.play('draw');
    }

    renderResult(view) {
        const overlay = $('overlay-result');
        if (view.phase !== 'end') this.boardView = false;
        if (view.phase === 'end') {
            overlay.hidden = Boolean(this.boardView); // 盤を見ている間は隠す
            $('result-body').innerHTML = this.finalHtml(view);
            $('result-buttons').innerHTML = '<button class="btn primary" data-act="again" data-result-guard>もう一度</button><button class="btn secondary" data-act="look">盤を見る</button><button class="btn secondary" data-act="home">ホーム</button>';
            return;
        }
        // オンラインは、「次へ」を押したあとも、全員が押すまで結果を出しておく
        const waiting = this.controller.isOnline && view.options?.type !== 'next';
        if (view.phase !== 'result' || (view.options?.type !== 'next' && !waiting)) {
            overlay.hidden = true;
            return;
        }
        // 和了や流局の声を少し見せてから出す
        const key = `${view.handNo}`;
        if (this.revealedResult !== key) {
            overlay.hidden = true;
            if (!this.timers.reveal) {
                // 動き終わってから結果を出す
                this.timers.reveal = Motion.afterIdle(() => {
                    this.timers.reveal = null;
                    this.revealedResult = key;
                    this.render();
                }, RESULT_DELAY_MS);
            }
            return;
        }
        overlay.hidden = false;
        const body = $('result-body');
        const html = this.resultHtml(view);
        if (body.dataset.key !== key) {
            body.innerHTML = html;
            body.dataset.key = key;
            body.scrollTop = 0;
        }
        const names = view.waiting.map(seat => escapeHtml(view.players[seat].name)).join('・');
        $('result-buttons').innerHTML = waiting
            ? `<button class="btn primary" disabled>${names ? `${names}を待っています` : '次の局へ進みます'}</button>`
            : '<button class="btn primary" data-act="next">次へ</button>';
    }

    resultHtml(view) {
        const r = view.result;
        const name = (seat) => escapeHtml(view.players[seat].name);
        let html = '';
        if (r.type === 'win') {
            html += r.wins.map(w => {
                const hand = [...w.hand];
                hand.splice(hand.indexOf(w.tile), 1);
                const melds = w.melds.map(m => this.meldsHtml(m, w.seat, 'md')).join('');
                const how = w.tsumo ? 'ツモ' : 'ロン';
                const from = w.tsumo ? '' : `<span class="muted">${name(w.from)}から</span>`;
                const yaku = w.yaku.map(y => `<li><span>${escapeHtml(y.name)}</span><span class="han">${w.yakuman ? (y.han >= 26 ? 'ダブル役満' : '役満') : `${y.han}翻`}</span></li>`).join('');
                const pay = w.tsumo
                    ? (w.seat === r.dealer ? `${w.pay.child.toLocaleString()}オール` : `${w.pay.child.toLocaleString()}・${w.pay.dealer.toLocaleString()}`)
                    : '';
                const detail = w.yakuman ? '' : `${w.fu}符${w.han}翻 `;
                return `<div class="win-block">
                    <div class="result-title"><span class="big">${how}</span><span class="who">${name(w.seat)}</span>${from}</div>
                    <div class="result-hand">${hand.map(id => tileHtml(id, { size: 'md' })).join('')}${melds ? `<span class="melds">${melds}</span>` : ''}${tileHtml(w.tile, { size: 'md', cls: 'win-tile' })}</div>
                    <ul class="yaku-list">${yaku}</ul>
                    <div class="points">${w.limit ? `<span class="limit">${w.limit}</span>` : ''}${detail}${w.points.toLocaleString()}点${pay ? `（${pay}）` : ''}</div>
                </div>`;
            }).join('');
            html += `<div class="result-dora">ドラ${r.doraIndicators.map(id => tileHtml(id, { size: 'sm' })).join('')}`
                + (r.uraIndicators.length ? `<span class="gap"></span>裏ドラ${r.uraIndicators.map(id => tileHtml(id, { size: 'sm' })).join('')}` : '')
                + '</div>';
        } else {
            html += `<div class="result-title"><span class="big">${DRAW_REASONS[r.reason]}</span></div>`;
            if (r.reason === 'exhaust') {
                const rows = view.players.map(p => (r.hands[p.id]
                    ? `<div class="row"><span class="name">${name(p.id)}</span>${r.hands[p.id].map(id => tileHtml(id, { size: 'sm' })).join('')}</div>`
                    : '')).join('');
                html += `<div class="tenpai-hands">${rows || '<div class="row">全員ノーテン</div>'}</div>`;
            }
        }
        html += this.scoreTableHtml(view, r.deltas);
        return html;
    }

    scoreTableHtml(view, deltas) {
        const rows = view.players.map((_, i) => {
            const p = view.players[(view.you + i) % view.players.length];
            const d = deltas[p.id];
            const delta = d ? `<span class="${d > 0 ? 'plus' : 'minus'}">${d > 0 ? '+' : ''}${d.toLocaleString()}</span>` : '';
            return `<tr><td>${windName(p.seatWind)}</td><td>${escapeHtml(p.name)}</td><td class="num">${p.score.toLocaleString()}</td><td class="num">${delta}</td></tr>`;
        }).join('');
        return `<table class="score-table">${rows}</table>`;
    }

    finalHtml(view) {
        const rows = view.final.map(f => {
            const p = view.players[f.seat];
            return `<tr><td class="rank">${f.rank}位</td><td>${escapeHtml(p.name)}</td><td class="num">${f.score.toLocaleString()}</td></tr>`;
        }).join('');
        const mine = view.final.find(f => f.seat === view.you);
        return `<div class="result-title"><span class="big">終局</span><span class="who">${mine.rank}位</span></div>`
            + `<table class="score-table">${rows}</table>`;
    }
}

// ---- 遊び方 ----

function helpHtml() {
    const yaku = [
        ['1翻', '立直・一発・門前清自摸和・平和・断幺九・一盃口・役牌（三元牌・自風・場風）・海底摸月・河底撈魚・嶺上開花・槍槓'],
        ['2翻', 'ダブル立直・七対子・三色同順※・一気通貫※・混全帯幺九※・対々和・三暗刻・三色同刻・三槓子・小三元・混老頭'],
        ['3翻', '二盃口・純全帯幺九※・混一色※'],
        ['6翻', '清一色※'],
        ['役満', '国士無双・四暗刻・大三元・小四喜・大四喜・字一色・緑一色・清老頭・九蓮宝燈・四槓子・天和・地和']
    ];
    const points = [[1, 30], [2, 30], [3, 30], [4, 30], [5, 0]].map(([han, fu]) => {
        const child = handPoints(han, fu || 30).ron;
        const dealer = handPoints(han, fu || 30, { dealer: true }).ron;
        return `<tr><td>${han === 5 ? '満貫（5翻）' : `${han}翻30符`}</td><td>${child.toLocaleString()}</td><td>${dealer.toLocaleString()}</td></tr>`;
    }).join('');
    return `
        <h2>遊び方</h2>
        <h3>目的</h3>
        <p>4人で点数を取り合い、終局のときに一番点数が多い人の勝ちです。25,000点から始めます（3人打ちは下の「3人打ち」）。</p>
        <p>手牌13枚に1枚を足して、<strong>4つの面子と1つの雀頭</strong>（または七対子・国士無双）を作ると和了（あがり）です。和了には1つ以上の<strong>役</strong>が要ります。</p>
        ${pic('shape')}
        <h3>手番</h3>
        <ul>
            <li>山から1枚ツモり、1枚捨てます。牌を1回タップで選び、もう1回で捨てます</li>
        </ul>
        ${pic('turn')}
        <ul>
            <li>和了れる牌をツモったら「ツモ」、ほかの人の捨て牌なら「ロン」</li>
        </ul>
        ${pic('wait')}
        <ul>
            <li>門前（鳴いていない）でテンパイしたら「リーチ」できます（1,000点を供託）。そのあとは手を変えられません</li>
        </ul>
        ${pic('riichi')}
        <ul>
            <li>ほかの人の捨て牌で、ポン（同じ牌3枚）・チー（上家からだけ、3枚の連番）・カン（同じ牌4枚）ができます。鳴きの確認は、左上の吹き出しのボタンで切れます</li>
            <li>ポン・チーの直後は、鳴いた牌と同じ牌や、チーの反対側の筋の牌は捨てられません（喰い替えなし）</li>
        </ul>
        ${pic('pon')}
        ${pic('chi')}
        <h3>フリテン</h3>
        <p>待ちの牌を自分で捨てていると、ロンできません（ツモはできます）。ロンできる牌を見送ると、次に自分が捨てるまでロンできません。リーチのあとに見送ると、その局はずっとロンできません。</p>
        <h3>役</h3>
        <table class="help-table">${yaku.map(([han, list]) => `<tr><th>${han}</th><td>${list}</td></tr>`).join('')}</table>
        <p>※は鳴くと1翻下がります（清一色は5翻、ほかは1翻少なく）。ドラ・赤ドラ・裏ドラは役ではなく、役があるときに1枚1翻を足します。</p>
        <p>よく出る役の例です。</p>
        ${pic('tanyao')}
        ${pic('yakuhai')}
        <p>流し満貫・人和・責任払い（包）・ダブル役満はありません。</p>
        <h3>ドラ</h3>
        <p>卓の中央に表で見えている牌が<strong>ドラ表示牌</strong>で、その<strong>次の牌がドラ</strong>です。手牌のドラには、右上に小さな印が付きます。</p>
        ${pic('dora')}
        <h3>点数</h3>
        <p>点数は翻と符で決まります。和了の画面に、符と翻、点数を出します。</p>
        <table class="help-table"><tr><th></th><th>子のロン</th><th>親のロン</th></tr>${points}</table>
        <p>跳満（6・7翻）12,000、倍満（8〜10翻）16,000、三倍満（11・12翻）24,000、役満 32,000（親は1.5倍）。13翻以上は数え役満。</p>
        <h3>局の進み方</h3>
        <ul>
            <li>親が和了するか、流局で親がテンパイなら連荘（本場が1つ増えます）</li>
            <li>山がなくなったら流局。テンパイの人が、ノーテンの人から合わせて3,000点を受け取ります</li>
            <li>東風戦は東4局、半荘戦は南4局まで。そのとき30,000点以上の人がいなければ、次の風に延長します。延長中は、だれかが30,000点に届いたら終わりです</li>
            <li>最後の局で親が和了かテンパイで、30,000点以上の単独トップなら、そこで終わりです</li>
            <li>九種九牌・四風連打・四家立直・四槓散了・三家和は、途中で流局します（親はそのままで、本場が1つ増えます）</li>
            <li>2人が同時にロンする「ダブロン」はあります。順位は点数の順で、同じ点なら起家に近い人が上です</li>
            <li>だれかの点数が0点未満になったら、その局で終わりです</li>
        </ul>
        <h3 data-tab="ほかの遊び方">ほかの遊び方</h3>
        <h4>3人打ち</h4>
        <p>タイトルで「3人」を選ぶ（オンラインは部屋に3人そろえる）と、3人で打ちます。4人打ちと違うところは次のとおりです。</p>
        <ul>
            <li><strong>萬子の2〜8を使いません</strong>（108枚）。赤ドラは 5筒・5索の2枚です。表示牌が 1萬なら、ドラは 9萬です</li>
            <li><strong>北は抜きドラ</strong>です。自分の番に「抜き」を押すと脇に置き、代わりに1枚ツモります。抜いた北は1枚1翻（役ではありません）。抜いたあとのツモは嶺上開花になりません。抜くと、一発・ダブル立直・九種九牌は消えます。北は手牌に残して使ってもかまいません</li>
            <li><strong>チーはできません</strong></li>
            <li>35,000点で始め、東風戦は東3局、半荘戦は南3局まで。延長の基準は40,000点です</li>
            <li>ツモは、ほかの2人が4人打ちと同じ額を払います（1人分は減ったままです）。1本場はロン300点、ツモは1人100点です</li>
            <li>流局のテンパイ料は、合わせて2,000点です。四風連打と四家立直の流局はありません</li>
        </ul>
        <h4>17歩（2人）</h4>
        <p>タイトルで「17歩（2人）」を選ぶと、ツモのない2人の勝負になります。</p>
        <ul>
            <li>34枚ずつ配られます。自分の34枚から13枚を選んで、テンパイを作ります。テンパイしていないと決められません</li>
            <li>2人が決めたら、親から交互に、残り21枚から1枚ずつ捨てます（捨て牌は2回タップ）。1人17枚まで</li>
            <li>相手の当たり牌が出て、<strong>満貫以上</strong>なら自動でロンします。2人ともリーチをした扱いで、一発・河底・ドラ・裏ドラも数えます</li>
            <li>自分の捨て牌に待ちがあるとフリテンで、ロンできません。満貫に届かない当たり牌は流れます</li>
            <li>どちらも17枚捨てたら流局です（点の移動はありません）。東風戦は全4局、半荘戦は全8局で、点が0未満になった局で終わりです</li>
        </ul>
        <h4>透ける牌</h4>
        <p>タイトルかオンラインの部屋で<strong>透ける牌</strong>を選ぶと、同じ牌の4枚のうち3枚が透けて見える麻雀になります。役と点の計算は、ふつうの麻雀と同じです。</p>
        <ul>
            <li>ほかの人の手牌は、透ける牌の中身が欄に出ます。透けない牌は伏せた形で、何枚あるかだけが分かります</li>
            <li>山は、次にツモる順に10枚が出ます。カンや北抜きで、山の反対の端は1枚ずつ減ります。王牌は見えません</li>
            <li>自分の手のうち、相手に見えない牌は、色を変えて示します</li>
            <li>透けない牌は各種類に1枚です。表に出た種類の牌は、もう伏せた牌の中にはありません</li>
        </ul>
    `;
}
