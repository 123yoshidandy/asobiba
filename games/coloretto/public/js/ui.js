/**
 * 画面（タイトル・ゲーム・結果・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 列は縦の柱として横に並べる（1本に3枚まで）。自分の手番では、各列の下に「今取ったら何点増えるか」を出す
 * - 引く：下の「山から引く」。引いたカードは下に表で出し、置ける列が光る。列を押すとそこに置く
 * - 取る：列を押して選び、「この列を取る」で決める
 */

import { JOKER, PLUS2, ROW_LIMIT, COLOR_NAMES, MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import { gainOf, normalizeLevel } from './cpu-player.js';
import { roundRows, rowBlock, scoreParts } from './game-view.js';
import { symbolsSvg, chameleon, cardHtml, cardBackHtml } from './art.js';
import { renderHelpPictures } from './help-pictures.js';
import { captureAnchors, playEvents } from './animator.js';
import * as Motion from './motion/motion.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser, recordResult, outcomeFromWinners } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const GAME = 'coloretto';
const SETTINGS_KEY = 'coloretto.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3', 'CPU4'];
const GUARD_MS = 450;   // ボタンや列の意味が入れ替わった直後の二度押しを、受け付けない間
const LINGER_MS = 1600; // ラウンドが終わったあと、前の列を画面に残す間（次の札が置かれたら、すぐやめる）

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const signed = (n) => (n > 0 ? `+${n}` : `${n}`);

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = loadJson(key, {});
        return {
            count: [3, 4, 5].includes(saved.count) ? saved.count : 4,
            table: saved.table === 'gray' ? 'gray' : 'brown',
            level: normalizeLevel(saved.level)
        };
    } catch {
        return { count: 4, table: 'brown', level: 'normal' };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// 自分の前の手より後の相手の手（多くても max 行）。自分の名前が出る行は、ほかの行に押し出されないようにする
function sinceMine(logs, me, max) {
    const mineAt = me ? logs.findLastIndex(text => ['が', 'は', '：'].some(mark => text.startsWith(me + mark))) : -1;
    return logs.slice(mineAt + 1)
        .map((text, i) => ({ text, i, about: !!me && text.includes(me) }))
        .sort((a, b) => b.about - a.about || b.i - a.i)
        .slice(0, Math.max(1, max))
        .sort((a, b) => a.i - b.i)
        .map(line => line.text);
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.selectedRow = null; // 取るつもりで選んだ列
        this.pendingRow = null;  // 引いたカードを置くつもりで、仮に置いた列
        this.guardUntil = 0;     // これより前の指やマウスの押しは受け付けない
        this.linger = null;      // 画面に残している前のラウンドの列
        this.lastSeq = 0;
        this.cancelResult = null; // 結果を出す待ちの取り消し（再戦などで古い対戦の結果が出ないようにする）
        this.resultShown = false;
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'コロレット',
            game: 'coloretto',
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [cpuLevelSetting()],
            onStart: (controller) => this.begin(controller),
            onUpdate: () => this.render(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => this.showTitle()
        });
        this.renderTitleArt();
        this.renderHelpPictures();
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
        this.begin(controller);
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    begin(controller) {
        this.cancelResult?.();
        this.cancelResult = null;
        this.resultShown = false;
        if (this.controller !== controller) this.stopGame();
        // オンラインの再戦は同じコントローラーで始まるので、前の結果の窓をここで閉じる
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.hint = null; // 前の対局のヒントの印を残さない
        this.selectedRow = null;
        this.pendingRow = null;
        this.guardUntil = 0;
        this.clearLinger();
        this.view = null;
        this.lastSeq = this.controller.getView().events.at(-1)?.seq ?? 0; // 始めた時点までの出来事は動かさない
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render();
        if (!controller.isOnline) controller.scheduleCpu();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...CPU_NAMES.slice(0, this.settings.count - 1).map(name => ({ name, isCPU: true, cpuLevel: this.settings.level }))];
        this.startGame({ players, options: { table: this.settings.table } });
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
        this.clearLinger();
        this.cancelResult?.();
        this.cancelResult = null;
        this.controller?.stop();
        this.controller = null;
        if ($('#result').open) $('#result').close();
    }

    // ---- 固定の部品 ----

    bindStatic() {
        $('#player-count').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-count]');
            if (!button) return;
            this.settings.count = Number(button.dataset.count);
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('#cpu-level').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-level]');
            if (!button) return;
            this.settings.level = button.dataset.level;
            saveSettings(this.settings);
            this.renderSettings();
        });
        $('#table-select').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-table]');
            if (!button) return;
            this.settings.table = button.dataset.table;
            saveSettings(this.settings);
            this.renderSettings();
        });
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
            this.cancelResult?.();
            this.cancelResult = null;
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
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle())); // オンラインは確かめてから部屋を出る
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => {
            this.controller?.pause();
            $('#help').showModal();
        });
        $('#help').addEventListener('close', () => this.controller?.resume());

        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hint').addEventListener('click', () => this.showHint());
        $('#open-log').addEventListener('click', () => {
            this.renderLog();
            $('#log').showModal();
            $('#log-list').scrollTop = $('#log-list').scrollHeight;
        });
        $('#rows').addEventListener('click', (event) => {
            const column = event.target.closest('[data-row]');
            if (column && this.view) this.tapRow(Number(column.dataset.row), event.detail);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            const act = button.dataset.act;
            if (this.guarded(event.detail)) return;
            if (act === 'draw') {
                this.selectedRow = null;
                this.controller?.send({ type: 'draw' });
            } else if (act === 'take' && this.selectedRow !== null) {
                const row = this.selectedRow;
                this.selectedRow = null;
                this.controller?.send({ type: 'take', row });
            } else if (act === 'cancel') {
                this.selectedRow = null;
                this.guardUntil = performance.now() + GUARD_MS; // 同じ所に「山から引く」が出る
                this.render();
            }
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSettings() {
        document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.settings.count)));
        document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === this.settings.level)));
        document.querySelectorAll('#table-select button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.table === this.settings.table)));
    }

    renderTitleArt() {
        $('#title-art').innerHTML = ['red', 'yellow', JOKER, 'green', 'blue'].map((card, i) => cardHtml(card, { cls: `fan fan-${i}` })).join('');
    }

    renderHelpPictures() {
        $('#help-table').innerHTML = `<tr><th>枚数</th>${[1, 2, 3, 4, 5, '6+'].map(n => `<td>${n}</td>`).join('')}</tr>
            <tr><th>ふつう</th>${[1, 3, 6, 10, 15, 21].map(n => `<td>${n}</td>`).join('')}</tr>
            <tr><th>上級</th>${[1, 4, 8, 7, 6, 5].map(n => `<td>${n}</td>`).join('')}</tr>`;
        $('#help-cards').innerHTML = cardHtml(JOKER) + cardHtml(PLUS2);
        renderHelpPictures($('#help'));
    }

    // ---- 列を押す ----

    // 二度押しかどうか。キーボードからの操作（detail が 0）は待たせない
    guarded(detail) {
        return detail > 0 && performance.now() < this.guardUntil;
    }

    tapRow(row, detail) {
        const view = this.view;
        if (view.phase === 'end') return;
        // 前のラウンドの列を見せている間に押したら、今の列に切り替えるだけ
        if (this.linger) {
            this.clearLinger();
            this.render();
            return;
        }
        if (this.myTurn('place')) {
            const why = rowBlock(view.rows[row], 'place');
            if (why) return this.toast(why);
            // 1回目は仮に置き、同じ列をもう一度押して決める
            if (this.pendingRow !== row) {
                this.pendingRow = row;
                this.guardUntil = performance.now() + GUARD_MS;
                music.play('select');
                this.render();
                return;
            }
            if (this.guarded(detail)) return;
            this.pendingRow = null;
            this.controller?.send({ type: 'place', row });
        } else if (this.myTurn('play')) {
            const why = rowBlock(view.rows[row], 'play');
            if (why) return this.toast(why);
            this.selectedRow = this.selectedRow === row ? null : row;
            music.play(this.selectedRow === null ? 'cancel' : 'select');
            this.render();
        } else {
            this.toast(this.me()?.took ? 'このラウンドは、もう列を取りました' : '相手の番です');
        }
    }

    clearLinger() {
        clearTimeout(this.lingerTimer);
        this.linger = null;
    }

    // ラウンドが終わったら、前の列を少しの間だけ画面に残す。ゲームの進行は止めない
    updateLinger(fresh) {
        const view = this.view;
        if (view.phase !== 'end' && fresh.some(e => e.type === 'roundEnd')) {
            const { previous } = roundRows(view.events, view.rows.length);
            if (previous) {
                this.clearLinger();
                this.linger = previous;
                this.lingerTimer = setTimeout(() => {
                    this.linger = null;
                    this.render();
                }, LINGER_MS);
            }
        }
        // 次の札が置かれたとき・自分が引いた札を置くときは、今の列に戻す
        if (this.linger && (view.phase === 'end' || view.rows.some(r => r.cards.length > 0) || this.myTurn('place'))) this.clearLinger();
    }

    // ---- 状態 ----

    // 効果音：新しいできごとを見て、1回の更新に1つだけ鳴らす
    // 自分の手はめくる（引く）・列に置く・列を取る（得る）、ラウンドの終わりは知らせ、
    // ほかの人の手のあとは自分の番か知らせ、終局は勝ち（同点は知らせ）・負け
    playSounds(view, fresh) {
        if (!fresh.length) return;
        const me = view.you;
        const end = fresh.find(e => e.type === 'end');
        if (end) {
            if (!end.winners.includes(me)) return music.play('lose');
            return music.play(end.winners.length > 1 ? 'notify' : 'win');
        }
        const acts = fresh.filter(e => ['draw', 'place', 'take'].includes(e.type));
        if (acts.length && acts.every(e => e.seat === me)) {
            return music.play({ draw: 'draw', place: 'place', take: 'gain' }[acts.at(-1).type]);
        }
        if (fresh.some(e => e.type === 'roundEnd')) return music.play('notify');
        if (acts.length) music.play(view.current === me && view.phase === 'play' ? 'turn' : 'notify');
    }

    myTurn(phase) {
        const view = this.view;
        return !!view && view.current === view.you && view.phase === phase;
    }

    openRows() {
        return this.view.rows.map((r, i) => (!r.taken && r.cards.length < ROW_LIMIT ? i : -1)).filter(i => i >= 0);
    }

    takableRows() {
        return this.view.rows.map((r, i) => (!r.taken && r.cards.length > 0 ? i : -1)).filter(i => i >= 0);
    }

    me() {
        return this.view.players[this.view.you];
    }

    // ---- 描く ----

    render() {
        if (!this.controller) return;
        const view = this.controller.getView();
        const before = captureAnchors();
        const wasMine = this.view ? this.view.current === this.view.you : false;
        this.view = view;
        const fresh = view.events.filter(e => e.seq > this.lastSeq);
        this.lastSeq = view.events.at(-1)?.seq ?? this.lastSeq;
        // 自分の番になった・ラウンドが変わったときは、押せるものが入れ替わる
        if (view.current === view.you && (!wasMine || fresh.some(e => e.type === 'roundEnd'))) this.guardUntil = performance.now() + GUARD_MS;
        if (!this.myTurn('place')) this.pendingRow = null;
        this.updateLinger(fresh);
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        $('#hint').hidden = Boolean(this.controller.isOnline); // ヒントはローカル対戦だけ
        if (!this.myTurn('play') || (this.selectedRow !== null && !this.takableRows().includes(this.selectedRow))) this.selectedRow = null;

        this.renderTop();
        this.renderPlayers();
        this.renderRows();
        this.renderMe();
        this.renderActions();
        if ($('#log').open) this.renderLog();

        playEvents(fresh, before, { you: view.you });
        this.playSounds(view, fresh);
        if (fresh.some(e => e.type === 'lastRound')) this.toast('最後のラウンドのカードが出ました。このラウンドで終わりです');
        else if (fresh.some(e => e.type === 'roundEnd') && view.phase !== 'end') this.toast(`第${view.round}ラウンド`);
        if (view.phase === 'end' && !this.resultShown) {
            this.resultShown = true;
            // 取り消しを覚えておく。再戦・ホーム移動などで古い対戦の結果が出ないようにする
            const controller = this.controller;
            this.cancelResult?.();
            this.cancelResult = Motion.afterIdle(() => {
                this.cancelResult = null;
                if (this.controller !== controller || this.view?.phase !== 'end') return;
                this.showResult();
            }, 500);
        }
    }

    renderTop() {
        const view = this.view;
        $('#round-info').textContent = `第${view.round}ラウンド`;
        // 「最後」の印は、狭い画面で右のボタンに重ならないように、山札の行に置く
        $('#deck').innerHTML = `${cardBackHtml('mini')}<b>${view.deckCount}</b>${view.lastRound ? '<span class="last-badge">最後</span>' : ''}`;
    }

    // 集めたカード：色ごとの枚数。プラスの3色は縁取り、マイナスの色は薄く。ジョーカーと +2 は別に
    collectionHtml(player) {
        const view = this.view;
        const colors = view.colors.map(color => {
            const n = player.counts[color];
            const joker = player.jokerAssignment[color] ?? 0;
            const sign = n + joker === 0 ? 'none' : player.positive.includes(color) ? 'pos' : 'neg';
            return `<span class="col-chip c-${color} ${sign}" title="${COLOR_NAMES[color]}">${n}${joker ? `<i>+${joker}</i>` : ''}</span>`;
        }).join('');
        const extra = `${player.jokers ? `<span class="col-chip c-joker" title="ジョーカー">${player.jokers}</span>` : ''}${player.plus2 ? `<span class="col-chip c-plus2" title="+2">+${player.plus2 * 2}</span>` : ''}`;
        return `<span class="collection">${colors}${extra}</span>`;
    }

    renderPlayers() {
        const view = this.view;
        const order = view.players.map((_, i) => (view.you + 1 + i) % view.players.length).filter(i => i !== view.you);
        $('#players').innerHTML = order.map(seat => {
            const p = view.players[seat];
            const active = view.current === seat && view.phase !== 'end';
            return `<div class="player ${active ? 'active' : ''} ${p.took ? 'took' : ''}" data-player="${seat}">
                <span class="p-name">${escapeHtml(p.name)}</span>${this.collectionHtml(p)}
                <span class="p-score">${p.score}</span></div>`;
        }).join('');
    }

    renderRows() {
        const view = this.view;
        const me = this.me();
        const lingering = this.linger;
        const placing = !lingering && this.myTurn('place');
        const playing = !lingering && this.myTurn('play');
        const open = this.openRows();
        const takable = this.takableRows();
        const takers = lingering ?? roundRows(view.events, view.rows.length).current;
        $('#rows').style.setProperty('--n', view.rows.length);
        $('#rows').innerHTML = (lingering ?? view.rows).map((row, i) => {
            const ghost = placing && this.pendingRow === i ? row.cards.length : -1;
            const slots = Array.from({ length: ROW_LIMIT }, (_, s) => {
                if (row.cards[s] !== undefined) return `<div class="slot" data-slot="${i}-${s}">${cardHtml(row.cards[s])}</div>`;
                if (s === ghost) return `<div class="slot ghost" data-slot="${i}-${s}">${cardHtml(view.pending)}</div>`;
                return `<div class="slot empty" data-slot="${i}-${s}"></div>`;
            }).join('');
            const target = (placing && open.includes(i)) || (playing && takable.includes(i));
            let foot = '';
            if (row.taken) {
                const by = takers[i]?.by;
                const name = by === null || by === undefined ? '済' : by === view.you ? 'あなた' : view.players[by].name;
                foot = `<span class="row-foot taken">${escapeHtml(name)}</span>`;
            } else if (playing && row.cards.length > 0) {
                const gain = gainOf(me, row.cards, view.table);
                foot = `<span class="row-foot ${gain > 0 ? 'plus' : gain < 0 ? 'minus' : ''}">${signed(gain)}</span>`;
            } else foot = '<span class="row-foot"></span>';
            return `<div class="row ${row.taken ? 'taken' : ''} ${target ? 'target' : ''} ${this.selectedRow === i && playing ? 'selected' : ''}" data-row="${i}" ${target ? 'role="button"' : ''}>
                <div class="slots">${slots}</div>${foot}</div>`;
        }).join('');
    }

    renderLog() {
        $('#log-list').innerHTML = (this.view?.logs ?? []).map(text => `<li>${escapeHtml(text)}</li>`).join('');
    }

    renderMe() {
        const view = this.view;
        const me = this.me();
        const active = view.current === me.id && view.phase !== 'end';
        $('#me').className = `me ${active ? 'active' : ''} ${me.took ? 'took' : ''}`;
        $('#me').innerHTML = `<span class="p-name">あなた</span>${this.collectionHtml(me)}<span class="p-score big">${me.score}<small>点</small></span>`;
    }

    // 終局して結果の窓を閉じたあと（盤を見る）は、操作の欄に「結果」と「もう一度」を出す。出したら true
    renderEndActions() {
        const view = this.view;
        if (!view || view.phase !== 'end') {
            this.lookedAt = null;
            return false;
        }
        if (!this.lookedAt || this.lookedAt !== this.controller) return false;
        const again = view.you === null ? '' : '<button type="button" class="btn primary small" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<span class="end-actions"><button type="button" class="btn secondary small" data-end="result">結果</button>${again}</span>`;
        return true;
    }

    renderActions() {
        if (this.renderEndActions()) return;
        const view = this.view;
        let html;
        const since = sinceMine(view.logs, this.me()?.name, Math.min(3, view.players.length - 1));
        const sinceHtml = `<span class="act-log since">${(since.length ? since : view.logs.slice(-1)).map(text => `<span>${escapeHtml(text)}</span>`).join('')}</span>`;
        if (this.myTurn('place')) {
            html = `<span id="pending">${cardHtml(view.pending)}</span><span class="act-label">${this.pendingRow === null ? '置く列を選ぶ' : '同じ列をもう一度押して置く'}</span>`;
        } else if (this.myTurn('play')) {
            const canDraw = this.openRows().length > 0;
            if (this.selectedRow !== null) {
                const gain = gainOf(this.me(), view.rows[this.selectedRow].cards, view.table);
                html = `<button class="btn small primary" data-act="take">この列を取る ${signed(gain)}</button>
                    <button class="btn small ghost" data-act="cancel" aria-label="やめる">×</button>`;
            } else {
                html = `${since.length && canDraw ? sinceHtml : ''}<button class="btn small primary" data-act="draw" ${canDraw ? '' : 'disabled'}>${chameleon('btn-icon')}山から引く</button>${canDraw ? '' : '<span class="act-reason">置ける列がないので、列を取る</span>'}`;
            }
        } else if (view.phase === 'place') {
            html = `<span id="pending">${cardHtml(view.pending)}</span><span class="act-label muted">${escapeHtml(view.players[view.current].name)}が置く列を選んでいます</span>`;
        } else {
            html = sinceHtml;
        }
        $('#actions').innerHTML = html;
        const h = this.hint;
        if (h && h.key === view.logCount) {
            if (h.command.type === 'place') $(`#rows [data-row="${h.command.row}"]`)?.classList.add('recommended');
            else $(`#actions [data-act="${h.command.type}"]`)?.classList.add('recommended');
        }
    }

    // ヒント：CPU（ふつう）が選ぶ操作。取る列は選んだ状態にし、押すものに印を付ける
    showHint() {
        const command = this.controller?.hint();
        if (!command) return this.toast('自分の番になったら、おすすめを出せます');
        if (command.type === 'take') this.selectedRow = command.row;
        this.hint = { key: this.view.logCount, command };
        this.render();
        const text = { place: '光る列に置く', take: 'この列を取る', draw: '山から引く' }[command.type];
        this.toast(`おすすめ：${text}`);
    }

    // ---- 結果 ----

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || !(view.phase === 'end')) return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        this.recordLocalResult(this.view);
        const view = this.view;
        if (!view || view.phase !== 'end' || $('#result').open || !view.results) return;
        const ranked = [...view.results].sort((a, b) => b.score - a.score);
        const youWon = view.winners.includes(view.you);
        $('#result-title').textContent = youWon ? (view.winners.length > 1 ? (view.winners.length === view.players.length ? '引き分け' : '同点で1位') : 'あなたの勝ち') : `${view.winners.map(id => view.players[id].name).join('と')}の勝ち`;
        $('#result-list').innerHTML = ranked.map(r => {
            const p = view.players[r.seat];
            const parts = scoreParts(r, view.table).map(({ color, points }) => `${COLOR_NAMES[color]}${signed(points)}`);
            if (p.plus2) parts.push(`+2の札+${p.plus2 * 2}`);
            return `<li class="${view.winners.includes(r.seat) ? 'winner' : ''} ${r.seat === view.you ? 'me' : ''}">
                <span class="r-name">${escapeHtml(p.name)}</span>${this.collectionHtml({ ...p, positive: r.positive, jokerAssignment: r.jokerAssignment })}
                <span class="r-score">${r.score}</span><span class="r-parts">${parts.join('　')}</span></li>`;
        }).join('');
        $('#result-tie').hidden = view.winners.length < 2;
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
