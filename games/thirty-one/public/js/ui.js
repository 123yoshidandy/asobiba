/**
 * 画面（タイトル・ゲーム・ラウンドの結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * ほかの人の席は、自分の次の席から順に、上に左から並べる。場の3枚は真ん中、自分の3枚は下に大きく置く
 * 直前の操作（lastAction）で、動いた札に印を付け、音を鳴らす。ラウンドが終わったら（lastRound）、全員の手札を見せる
 */

import { MIN_PLAYERS, MAX_PLAYERS, LIVES, handScore, cardText, sortHand, WIN_SCORE } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml, livesHtml } from './art.js';
import { notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'thirty-one';
const SETTINGS_KEY = 'thirty-one.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const clampCount = (value) => Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.round(Number(value)) || 3));

function loadSettings(key = SETTINGS_KEY) {
    try {
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        return { level: normalizeLevel(saved.level), count: clampCount(saved.count ?? 3) };
    } catch {
        return { level: 'normal', count: 3 };
    }
}

function saveSettings(settings) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch { /* 保存できない環境でも遊べるようにする */ }
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.selHand = null;    // 選んだ自分の手札
        this.selTable = null;   // 選んだ場の札
        this.hint = null;
        this.logLines = [];
        this.logSeen = 0;
        this.couldAct = false;
        this.lastSeq = 0;       // 音を鳴らした直前の操作の番号
        this.shownRound = 0;    // 結果を出したラウンド
        this.skipping = false;  // 脱落して「結果まで進める」を押したあと
        this.recordedId = null;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'サーティワン',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1000,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            settings: [
                { key: 'cpuLevel', label: 'CPU の強さ', options: Object.entries(LEVELS).map(([value, label]) => ({ value, label })) }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            },
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        $('#symbols').innerHTML = symbolsSvg();
        this.bindStatic();
        $('#title-art').innerHTML = ['QS', 'AS', 'KS'].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
        renderHelpPictures($('#help'));
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    startGame(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, {
                onUpdate: () => this.onUpdate(),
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
        this.controller = controller;
        this.hint = null;
        this.selHand = null;
        this.selTable = null;
        this.couldAct = false;
        this.skipping = false;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        // 始めた時点までの出来事は、音も結果も出さない（配ってすぐ31点で終わったラウンドだけは見せる）
        this.lastSeq = this.view.lastAction?.seq ?? 0;
        const freshDeal = this.view.lastRound?.round === 1 && this.view.round === 2 && this.view.lastAction === null;
        this.shownRound = freshDeal ? 0 : (this.view.lastRound?.round ?? 0);
        this.render();
        this.afterUpdate();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const cpus = CPU_NAMES.slice(0, this.settings.count - 1).map(name => ({ name, isCPU: true }));
        const players = [{ name: currentUser() || 'あなた', isCPU: false }, ...cpus];
        this.startGame({ players, options: {}, level: this.settings.level });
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
        this.resultClosed = false;
        this.skipping = false;
        this.controller?.stop();
        this.controller = null;
        ['#round-result', '#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, key, parse = (v) => v) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#level', 'level', normalizeLevel);
        choose('#count', 'count', clampCount);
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
        // 結果の窓を閉じたら（盤を見る・戻る操作）、操作の欄に「結果」と「もう一度」を出す
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            if (!this.controller || $('#result').open || !(this.view?.phase === 'end')) return;
            this.resultClosed = true;
            this.renderActions(this.view);
        });
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            else if (act === 'again') $('#again').click();
        });
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            $('#result').close();
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => {
            $('#log').innerHTML = this.logLines.map(line => `<li class="${/^第\d+ラウンド$/.test(line) ? 'head' : ''}">${escapeHtml(line)}</li>`).join('');
            $('#log-dialog').showModal();
            $('#log').scrollTop = $('#log').scrollHeight;
        });
        $('#next-round').addEventListener('click', () => $('#round-result').close());
        $('#round-result').addEventListener('close', () => this.afterRoundResult());

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result' || dialog.id === 'round-result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hint').addEventListener('click', () => this.showHint());
        $('#hand').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.tapHand(card.dataset.card);
        });
        $('#table').addEventListener('click', (event) => {
            const card = event.target.closest('.card[data-card]');
            if (card) this.tapTable(card.dataset.card);
        });
        $('#actions').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-act]');
            if (!button || button.disabled) return;
            this.doAction(button.dataset.act);
        });

        // 長押しでメニューが出ないようにする
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    renderSetup() {
        const segment = (id, options, current) => {
            $(id).innerHTML = options.map(([value, label]) =>
                `<button data-value="${value}" ${id === '#level' ? `data-level="${value}"` : ''} role="radio" aria-checked="${String(value) === String(current)}" class="${String(value) === String(current) ? 'on' : ''}">${label}</button>`).join('');
        };
        const counts = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => [MIN_PLAYERS + i, `${MIN_PLAYERS + i}人`]);
        segment('#count', counts, this.settings.count);
        segment('#level', Object.entries(LEVELS), this.settings.level);
    }

    // ---- 操作 ----

    // 今、自分が操作できるか（自分の番）
    canAct() {
        const view = this.view;
        return !!view && view.phase === 'play' && view.you !== null && view.turn === view.you && !$('#round-result').open;
    }

    canKnock() {
        return this.canAct() && this.view.knocker === null;
    }

    tapHand(card) {
        if (!this.canAct()) return;
        music.play('select');
        this.selHand = this.selHand === card ? null : card;
        this.hint = null;
        this.renderTable();
        this.renderHand();
        this.renderActions();
    }

    tapTable(card) {
        if (!this.canAct()) return;
        music.play('select');
        this.selTable = this.selTable === card ? null : card;
        this.hint = null;
        this.renderTable();
        this.renderHand();
        this.renderActions();
    }

    // 自分が脱落して、決着を待つだけか（端末内の対戦だけ）
    canSkip() {
        const view = this.view;
        return !!view && !this.controller?.isOnline && view.phase === 'play' && view.you !== null && view.players[view.you].lives <= 0;
    }

    doAction(act) {
        if (act === 'skip') {
            if (!this.canSkip() || this.skipping) return undefined;
            music.play('select');
            this.skipping = true;
            this.renderActions();
            return this.controller.skipToEnd();
        }
        if (!this.canAct()) return;
        const send = (command) => {
            this.selHand = null;
            this.selTable = null;
            this.hint = null;
            this.controller?.send(command);
        };
        if (act === 'swap') {
            if (!this.selHand || !this.selTable) {
                music.play('error');
                return this.toast('手札の1枚と、場の1枚を選びます');
            }
            return send({ type: 'swap', hand: this.selHand, table: this.selTable });
        }
        if (act === 'swapAll') return send({ type: 'swapAll' });
        if (act === 'knock' && this.canKnock()) return send({ type: 'knock' });
        return undefined;
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        this.recordLocalResult(this.view); // 勝敗は、結果の窓を待たずに記録する（窓が出る前に戻っても残る）
        this.collectLogs();
        this.playSound();
        this.render();
        this.afterUpdate();
    }

    // ログは、届いた分を足していく（オンラインでは、前に届いた分は送られてこない）
    collectLogs() {
        const view = this.view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
    }

    // ラウンドが終わっていれば結果を出し、ゲームが終わっていれば最後の結果を出す。自分の番になったら知らせる
    afterUpdate() {
        const view = this.view;
        if (view.lastRound && view.lastRound.round > this.shownRound) {
            this.shownRound = view.lastRound.round;
            // 「結果まで進める」のあいだは、ラウンドの窓を出さない
            if (!this.skipping) {
                this.showRoundResult(view.lastRound);
                return;
            }
        }
        if (view.phase === 'end' && !$('#round-result').open && !$('#result').open) this.showResult();
        const can = this.canAct();
        if (can && !this.couldAct) music.play('turn', { delay: 0.15 });
        this.couldAct = can;
    }

    afterRoundResult() {
        this.controller?.setPaused?.(false);
        if (!this.view) return;
        this.render();
        if (this.view.phase === 'end') this.showResult();
        else this.afterUpdate();
    }

    // 出来事の音。自分の操作は place・shuffle、ほかの人の手は notify
    playSound() {
        const view = this.view;
        const action = view.lastAction;
        if (this.skipping) return; // 早送りのあいだは、手の音を鳴らさない
        if (action && action.seq > this.lastSeq) {
            this.lastSeq = action.seq;
            if (action.seat === view.you) music.play(action.type === 'swapAll' ? 'shuffle' : action.type === 'knock' ? 'capture' : 'place');
            else music.play(action.type === 'knock' ? 'capture' : 'notify');
        } else if (!action) {
            this.lastSeq = 0;
        }
        const round = view.lastRound;
        if (round && round.round > this.shownRound && view.you !== null && view.phase !== 'end') {
            music.play(round.losers.includes(view.you) ? 'pay' : 'gain', { delay: 0.2 });
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canAct() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { at: this.view.logCount, command };
        this.selHand = command.type === 'swap' ? command.hand : null;
        this.selTable = command.type === 'swap' ? command.table : null;
        this.render();
    }

    // おすすめの札・ボタンに .recommended を付ける。操作したら消える
    markHint() {
        const can = this.canAct();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカル対戦だけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || this.controller?.isOnline || !can || hint.at !== this.view.logCount) {
            this.hint = null;
            return;
        }
        const { command } = hint;
        if (command.type === 'swap') {
            $(`#hand .card[data-card="${command.hand}"]`)?.classList.add('recommended');
            $(`#table .card[data-card="${command.table}"]`)?.classList.add('recommended');
        }
        $(`#actions [data-act="${command.type}"]`)?.classList.add('recommended');
    }

    // ---- 描く ----

    render() {
        const view = this.view;
        if (!view) return;
        this.renderTop();
        this.renderSeats();
        this.renderTable();
        this.renderMe();
        this.renderHand();
        this.renderActions();
    }

    nameOf(seat) {
        return seat === this.view.you ? 'あなた' : this.view.players[seat].name;
    }

    renderTop() {
        const view = this.view;
        $('#mode-info').textContent = view.phase === 'end' ? '結果' : `第${view.round}ラウンド`;
    }

    // ほかの人の席：名前・ライフ・手札（場から取ってわかっている札は表、あとは裏）。自分の次の席から順に
    renderSeats() {
        const view = this.view;
        const you = view.you ?? -1;
        const n = view.players.length;
        const order = Array.from({ length: n }, (_, i) => (you + 1 + i) % n).filter(seat => seat !== you);
        const others = order.length;
        $('#seats').className = `seats n${others}`;
        $('#seats').innerHTML = order.map(seat => {
            const p = view.players[seat];
            const out = p.lives <= 0;
            const active = view.phase === 'play' && view.turn === seat;
            const lastTaken = view.lastAction?.seat === seat ? view.lastAction.in : [];
            const known = p.known.map(card => cardHtml(card, { cls: `mini ${lastTaken.includes(card) ? 'last' : ''}` }));
            const unknown = Array.from({ length: Math.max(0, p.count - p.known.length) }, () => backHtml({ cls: 'mini' }));
            const thinking = active ? '<span class="thinking" aria-label="考えています"><i></i><i></i><i></i></span>' : '';
            const tags = `${view.dealer === seat && !out ? '<span class="s-tag" title="このラウンドの親">親</span>' : ''}${view.knocker === seat ? '<span class="s-tag knock">ノック</span>' : ''}`;
            return `<div class="seat ${active ? 'active' : ''} ${out ? 'out' : ''} ${view.knocker === seat ? 'ender' : ''}" data-seat="${seat}">
                <div class="s-head"><span class="s-name">${escapeHtml(p.name)}</span>${tags}${thinking}</div>
                <div class="s-info">${livesHtml(p.lives)}${out ? '<span class="s-out">脱落</span>' : ''}</div>
                <div class="mini-hand" aria-label="手札 ${p.count}枚">${out ? '' : known.join('') + unknown.join('')}</div>
            </div>`;
        }).join('');
    }

    // 場の3枚と、案内の一文
    renderTable() {
        const view = this.view;
        const acting = this.canAct();
        const lastOut = view.lastAction?.out ?? [];
        if (this.selTable && !view.table.includes(this.selTable)) this.selTable = null;
        $('#table').innerHTML = view.table.map(card => cardHtml(card, {
            cls: [acting ? 'pickable' : '', this.selTable === card ? 'picked' : '', lastOut.includes(card) ? 'last' : ''].join(' '),
            attrs: acting ? 'role="button"' : ''
        })).join('');
        const lines = [];
        const action = view.lastAction;
        if (action && view.phase === 'play') {
            const who = `<b class="${action.seat === view.you ? 'you' : ''}">${escapeHtml(this.nameOf(action.seat))}</b>`;
            if (action.type === 'knock') lines.push(`${who}がノックしました`);
            else if (action.type === 'swapAll') lines.push(`${who}が3枚とも交換しました`);
            else lines.push(`${who}：${cardText(action.out[0])}を出して、${cardText(action.in[0])}を取りました`);
        }
        let prompt = '';
        if (view.phase === 'end') prompt = 'ゲーム終了';
        else if (this.canAct()) prompt = this.promptFor(view);
        else if (view.turn !== null) prompt = `<b>${escapeHtml(this.nameOf(view.turn))}</b>の番${view.knocker !== null ? '（最後の1回）' : ''}`;
        $('#stage-title').innerHTML = `${lines.length ? `<span class="last-line">${lines[0]}</span>` : ''}<span class="prompt">${prompt}</span>`;
    }

    // 自分の番の案内
    promptFor(view) {
        if (view.knocker !== null) return `${escapeHtml(this.nameOf(view.knocker))}がノック済み。最後の1回です`;
        return '交換する手札と場の札を選ぶか、全交換・ノック';
    }

    renderMe() {
        const view = this.view;
        const you = view.you;
        if (you === null) {
            $('#me').className = 'me';
            $('#me').innerHTML = '<span class="me-name">観戦しています</span>';
            return;
        }
        const me = view.players[you];
        const score = view.hand.length > 0 ? handScore(view.hand) : null;
        const tags = `${view.dealer === you && me.lives > 0 ? '<span class="s-tag" title="このラウンドの親">親</span>' : ''}${view.knocker === you ? '<span class="s-tag knock">ノック</span>' : ''}`;
        $('#me').className = `me ${view.phase === 'play' && view.turn === you ? 'active' : ''} ${view.knocker === you ? 'ender' : ''}`;
        $('#me').innerHTML = `<span class="me-name">${escapeHtml(me.name)}</span>${tags}${livesHtml(me.lives)}
            <span class="s-score ${score >= WIN_SCORE ? 'max' : ''}">手札の点 <b>${score ?? '-'}</b></span>`;
    }

    renderHand() {
        const view = this.view;
        if (view.you === null) {
            $('#hand').innerHTML = '';
            return;
        }
        const acting = this.canAct();
        if (this.selHand && !view.hand.includes(this.selHand)) this.selHand = null;
        const taken = view.lastAction?.seat === view.you ? view.lastAction.in : [];
        $('#hand').innerHTML = sortHand(view.hand).map(card => cardHtml(card, {
            cls: [acting ? 'pickable' : '', this.selHand === card ? 'picked' : '', taken.includes(card) ? 'last' : ''].join(' '),
            attrs: acting ? 'role="button"' : ''
        })).join('');
    }

    // 終局の盤を見ている間の、操作の欄（観戦者には「もう一度」を出さない）
    renderEndActions() {
        const spectator = [this.view.you, this.view.seat].includes(null);
        const again = spectator ? '' : '<button type="button" class="btn primary" data-end="again">もう一度</button>';
        $('#actions').innerHTML = `<button type="button" class="btn secondary" data-end="result">結果</button>${again}`;
    }

    renderActions() {
        // 終局の盤を見ている間は、「結果」と「もう一度」を出す
        if (this.view?.phase !== 'end') this.resultClosed = false;
        else if (this.resultClosed) return this.renderEndActions();
        const view = this.view;
        if (!view) return;
        let html = '';
        if (view.phase === 'play' && view.you !== null) {
            if (this.canAct()) {
                const ready = this.selHand && this.selTable;
                html = `<button class="btn ${ready ? 'primary' : 'secondary'}" data-act="swap" ${ready ? '' : 'disabled'}>交換</button>
                    <button class="btn secondary" data-act="swapAll">全交換</button>
                    <button class="btn ${view.knocker === null ? 'primary' : 'secondary'}" data-act="knock" ${view.knocker === null ? '' : 'disabled'}>ノック</button>`;
            } else if (this.skipping) {
                html = '<span class="act-label muted">結果まで進めています</span>';
            } else if (view.turn !== null) {
                html = `<span class="act-label muted">${escapeHtml(this.nameOf(view.turn))}の番</span>`;
                if (this.canSkip()) html += '<button class="btn primary" data-act="skip">結果まで進める</button>';
            }
        }
        $('#actions').innerHTML = html;
        this.markHint();
    }

    // ---- ラウンドの結果・ダイアログ ----

    // ラウンドが終わったときの表示（全員の手札を表にして、点とライフを見せる）
    showRoundResult(round) {
        const view = this.view;
        const you = view.you;
        const players = view.players;
        const names = (ids) => ids.map(id => this.nameOf(id)).join('・');
        let title;
        let note;
        if (round.kind === 'thirtyone') {
            title = `${names(round.finishers)}が31点！`;
            note = '31点でない人は、ライフを1つ失います';
        } else {
            title = `${this.nameOf(round.knocker)}のノックで終わりました`;
            note = round.losers.length === 0 ? '全員が同じ点なので、だれも失いません' : `いちばん低い点の${names(round.losers)}が、ライフを1つ失います`;
        }
        $('#round-title').textContent = title;
        $('#round-note').textContent = note;
        $('#round-list').innerHTML = round.alive.map(seat => {
            const lost = round.losers.includes(seat);
            const lives = round.lives[seat];
            const tags = `${round.knocker === seat ? '<span class="r-tag">ノック</span>' : ''}${round.finishers.includes(seat) ? '<span class="r-tag max">31</span>' : ''}${round.out.includes(seat) ? '<span class="r-tag out">脱落</span>' : ''}`;
            return `<li class="${seat === you ? 'mine' : ''} ${lost ? 'lost' : ''} ${round.finishers.includes(seat) ? 'winner' : ''}">
                <span class="r-name">${escapeHtml(this.nameOf(seat) === 'あなた' ? 'あなた' : players[seat].name)}</span>${tags}
                <span class="r-cards">${round.hands[seat].map(card => cardHtml(card, { cls: 'mini' })).join('')}</span>
                <b class="r-pts">${round.scores[seat]}</b>
                ${livesHtml(lives, LIVES, lost ? 1 : 0)}
            </li>`;
        }).join('');
        $('#next-round').textContent = view.phase === 'end' ? '結果へ' : '次のラウンドへ';
        this.controller?.setPaused?.(true);
        this.render();
        $('#round-result').showModal();
    }

    // ローカル対戦（人間1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    showResult() {
        const view = this.view;
        this.recordLocalResult(view);
        if ($('#result').open || this.resultClosed) return;
        const you = view.you;
        const players = view.players;
        const names = view.winners.map(seat => this.nameOf(seat)).join('・');
        const won = view.winners.includes(you);
        $('#result-title').textContent = view.winners.length > 1 && view.winners.length === players.length ? '引き分け' : you === null ? `${names}の勝ち` : won ? (view.winners.length > 1 ? '同点で1位' : 'あなたの勝ち') : `${names}の勝ち`;
        $('#result-note').textContent = '最後までライフが残った人の勝ちです';
        music.play(you === null ? 'notify' : won ? 'win' : 'lose');
        // 残りライフの多い順。脱落した人は、遅く脱落した人が上で、同じラウンドなら同順位（前の版のサーバーは outRound を送らない）
        const compare = (a, b) => players[b].lives - players[a].lives || (players[b].outRound ?? 0) - (players[a].outRound ?? 0);
        const order = players.map(p => p.id).sort((a, b) => compare(a, b) || a - b);
        const place = (seat) => order.findIndex(other => compare(other, seat) === 0) + 1;
        $('#result-list').innerHTML = order.map(seat => `<li class="${view.winners.includes(seat) ? 'winner' : ''} ${seat === you ? 'mine' : ''}">
            <span class="r-place">${place(seat)}位</span><span class="r-name">${escapeHtml(seat === you ? 'あなた' : players[seat].name)}</span>
            <span class="r-score">${livesHtml(players[seat].lives)}</span></li>`).join('');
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
