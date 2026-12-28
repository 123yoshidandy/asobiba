/**
 * 画面（タイトル・ゲーム・結果・記録・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 上にほかの人（名前・持っているサイコロの数・最後の宣言）、真ん中に今の宣言と、このラウンドの宣言の流れ、
 * 下に自分のサイコロ（自分だけに見える）と、宣言・疑うの操作
 * - 宣言は、目のボタン（1〜6）と −／＋ の個数で選び、「宣言する」を押す。前の宣言より小さければ、個数を自動で1つ上げる
 * - 「ぴったり」を使う対戦では、「ウソだ！」の下に「ぴったり」のボタンを出す
 * - 「ウソだ！」を押す（CPU が疑う）と、reveal.js の場面で、全員のカップを開けて数え、負けた人がサイコロを1個失う
 *   その間は CPU を止め、場面を閉じたら続ける
 */

import { FACES, MIN_PLAYERS, MAX_PLAYERS, bidRank, counts } from './game.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import { normalizeLevel } from './cpu-player.js';
import { dieHtml, cupHtml, PLAYER_COLORS } from './art.js';
import { playReveal } from './reveal.js';
import { renderHelpPictures as renderHelpScenes } from './help-pictures.js';
import { music } from './music.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'liars-dice.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const RESULT_DELAY_MS = 600;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const reducedMotion = () => !Motion.enabled(); // 動きを減らす設定
const ACTION_GUARD_MS = 500; // 開ける場面を閉じた直後は、操作の欄を受けない

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        const counts = [2, 3, 4, 5];
        return { count: counts.includes(saved.count) ? saved.count : 4, level: normalizeLevel(saved.level), wild: saved.wild === 'off' ? 'off' : 'on', spot: saved.spot === 'on' ? 'on' : 'off' };
    } catch {
        return { count: 4, level: 'normal', wild: 'on', spot: 'off' };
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
        this.lastSeq = 0;
        this.pick = null;        // 選んでいる宣言 { count, face }
        this.revealPlay = null;  // 開ける場面の再生
        this.revealQueue = [];   // 場面を開いている間に届いた開示（閉じたあと順に出す）
        this.lastReveal = null;  // この対局で最後に開いた場面の出来事（結果と盤の中央に残す）
        this.countTouched = false; // 個数を −／＋ で自分で変えたか
        this.actionGuardUntil = 0; // これより前の click は、操作の欄で受けない
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ライアーズダイス',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [{ key: 'wild', label: '1の目', options: [{ value: 'on', label: 'ワイルド' }, { value: 'off', label: 'そのまま' }] }, { key: 'spot', label: 'ぴったり', options: [{ value: 'off', label: 'なし' }, { value: 'on', label: 'あり' }] }, cpuLevelSetting()],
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
        this.bindStatic();
        $('#title-art').innerHTML = `${dieHtml(5, { cls: 't0' })}${dieHtml(1, { cls: 't1' })}${dieHtml(6, { cls: 't2' })}${dieHtml(3, { cls: 't3' })}${cupHtml('#c0392b', { cls: 't4' })}`;
        $('#help-dice').innerHTML = [1, 3, 6].map(f => dieHtml(f)).join('');
        renderHelpScenes($('#help'));
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('#online-button').hidden = !this.online.available;
        this.renderSettings();
    }

    startGame(setup) {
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
            // 保存が壊れていたら消して、タイトルに戻る
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        else document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.closeReveal();
        this.resultTimer?.();
        this.resultTimer = null;
        this.controller = controller;
        this.hintCommand = null;
        this.lastReveal = null;
        this.countTouched = false;
        this.actionGuardUntil = 0;
        // ヒントはローカル対戦だけ
        document.querySelectorAll('#hint').forEach(el => { el.hidden = Boolean(controller.isOnline); });
        this.view = null;
        this.pick = null;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        this.rollDice(false);
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, this.settings.count - 1).map(name => ({ name, isCPU: true }))];
        this.startGame({ players, options: { wild: this.settings.wild === 'on', spot: this.settings.spot === 'on' }, level: this.settings.level });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (!loadStartSettings(START_KEY)) return this.newGame();
        const chosen = this.settings;
        this.settings = { ...chosen, ...loadSettings(START_KEY) };
        try {
            this.newGame();
        } finally {
            this.settings = chosen;
        }
    }

    stopGame() {
        this.controller?.stop();
        this.closeReveal(true);
        this.resultTimer?.();
        this.resultTimer = null;
        this.controller = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
    }

    send(command) {
        // 受け付けられたら、コントローラーが描き直す
        this.hintCommand = null;
        const ok = this.controller?.send(command);
        if (!ok) this.render();
        return ok;
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (selector, attr, key, parse = (v) => v) => {
            $(selector).addEventListener('click', (event) => {
                const button = event.target.closest(`button[${attr}]`);
                if (!button) return;
                this.settings[key] = parse(button.getAttribute(attr));
                saveSettings(this.settings);
                this.renderSettings();
            });
        };
        choose('#player-count', 'data-count', 'count', Number);
        choose('#level', 'data-level', 'level');
        choose('#wild', 'data-wild', 'wild');
        choose('#spot', 'data-spot', 'spot');
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startGame(saved);
            else {
                notifyBrokenSave();
                this.showTitle();
            }
        });
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            document.querySelectorAll('dialog[open]').forEach(d => d.close());
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        // 結果の窓は、閉じても（盤を見る・Esc・戻る）、操作の欄から開き直せる
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            const view = this.view;
            if ($('#result').open || !view || view.phase !== 'end') return;
            this.lookedAt = this.controller;
            this.renderEndActions();
        });
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            if (act === 'again') $('#again').click();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        // 遊び方・記録を開いている間は、CPU を止める
        $('#open-help-game').addEventListener('click', () => {
            this.controller?.pause();
            $('#help').showModal();
        });
        $('#open-log').addEventListener('click', () => {
            this.controller?.pause();
            $('#log-list').innerHTML = (this.view?.logs ?? []).map(text => `<li>${escapeHtml(text)}</li>`).join('');
            $('#log').showModal();
            requestAnimationFrame(() => { $('#log-list').scrollTop = $('#log-list').scrollHeight; });
        });
        $('#help').addEventListener('close', () => this.resumeCpu());
        $('#log').addEventListener('close', () => this.resumeCpu());

        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            // 場面を閉じた直後の、指やマウスの click は受けない（二度押し）。キーボード（detail が 0）は通す
            if (!button || (event.detail > 0 && performance.now() < this.actionGuardUntil)) return;
            this.act(button.dataset.act, button.dataset);
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSettings() {
        const mark = (selector, attr, value) => document.querySelectorAll(`${selector} button`).forEach(b => b.setAttribute('aria-checked', String(b.getAttribute(attr) === String(value))));
        mark('#player-count', 'data-count', this.settings.count);
        mark('#level', 'data-level', this.settings.level);
        mark('#wild', 'data-wild', this.settings.wild);
        mark('#spot', 'data-spot', this.settings.spot);
    }

    // 開ける場面・遊び方・記録を開いている間は CPU を止めておき、あとで再開する
    resumeCpu() {
        if ($('#help').open || $('#log').open || this.revealPlay) return;
        this.controller?.resume();
    }

    // ---- 操作 ----

    myTurn() {
        const view = this.view;
        return Boolean(view) && view.phase !== 'end' && view.current === view.seat;
    }

    isValid(pick) {
        const view = this.view;
        if (!pick || !Number.isInteger(pick.count) || !Number.isInteger(pick.face)) return false;
        if (pick.face < 1 || pick.face > FACES || pick.count < 1 || pick.count > view.total) return false;
        return !view.bid || bidRank(pick) > bidRank(view.bid);
    }

    // 最初に選んでおく宣言：最初の人は、いちばん多く持っている目。ほかは、同じ目で1個上げる（上げられなければ、通るいちばん小さい宣言）
    defaultPick() {
        const view = this.view;
        if (!view.bid) {
            const mine = Array.from({ length: FACES }, (_, i) => ({ face: i + 1, n: view.myDice.filter(d => counts(d, i + 1, view.wild)).length }));
            mine.sort((a, b) => b.n - a.n || b.face - a.face);
            return { count: Math.max(1, mine[0].n), face: mine[0].face };
        }
        const same = { count: view.bid.count + 1, face: view.bid.face };
        if (this.isValid(same)) return same;
        for (let count = view.bid.count; count <= view.total; count++) {
            for (let face = 1; face <= FACES; face++) if (this.isValid({ count, face })) return { count, face };
        }
        return { count: view.bid.count, face: view.bid.face };
    }

    // ---- ヒント ----

    // おすすめの手を、宣言の選択と印で知らせる（画面だけ。記録には入れず、自分が動いたら消す）
    showHint() {
        const command = this.controller?.hint();
        if (!command) return this.toast('いまはあなたの番ではありません');
        this.hintCommand = command;
        if (command.type === 'bid') this.pick = { count: command.count, face: command.face };
        this.render();
        this.toast(command.type === 'bid' ? `おすすめ：${command.face}の目を${command.count}個以上と宣言` : command.type === 'spot' ? 'おすすめ：「ぴったり」と指摘する' : 'おすすめ：「ウソだ！」と疑う');
    }

    markHint() {
        const c = this.hintCommand;
        if (!c) return;
        if (!this.myTurn()) {
            this.hintCommand = null;
            return;
        }
        document.querySelector(`#actions [data-act="${c.type}"]`)?.classList.add('recommended');
    }

    act(act, data) {
        const view = this.view;
        if (!view) return;
        if (act === 'again') return this.playAgain();
        if (!this.myTurn()) return;
        if (act === 'face') {
            const face = Number(data.face);
            let pick = { count: this.pick?.count ?? 1, face };
            // 個数を自分で変えていなければ、目を押すたびに、今の宣言を超える最小の個数にする
            if (!this.countTouched && view.bid) {
                const min = { count: face > view.bid.face ? view.bid.count : view.bid.count + 1, face };
                if (this.isValid(min)) pick = min;
            } else if (!this.isValid(pick) && this.isValid({ count: pick.count + 1, face })) {
                // 前の宣言より小さくなるときは、個数を1つ上げる
                pick = { count: pick.count + 1, face };
            }
            this.pick = pick;
            music.play('select');
            this.render();
        } else if (act === 'minus' || act === 'plus') {
            const count = Math.max(1, Math.min(view.total, (this.pick?.count ?? 1) + (act === 'plus' ? 1 : -1)));
            this.pick = { count, face: this.pick?.face ?? 1 };
            this.countTouched = true;
            music.play('select');
            this.render();
        } else if (act === 'bid') {
            if (!this.isValid(this.pick)) {
                music.play('error');
                this.toast(view.bid ? `${view.bid.count}個の${view.bid.face}より、個数を増やすか、同じ個数で大きい目にします` : '個数と目を選んでください');
                return;
            }
            this.send({ type: 'bid', count: this.pick.count, face: this.pick.face });
        } else if (act === 'doubt' || act === 'spot') {
            this.send({ type: act });
        }
    }

    // ---- 音 ----

    // 新しい出来事から効果音を1つ鳴らす（開ける場面の音は、場面が鳴らす）。自分の宣言はその音、相手の宣言は notify、自分の番になったら turn
    playSound(fresh, prevCurrent) {
        const view = this.view;
        const me = view.seat;
        if (fresh.length === 0 || fresh.some(e => e.type === 'reveal' || e.type === 'end')) return;
        if (fresh.some(e => e.type === 'round')) return music.play('dice');
        if (fresh.some(e => e.type === 'bid' && e.seat === me)) return music.play('place');
        if (view.current === me && prevCurrent !== me) return music.play('turn');
        if (fresh.some(e => e.type === 'bid')) music.play('notify');
    }

    // ---- 描く ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を何度送っても1回しか数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || view.phase !== 'end') return;
        if (controller.game.players.filter(p => !p.isCPU).length !== 1) return;
        recordResult({
            game: GAME,
            id: `${GAME}-${controller.game.options.seed}`,
            outcome: outcomeFromWinners([view.winner], view.seat, view.players.length)
        });
    }

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        this.recordLocalResult(view);
        const prevCurrent = this.view?.current;
        this.view = view;
        if (!this.myTurn()) {
            this.pick = null;
            this.countTouched = false;
        }
        else if (!this.pick) this.pick = this.defaultPick();
        else if (view.bid && !this.isValid(this.pick) && prevCurrent !== view.current) this.pick = this.defaultPick();

        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.events.at(-1)?.seq ?? this.lastSeq;
        this.playSound(fresh, prevCurrent);

        this.renderTop();
        this.renderOpponents();
        this.renderCenter();
        this.renderMe();
        this.renderActions();
        this.markHint();
        this.startReveal(fresh);
        if (view.phase === 'end' && !this.revealPlay && !$('#result').open && !this.resultTimer) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    renderTop() {
        const view = this.view;
        $('#round-info').textContent = `第${view.round}ラウンド`;
    }

    lastBidOf(seat) {
        return this.view.bids.findLast?.(b => b.seat === seat) ?? [...this.view.bids].reverse().find(b => b.seat === seat) ?? null;
    }

    bidChip(bid, cls = '') {
        const color = PLAYER_COLORS[bid.seat % PLAYER_COLORS.length];
        return `<span class="bid-chip ${cls}" style="--pc:${color}"><b>${bid.count}</b><i>×</i>${dieHtml(bid.face, { cls: 'tiny' })}</span>`;
    }

    matHtml(player) {
        const view = this.view;
        const color = PLAYER_COLORS[player.id % PLAYER_COLORS.length];
        const active = view.phase !== 'end' && view.current === player.id;
        const bid = this.lastBidOf(player.id);
        const backs = Array.from({ length: player.count }, () => dieHtml(null, { color, cls: 'tiny' })).join('');
        const foot = player.out ? '<span class="status out">脱落</span>'
            : bid ? this.bidChip(bid, view.bid?.seat === player.id ? 'latest' : '')
                : active ? '<span class="status thinking">考え中…</span>' : '';
        return `<div class="mat ${active ? 'active' : ''} ${player.out ? 'out' : ''}" data-seat="${player.id}" style="--pc:${color}">
            <div class="mat-head"><span class="cup-mini">${cupHtml(color)}</span><span class="name">${escapeHtml(player.name)}</span><span class="discs" title="持っているサイコロの数">${player.count}個</span></div>
            <div class="back-dice">${backs || '<span class="empty-stack"></span>'}</div>
            <div class="mat-foot">${active && bid ? '<span class="status thinking">考え中…</span>' : ''}${foot}</div></div>`;
    }

    renderOpponents() {
        const view = this.view;
        const others = view.players.filter(p => p.id !== view.seat);
        // 自分の次の人から順に
        others.sort((a, b) => ((a.id - view.seat + view.players.length) % view.players.length) - ((b.id - view.seat + view.players.length) % view.players.length));
        const el = $('#opponents');
        el.style.setProperty('--cols', Math.min(2, others.length));
        el.dataset.n = String(others.length);
        el.innerHTML = others.map(p => this.matHtml(p)).join('');
    }

    renderCenter() {
        const view = this.view;
        const name = (s) => (s === view.seat ? 'あなた' : escapeHtml(view.players[s].name));
        let html;
        if (view.phase === 'end') {
            const last = this.findReveal();
            html = `<p class="center-main">${view.winner === view.seat ? 'あなたの勝ち！' : `${name(view.winner)}の勝ち`}</p>
                ${last ? `<p class="center-sub">最後の宣言：${name(last.bidder)}の「${last.face}の目が${last.count}個以上」、実際は${last.total}個</p>` : ''}`;
        } else if (!view.bid) {
            html = `<p class="center-main">${view.current === view.seat ? 'あなたから宣言' : `${name(view.current)}から宣言`}</p>
                <p class="center-sub">場の${view.total}個のサイコロの中に、◯の目が△個以上ある、と宣言します${view.wild ? '（1はワイルド）' : ''}${view.spot ? '（ぴったりあり）' : ''}</p>`;
        } else {
            const short = (s) => (s === view.seat ? 'あなた' : escapeHtml(view.players[s].name.replace(/^CPU/, 'C').slice(0, 3)));
            const history = view.bids.length > 1 ? view.bids.slice(-6).map(b => `<span class="history-item">${this.bidChip(b, b === view.bids.at(-1) ? 'latest' : '')}<small>${short(b.seat)}</small></span>`).join('') : '';
            const turn = view.current === view.seat ? 'あなたの番：宣言を上げるか、疑う' : `${name(view.current)}が考えています`;
            html = `<p class="center-main"><small>${name(view.bid.seat)}の宣言</small><span class="big-bid"><b class="big">${view.bid.count}</b><i>×</i>${dieHtml(view.bid.face, { cls: 'big' })}</span></p>
                ${history ? `<div class="history" aria-label="このラウンドの宣言">${history}</div>` : ''}<p class="center-sub">${turn}　場に${view.total}個${view.wild ? '・1はワイルド' : ''}</p>`;
        }
        $('#center').innerHTML = html;
    }

    renderMe() {
        const view = this.view;
        const me = view.players[view.seat];
        const color = PLAYER_COLORS[view.seat % PLAYER_COLORS.length];
        const dice = view.myDice.map(d => {
            const hit = view.bid && counts(d, view.bid.face, view.wild);
            return dieHtml(d, { cls: `${hit ? 'hit' : ''} ${hit && view.wild && d === 1 && view.bid.face !== 1 ? 'wildhit' : ''}` });
        }).join('');
        const el = $('#me');
        el.className = `mat me ${this.myTurn() ? 'active' : ''} ${me.out ? 'out' : ''}`;
        el.style.setProperty('--pc', color);
        const matched = view.bid ? view.myDice.filter(d => counts(d, view.bid.face, view.wild)).length : null;
        el.innerHTML = `<div class="mat-head"><span class="cup-mini">${cupHtml(color)}</span><span class="name">あなた</span><span class="wins">ほかの人には見えません${matched !== null ? `・${view.bid.face}の目は ${matched}個` : ''}</span><span class="discs">${me.count}個</span></div>
            <div class="my-dice" aria-label="あなたのサイコロ">${dice || '<span class="muted none">脱落しました</span>'}</div>`;
    }

    // 終局して結果の窓を閉じたあと（盤を見る）は、操作の欄に「結果」と「もう一度」を出す。出したら true
    renderEndActions() {
        const view = this.view;
        if (!view || view.phase !== 'end') {
            this.lookedAt = null;
            return false;
        }
        if (!this.lookedAt || this.lookedAt !== this.controller) return false;
        const again = view.seat === null ? '' : '<button type="button" class="btn primary small" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<span class="end-actions"><button type="button" class="btn secondary small" data-end="result">結果</button>${again}</span>`;
        return true;
    }

    renderActions() {
        if (this.renderEndActions()) return;
        const view = this.view;
        let html = '';
        if (this.myTurn()) {
            const pick = this.pick ?? this.defaultPick();
            const faces = Array.from({ length: FACES }, (_, i) => i + 1).map(f => `<button type="button" class="face-btn" data-act="face" data-face="${f}" aria-pressed="${pick.face === f}" aria-label="${f}の目${view.wild && f === 1 ? '（ワイルド）' : ''}">${dieHtml(f)}</button>`).join('');
            const valid = this.isValid(pick);
            html = `<div class="faces" role="group" aria-label="目を選ぶ">${faces}</div>
                <div class="controls"><span class="stepper"><button class="step" data-act="minus" ${pick.count <= 1 ? 'disabled' : ''} aria-label="1減らす">−</button>
                <span class="step-num">${pick.count}<small>個以上</small></span>
                <button class="step" data-act="plus" ${pick.count >= view.total ? 'disabled' : ''} aria-label="1増やす">＋</button></span>
                <button class="btn small primary ${valid ? '' : 'invalid'}" data-act="bid" aria-disabled="${!valid}">宣言する</button>
                ${view.bid ? (view.spot
                    ? '<span class="calls"><button class="btn small danger" data-act="doubt">ウソだ！</button><button class="btn small secondary" data-act="spot">ぴったり</button></span>'
                    : '<button class="btn small danger doubt" data-act="doubt">ウソだ！</button>') : ''}</div>`;
        } else if (view.phase === 'end') {
            html = '<button class="btn small primary" data-act="again">もう一度</button>';
        } else if (view.players[view.seat].out) {
            html = '<span class="hint muted">脱落しました。決着まで見守ります</span>';
        } else {
            html = `<span class="hint muted">${escapeHtml(view.logs.at(-1) ?? '')}</span>`;
        }
        $('#actions').innerHTML = html;
    }

    // 自分のサイコロを振る動き（ラウンドの始め）
    rollDice(sound = true) {
        if (reducedMotion() || !this.view || this.view.phase === 'end') return;
        const dice = document.querySelectorAll('#me .my-dice .die');
        dice.forEach((d, i) => {
            d.style.setProperty('--i', String(i));
            d.classList.remove('rolling');
            void d.getBoundingClientRect();
            d.classList.add('rolling');
        });
        if (sound) music.play('dice');
        Motion.hold(700);
    }

    // 疑ったら、全員のカップを開ける場面を出す。出している間は CPU を止める
    startReveal(fresh) {
        const view = this.view;
        const reveals = fresh.filter(e => e.type === 'reveal');
        if (!reveals.length) {
            if (fresh.some(e => e.type === 'round') && !this.revealPlay) this.rollDice(false);
            return;
        }
        this.lastReveal = reveals.at(-1);
        this.revealQueue.push(...reveals);
        // 開いている場面があれば、閉じたあとに出す（上書きしない）
        if (!this.revealPlay) this.playNextReveal();
    }

    playNextReveal() {
        const reveal = this.revealQueue.shift();
        const view = this.view;
        if (!reveal || !view) return false;
        const me = view.players[view.seat];
        this.controller?.pause();
        // 自分が脱落したあとの対戦は、場面を出さずに見守る（結果は記録に残る）
        if (me.out && view.phase !== 'end' && !reveal.dice[view.seat]?.length) {
            this.toast(reveal.loser === null ? `${view.players[reveal.challenger].name}の「ぴったり」が当たりました` : `${view.players[reveal.loser].name}がサイコロを1個失いました`);
            if (!this.playNextReveal()) this.controller?.resume();
            return true;
        }
        $('#screen-game').classList.add('revealing');
        this.revealPlay = playReveal($('#reveal'), reveal, view, {
            motion: !reducedMotion(),
            ms: (t) => Motion.ms(t),
            onSound: (name) => music.play(name),
            onDone: () => {
                this.revealPlay = null;
                $('#screen-game').classList.remove('revealing');
                this.actionGuardUntil = performance.now() + ACTION_GUARD_MS;
                if (this.playNextReveal()) return;
                if (this.view?.phase !== 'end') this.rollDice();
                this.resumeCpu();
                this.render();
            }
        });
        return true;
    }

    // 最後に開いた場面の出来事（読み込み直したときは、ビューに残っている出来事から拾う）
    findReveal() {
        return this.lastReveal ?? [...(this.view?.events ?? [])].reverse().find(e => e.type === 'reveal') ?? null;
    }

    // 結果の窓に残す、脱落した順の順位と最後の場面
    resultLastHtml() {
        const view = this.view;
        const name = (s) => (s === view.seat ? 'あなた' : escapeHtml(view.players[s].name));
        let html = '';
        // 脱落した回がないビュー（前の版のサーバー）では、順位を出さない
        const outs = view.players.filter(p => p.id !== view.winner);
        if (outs.every(p => p.outRound)) {
            const order = [view.players[view.winner], ...outs.sort((a, b) => b.outRound - a.outRound)];
            html += `<ol class="rank">${order.map((p, i) => `<li>${i + 1}位　${name(p.id)}${p.outRound ? `<small>（${p.outRound}ラウンドで脱落）</small>` : ''}</li>`).join('')}</ol>`;
        }
        const last = this.findReveal();
        if (last) {
            const rows = last.dice.map((dice, seat) => (dice.length
                ? `<div class="last-row"><span>${name(seat)}</span>${dice.map(d => dieHtml(d, { cls: `tiny ${counts(d, last.face, last.wild) ? 'hit' : 'miss'}` })).join('')}</div>` : '')).join('');
            html += `<p class="note">最後の場面：${name(last.bidder)}の「${last.face}の目が${last.count}個以上」${last.spot ? `に${name(last.challenger)}が「ぴったり」と指摘し、実際は${last.total}個` : `を${name(last.challenger)}が疑い、実際は${last.total}個`}</p>${rows}`;
        }
        return html;
    }

    closeReveal(silent = false) {
        this.revealQueue = [];
        if (!this.revealPlay) return;
        const play = this.revealPlay;
        this.revealPlay = null;
        $('#screen-game').classList.remove('revealing');
        play.cancel();
        if (!silent) this.resumeCpu();
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const view = this.view;
        if (!view || view.phase !== 'end' || $('#result').open) return;
        const won = view.winner === view.seat;
        music.play(won ? 'win' : 'lose');
        $('#result-title').textContent = won ? 'あなたの勝ち' : `${view.players[view.winner].name}の勝ち`;
        const { out, outRound } = view.players[view.seat] ?? {};
        // 脱落した回がないビュー（前の版のサーバー）では、数字を出さない
        $('#result-detail').textContent = won ? `${view.round}ラウンドで、最後の1人になりました` : (out ? `あなたは脱落しました${outRound ? `（${outRound}ラウンド）` : ''}` : '');
        $('#result-last').innerHTML = this.resultLastHtml();
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}
