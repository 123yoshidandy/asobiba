/**
 * 画面（タイトル・対局・局の結果・最後の結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 * 席は、自分を下にして、次の番の人を右、味方を上、前の番の人を左に並べる。観戦者と受け渡し中は席0を下にする
 */

import { PLAYERS, TARGETS, NAMES, normalizeTarget, teamOf } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { renderHelpPictures } from './help-pictures.js';
import { komaHtml } from './art.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { cpuLevelSetting, mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const SETTINGS_KEY = 'goita.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const HUMAN_COUNTS = [1, 2, 3, 4];
const HUMAN_SEATS = [0, 2, 1, 3]; // 2人で1台のときは、味方どうし
const RESULT_DELAY_MS = 900;

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function loadSettings(key = SETTINGS_KEY) {
    const saved = loadJson(key, {}) ?? {};
    const humans = HUMAN_COUNTS.includes(Number(saved.humans)) ? Number(saved.humans) : 1;
    return { level: normalizeLevel(saved.level), target: normalizeTarget(saved.target), humans };
}

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.controller = null;
        this.view = null;
        this.sel = { first: null, attack: null }; // 選んでいる駒の、手札の中の位置
        this.seen = 0;         // 見た局の結果の数
        this.resultTimer = null;
        this.resultShown = false;
        this.online = new NetplayLobby({
            title: 'ごいた',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1100,
            minPlayers: PLAYERS,
            maxPlayers: PLAYERS,
            settings: [
                cpuLevelSetting(),
                { key: 'target', label: '目標の点', options: TARGETS.map((value) => ({ value, label: `${value}点` })) }
            ],
            onStart: (controller) => this.beginGame(controller),
            onUpdate: () => this.onUpdate(),
            onError: (message) => this.onError(message),
            onExit: () => {
                this.stopGame();
                this.showTitle();
            }
        });
        $('#title-art').innerHTML = ['P', 'S', 'K', 'H', 'N'].map((p, i) => komaHtml(p, { cls: `fan fan-${i}` })).join('');
        renderHelpPictures($('#help'));
        this.bindStatic();
    }

    // ---- 画面の切り替え ----

    showTitle() {
        this.stopGame();
        $('#screen-game').hidden = true;
        $('#screen-title').hidden = false;
        $('#resume').hidden = !peekSavedGame();
        $('#start').className = $('#resume').hidden ? 'btn primary' : 'btn secondary';
        $('#online-button').hidden = !this.online.available;
        this.renderSetup();
    }

    startGame(setup) {
        let controller;
        try {
            controller = new LocalGameController(setup, {
                onUpdate: () => this.onUpdate(),
                onError: (message) => this.onError(message)
            });
        } catch (error) {
            console.error(error);
            clearSavedGame();
            this.showTitle();
            return;
        }
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    beginGame(controller) {
        if (this.controller !== controller) this.stopGame();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        this.controller = controller;
        this.view = null;
        this.sel = { first: null, attack: null };
        this.resultShown = false;
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.onUpdate();
        music.play('shuffle');
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.resultTimer?.();
        this.resultTimer = null;
        ['#result', '#round', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    newGame() {
        saveStartSettings(START_KEY, this.settings);
        const { level, target, humans } = this.settings;
        const humanSeats = HUMAN_SEATS.slice(0, humans);
        let cpu = 0;
        const players = Array.from({ length: PLAYERS }, (_, seat) => {
            const at = humanSeats.indexOf(seat);
            if (at < 0) return { name: `CPU${++cpu}`, isCPU: true };
            return { name: humans === 1 ? currentUser() || 'あなた' : `プレイヤー${seat + 1}`, isCPU: false };
        });
        this.startGame({ players, options: { cpuLevel: level, target } });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める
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

    bindStatic() {
        const choose = (id, attr, apply) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest(`button[${attr}]`);
            if (!button) return;
            apply(button);
            saveJson(SETTINGS_KEY, this.settings);
            this.renderSetup();
        });
        choose('#humans', 'data-humans', (b) => { this.settings.humans = Number(b.dataset.humans); });
        choose('#level', 'data-level', (b) => { this.settings.level = normalizeLevel(b.dataset.level); });
        choose('#target', 'data-target', (b) => { this.settings.target = normalizeTarget(b.dataset.target); });
        guardStart($('#start'), peekSavedGame, () => this.newGame());
        $('#online-button').addEventListener('click', () => this.online.open());
        $('#resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) return this.startGame(saved);
            notifyBrokenSave();
            return this.showTitle();
        });
        $('#again').addEventListener('click', () => {
            if (!this.controller?.isOnline) return this.playAgain();
            $('#result').close();
            return this.online.rematch();
        });
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => $('#help').showModal());
        $('#open-log').addEventListener('click', () => this.showLog());
        $('#hint').addEventListener('click', () => this.showHint());
        $('#round').addEventListener('close', () => this.controller?.resume?.());
        $('#hand').addEventListener('click', (event) => {
            const piece = event.target.closest('button[data-at]');
            if (piece) this.pick(Number(piece.dataset.at));
        });
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('button[data-act]')?.dataset.act;
            // 打つ・手札を見るの直後の2回目の押しは、同じ場所に出た次の人のボタンに当たるので捨てる（キーボードは detail が 0）
            if (event.detail > 0 && performance.now() - this.actedAt < 400) return;
            if (act === 'go') this.go();
            else if (act === 'pass') this.send({ type: 'pass' });
            else if (act === 'keep') this.send({ type: 'shi', redeal: false });
            else if (act === 'redeal') this.send({ type: 'shi', redeal: true });
            else if (act === 'reveal') {
                this.actedAt = performance.now();
                this.controller?.reveal();
            }
            else if (act === 'result') $('#result').showModal();
            else if (act === 'again') $('#again').click();
        });
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id !== 'result') dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea')) event.preventDefault();
        });
    }

    // ---- 操作 ----

    myTurn() {
        const v = this.view;
        return !!v && v.phase !== 'end' && v.you !== null && v.turn === v.you;
    }

    // 今の手札の中で、伏せる（受ける）駒にできる駒の種類
    firstChoices() {
        return new Set(this.view.legal.map((c) => c.hide ?? c.piece).filter(Boolean));
    }

    attackChoices(first) {
        return new Set(this.view.legal.filter((c) => (c.hide ?? c.piece) === first).map((c) => c.attack));
    }

    pick(at) {
        if (!this.myTurn() || this.view.phase === 'shi') return;
        const { hand } = this.view;
        const piece = hand[at];
        const sel = this.sel;
        if (sel.first === at) this.sel = { first: null, attack: null };
        else if (sel.attack === at) sel.attack = null;
        else if (sel.first !== null && this.attackChoices(hand[sel.first]).has(piece)) sel.attack = at;
        else if (this.firstChoices().has(piece)) this.sel = { first: at, attack: null };
        else return;
        music.play('select');
        this.render();
    }

    go() {
        const { first, attack } = this.sel;
        if (!this.myTurn() || first === null || attack === null) return;
        const hand = this.view.hand;
        const one = hand[first];
        this.send(this.view.phase === 'lead'
            ? { type: 'lead', hide: one, attack: hand[attack] }
            : { type: 'receive', piece: one, attack: hand[attack] });
    }

    send(command) {
        if (!this.myTurn()) return;
        this.sel = { first: null, attack: null };
        this.actedAt = performance.now();
        this.controller?.send(command);
    }

    showHint() {
        if (!this.myTurn() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        if (command.type === 'pass') return this.toast('おすすめ：なし');
        if (command.type === 'shi') return this.toast(command.redeal ? 'おすすめ：配り直す' : 'おすすめ：そのまま始める');
        const one = command.hide ?? command.piece;
        const first = this.view.hand.indexOf(one);
        const attack = this.view.hand.findIndex((p, i) => i !== first && p === command.attack);
        this.sel = { first, attack };
        this.render();
        return this.toast(`おすすめ：「${NAMES[one]}」を${command.type === 'lead' ? '伏せて' : '受けて'}「${NAMES[command.attack]}」`);
    }

    onError(message) {
        music.play('error');
        this.toast(message);
    }

    // ---- 更新と音 ----

    onUpdate() {
        if (!this.controller) return;
        const prev = this.view;
        const view = this.controller.getView();
        this.view = view;
        if (!prev || prev.ply !== view.ply || prev.you !== view.you) this.sel = { first: null, attack: null };
        if (prev && view.ply !== prev.ply) {
            if (view.phase === 'end') music.play(view.winners.includes(view.you) || view.you === null ? 'win' : 'lose');
            else if (view.passed.length > prev.passed.length) music.play('select');
            else music.play('place');
            if (this.myTurn()) music.play('turn', { delay: 0.2 });
        }
        if (!prev) this.seen = view.history.length;
        this.render();
        if (view.history.length > this.seen) this.showRound(view.history.slice(this.seen));
        this.seen = view.history.length;
        if (view.phase !== 'end') {
            this.resultShown = false;
            return;
        }
        this.recordLocalResult(view);
        if (!this.resultShown && !this.resultTimer) {
            this.resultTimer = Motion.afterIdle(() => {
                this.resultTimer = null;
                this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ローカル対戦（人が1人）の結果を、ログインしている人の記録に送る（オンラインはサーバーが記録する）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || controller.hotseat) return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
    }

    // ---- 描く ----

    bottomSeat() {
        return this.view.you ?? 0;
    }

    nameOf(seat) {
        const v = this.view;
        return seat === v.you && !v.hotseat ? 'あなた' : v.players[seat].name;
    }

    teamName(team) {
        const v = this.view;
        if (v.you !== null && !v.hotseat) return teamOf(v.you) === team ? 'あなたの組' : '相手の組';
        return `${v.players[team].name}の組`;
    }

    renderSetup() {
        const s = this.settings;
        const segment = (attr, value, label, on) => `<button type="button" data-${attr}="${value}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${label}</button>`;
        $('#humans').innerHTML = HUMAN_COUNTS.map(n => segment('humans', n, `${n}人`, n === s.humans)).join('');
        $('#level').innerHTML = Object.entries(LEVELS).map(([key, label]) => segment('level', key, label, key === s.level)).join('');
        $('#target').innerHTML = TARGETS.map(n => segment('target', n, `${n}点`, n === s.target)).join('');
        $('#setup-note').textContent = s.humans === 1 ? 'ほかの3人は CPU（味方も CPU）' : s.humans === 2 ? '2人は味方どうし。1台を回して遊びます' : '1台を回して遊びます';
    }

    seatHtml(seat, place) {
        const v = this.view;
        const p = v.players[seat];
        const row = v.table[seat];
        const active = v.phase !== 'end' && v.turn === seat;
        const mine = v.you !== null && teamOf(v.you) === teamOf(seat);
        const tag = seat === v.you ? '' : v.you === null || v.hotseat ? `${teamOf(seat) === 0 ? 'A' : 'B'}組` : mine ? '味方' : '相手';
        const slot = (t, i) => {
            if (!t) return '<span class="slot"></span>';
            const last = v.phase === 'answer' && v.attacker === seat && i === row.length - 1;
            const mark = t.kind === 'hide' && t.piece ? '伏' : '';
            return komaHtml(t.piece, { cls: `${t.kind === 'hide' ? 'hidden-one' : ''} ${last ? 'live' : ''}`, mark });
        };
        // 上の段は伏せた駒か受けた駒、下の段は攻めた駒
        const cells = [0, 1].flatMap((line) => [0, 1, 2, 3].map((n) => slot(row[n * 2 + line], n * 2 + line))).join('');
        return `<div class="seat ${place} ${active ? 'active' : ''}" data-seat="${seat}">
            <div class="s-line"><span class="s-name">${escapeHtml(this.nameOf(seat))}</span>${tag ? `<span class="s-team">${tag}</span>` : ''}${v.dealer === seat ? '<span class="s-team">親</span>' : ''}<span class="s-count">${p.count}枚</span></div>
            <div class="pieces">${cells}</div>
            ${v.passed.includes(seat) ? '<span class="pass-mark">なし</span>' : ''}
        </div>`;
    }

    status() {
        const v = this.view;
        if (v.phase === 'end') return '対局が終わりました';
        const who = escapeHtml(this.nameOf(v.turn));
        if (v.handoff !== null && v.handoff !== undefined) return `${who}の番です`;
        if (v.phase === 'shi') return `${who}は し が5枚。配り直すか選びます`;
        if (v.phase === 'lead') return this.myTurn() ? '1枚を伏せて、1枚で攻めます' : `${who}が伏せて攻めます`;
        return `<b>「${NAMES[v.attack]}」</b>の攻め（${escapeHtml(this.nameOf(v.attacker))}）。${this.myTurn() ? '受けるか、なしを選びます' : `${who}の番`}`;
    }

    render() {
        const v = this.view;
        if (!v) return;
        $('#round-info').textContent = `第${v.round}局\n${v.target}点で勝ち`;
        const mine = teamOf(this.bottomSeat());
        $('#scores').innerHTML = [mine, 1 - mine].map((team) => `<span class="score"><span class="tn">${escapeHtml(this.teamName(team))}</span><b>${v.scores[team]}</b></span>`).join('');
        const bottom = this.bottomSeat();
        $('#board').innerHTML = ['bottom', 'right', 'top', 'left'].map((place, i) => this.seatHtml((bottom + i) % PLAYERS, place)).join('');
        $('#status').innerHTML = this.status();
        this.renderHand();
        this.renderActions();
        $('#hint').hidden = Boolean(this.controller?.isOnline) || v.phase === 'end';
        $('#hint').disabled = !this.myTurn();
    }

    renderHand() {
        const v = this.view;
        const { first, attack } = this.sel;
        const choosing = this.myTurn() && v.phase !== 'shi';
        const can = !choosing ? null : first === null ? this.firstChoices() : this.attackChoices(v.hand[first]);
        $('#hand').innerHTML = v.hand.map((piece, i) => {
            const picked = i === first ? 'first' : i === attack ? 'second' : '';
            const off = choosing && !picked && !can.has(piece) ? 'off' : '';
            const mark = i === first ? (v.phase === 'lead' ? '伏' : '受') : i === attack ? '攻' : '';
            return komaHtml(piece, { tag: 'button', cls: `${picked} ${off}`, attrs: `type="button" data-at="${i}"`, mark });
        }).join('');
    }

    renderActions() {
        const v = this.view;
        const button = (act, label, cls = 'primary', off = false) => `<button type="button" class="btn ${cls}" data-act="${act}" ${off ? 'disabled' : ''}>${label}</button>`;
        let html = '';
        if (v.phase === 'end') {
            html = button('result', '結果', 'secondary') + (v.you === null && !v.hotseat ? '' : button('again', 'もう一度'));
        } else if (v.handoff !== null && v.handoff !== undefined) {
            html = button('reveal', `${escapeHtml(v.players[v.handoff].name)}が手札を見る`);
        } else if (this.myTurn() && v.phase === 'shi') {
            html = button('keep', 'そのまま始める') + button('redeal', '配り直す', 'secondary');
        } else if (this.myTurn()) {
            const { first, attack } = this.sel;
            const ready = first !== null && attack !== null;
            const verb = v.phase === 'lead' ? '伏せる' : '受ける';
            const label = first === null ? `${verb}駒を選ぶ` : !ready ? '攻める駒を選ぶ'
                : `「${NAMES[v.hand[first]]}」を${v.phase === 'lead' ? '伏せ' : '受け'}て「${NAMES[v.hand[attack]]}」で攻める`;
            html = button('go', label, 'primary wide', !ready) + (v.phase === 'answer' ? button('pass', 'なし', 'secondary') : '');
        }
        $('#actions').innerHTML = html;
    }

    // ---- ダイアログ ----

    showLog() {
        $('#log').innerHTML = (this.view?.logs ?? []).map(text => `<li>${escapeHtml(text)}</li>`).join('');
        $('#log-dialog').showModal();
        $('#log').scrollTop = $('#log').scrollHeight;
    }

    roundText(entry) {
        const v = this.view;
        const who = v.players[entry.seat].name;
        if (entry.kind === 'both') return `し5枚ずつで、${who}の組の勝ち`;
        if (entry.kind === 'shi') return `${who}の し6枚以上で ${entry.points}点`;
        return `${who}が「${NAMES[entry.piece]}」で上がり${entry.doubled ? '（2倍）' : ''}。${entry.points}点`;
    }

    showRound(entries) {
        if (this.view.phase === 'end' || $('#round').open) return;
        this.controller?.pause?.();
        music.play('capture');
        $('#round-list').innerHTML = entries.map((entry) => `<li>
            <p>${escapeHtml(this.roundText(entry))}</p>
            ${(entry.hands ?? []).map((h) => `<div class="hp-row">${h.hand.map((p) => komaHtml(p)).join('')}</div>`).join('')}
        </li>`).join('');
        const scores = entries.at(-1).scores;
        const mine = teamOf(this.bottomSeat());
        $('#round-score').textContent = `${this.teamName(mine)} ${scores[mine]}点 ／ ${this.teamName(1 - mine)} ${scores[1 - mine]}点`;
        $('#round').showModal();
    }

    showResult() {
        const v = this.view;
        if (!v || v.phase !== 'end' || $('#result').open) return;
        if ($('#round').open) $('#round').close();
        this.resultShown = true;
        const winner = teamOf(v.winners[0]);
        const won = !v.hotseat && v.winners.includes(v.you);
        $('#result-title').textContent = won ? 'あなたの組の勝ち' : `${v.winners.map(id => v.players[id].name).join('と')}の勝ち`;
        $('#result-last').textContent = v.history.length ? this.roundText(v.history.at(-1)) : '';
        $('#result-list').innerHTML = [winner, 1 - winner].map((team) => `<li class="${team === winner ? 'winner' : ''}">
            <span class="r-name">${[team, team + 2].map(s => escapeHtml(v.players[s].name)).join('・')}</span>
            <b class="r-score">${v.scores[team]}点</b></li>`).join('');
        // 観戦している人には「もう一度」を出さない
        $('#again').hidden = v.you === null && !v.hotseat;
        $('#result').showModal();
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
