/**
 * 画面（タイトル・ゲーム・結果・履歴・遊び方）
 * 画面はビューだけを見て描く。操作は controller.send() に送る
 *
 * 予想すると、ビューの last（最後にめくった札）が新しくなる。画面はそれを見つけて、札を裏から表へ返して見せる
 * 返している間（REVEAL_MS）は、次の予想を受け付けない。終わったら、めくった札が新しい場の札になる
 */

import { MIN_PLAYERS, MAX_PLAYERS, LIVES, GUESSES, oddsOf } from './game.js';
import { LEVELS, normalizeLevel, suggest } from './cpu-player.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import { getServerUrl } from './online-config.js';
import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame } from './game-controller.js';
import { loadStats, saveStats, recordSolo } from './stats.js';
import { renderHelpPictures } from './help-pictures.js';
import { symbolsSvg, cardHtml, backHtml, rankStripHtml, heartsHtml } from './art.js';
import * as Motion from './motion/motion.js';
import { notifyBrokenSave, guardStart } from './safe-storage.js';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#level'));

const GAME = 'high-low';
const SETTINGS_KEY = 'high-low.settings';
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const RIVALS = { cpu: 'CPU', human: '人どうし' };
const REVEAL_MS = 900;          // 札をめくってから、次の予想を受け付けるまでの間
const RESULT_DELAY_MS = 1300;   // 最後の札をめくってから、結果を出すまでの間

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const normalizeCount = (value) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= MIN_PLAYERS && n <= MAX_PLAYERS ? n : 1;
};
const normalizeRival = (id) => (id === 'human' ? 'human' : 'cpu');

function loadSettings() {
    try {
        const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
        return { count: normalizeCount(saved.count), rival: normalizeRival(saved.rival), level: normalizeLevel(saved.level) };
    } catch {
        return { count: 1, rival: 'cpu', level: 'normal' };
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
        this.stats = loadStats();
        this.controller = null;
        this.view = null;
        this.shownGuess = 0;    // 画面に見せた、予想の回数
        this.revealing = false; // 札を返している間
        this.hint = null;
        this.timer = null;      // 結果を出すまでの待ち
        this.revealTimer = null;
        this.couldGuess = false;
        this.recordedId = null;
        this.soloUpdated = null;
        this.logLines = [];
        this.logSeen = 0;
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）
        this.online = new NetplayLobby({
            title: 'ハイ&ロー',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: 1500,
            minPlayers: 2,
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
        $('#title-art').innerHTML = ['2C', '9H', 'QS', 'KD', 'AS'].map((card, i) => cardHtml(card, { cls: `fan-${i}` })).join('');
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
        this.revealing = false;
        this.couldGuess = false;
        this.soloUpdated = null;
        this.logLines = [];
        this.logSeen = 0;
        this.view = this.controller.getView();
        // 始めた時点までにめくった札は、動かさずに見せる
        this.shownGuess = this.view.last?.n ?? 0;
        this.collectLogs();
        $('#screen-title').hidden = true;
        $('#screen-game').hidden = false;
        this.render(false);
        this.afterRender();
        if (!this.controller.isOnline) this.controller.scheduleCpu();
    }

    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    goHome() {
        if (this.controller?.isOnline) return this.online.confirmLeave();
        this.showTitle();
    }

    newGame() {
        const { count, rival, level } = this.settings;
        const me = currentUser() || 'あなた';
        let players;
        if (count === 1) players = [{ name: me, isCPU: false }];
        else if (rival === 'cpu') players = [{ name: me, isCPU: false }, ...CPU_NAMES.slice(0, count - 1).map(name => ({ name, isCPU: true }))];
        else players = Array.from({ length: count }, (_, i) => ({ name: `プレイヤー${i + 1}`, isCPU: false }));
        this.startGame({ players, options: {}, level });
    }

    // タイトルの選びではなく、今の対局の人数・相手・強さで始める
    playAgain() {
        if (!this.controller) return this.newGame();
        this.startGame(this.controller.rematchSetup(this.settings.level));
    }

    // 端末内の対局：遊び方・履歴を開いている間は、CPU の番を止める（オンラインは止めない）
    updatePause() {
        const controller = this.controller;
        if (!controller || controller.isOnline) return;
        if ($('#help').open || $('#log-dialog').open) controller.pause();
        else controller.resume();
    }

    stopGame() {
        this.controller?.stop();
        this.controller = null;
        this.clearTimers();
        this.revealing = false;
        ['#result', '#log-dialog'].forEach(id => { if ($(id).open) $(id).close(); });
    }

    clearTimers() {
        clearTimeout(this.timer);
        clearTimeout(this.revealTimer);
        this.timer = null;
        this.revealTimer = null;
    }

    // ---- 固定の部品 ----

    bindStatic() {
        const choose = (id, key, parse) => $(id).addEventListener('click', (event) => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            this.settings[key] = parse(button.dataset.value);
            saveSettings(this.settings);
            this.renderSetup();
        });
        choose('#count', 'count', normalizeCount);
        choose('#rival', 'rival', normalizeRival);
        choose('#level', 'level', normalizeLevel);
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
            $('#result').close();
            this.online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        });
        // 結果の窓は、閉じても（盤を見る・Esc・戻る）、操作の欄から開き直せる
        $('#result-look').addEventListener('click', () => $('#result').close());
        $('#result').addEventListener('close', () => {
            const view = this.view;
            if ($('#result').open || !view || view.phase !== 'end' || !this.controller) return;
            this.lookedAt = this.controller;
            this.renderActions();
        });
        $('#result-home').addEventListener('click', () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()));
        $('#home').addEventListener('click', () => this.goHome());
        $('#open-help-title').addEventListener('click', () => $('#help').showModal());
        $('#open-help-game').addEventListener('click', () => {
            $('#help').showModal();
            this.updatePause();
        });
        $('#open-log').addEventListener('click', () => {
            $('#log').innerHTML = this.logLines.map(line => `<li>${escapeHtml(line)}</li>`).join('');
            $('#log-dialog').showModal();
            this.updatePause();
            $('#log').scrollTop = $('#log').scrollHeight;
        });

        ['#help', '#log-dialog'].forEach(id => $(id).addEventListener('close', () => this.updatePause()));

        // ダイアログは外側のタップと「閉じる」で閉じる（結果は、外側では閉じない）
        document.querySelectorAll('dialog').forEach(dialog => {
            dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
            if (dialog.id === 'result') {
                dialog.addEventListener('cancel', event => event.preventDefault());
                return;
            }
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
        });

        $('#hint').addEventListener('click', () => this.showHint());
        $('#actions').addEventListener('click', (event) => {
            const act = event.target.closest('[data-end]')?.dataset.end;
            if (act === 'result') $('#result').showModal();
            if (act === 'again') $('#again').click();
            const button = event.target.closest('button[data-guess]');
            if (button && !button.disabled) this.guess(button.dataset.guess);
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
        const { count, rival, level } = this.settings;
        segment('#count', [[1, '1人用'], [2, '2人'], [3, '3人'], [4, '4人']], count);
        segment('#rival', Object.entries(RIVALS), rival);
        segment('#level', Object.entries(LEVELS), level);
        // 相手は2人以上のとき、CPU の強さは相手が CPU のときだけ
        $('#row-rival').hidden = count === 1;
        $('#row-level').hidden = count === 1 || rival !== 'cpu';
        const best = this.stats.plays > 0 ? `1人用の自己ベスト　得点 ${this.stats.best.score}・連続 ${this.stats.best.streak}` : '';
        $('#best').textContent = best;
        $('#best').hidden = !best;
    }

    // ---- 操作 ----

    // 1台で交代して遊んでいるか（このとき「あなた」は使わず、名前で見せる）
    shared() {
        return (this.controller?.humans ?? 1) > 1;
    }

    canGuess() {
        const view = this.view;
        return !!view && !this.revealing && view.you !== null && view.phase === 'play' && view.turn === view.you;
    }

    guess(choice) {
        if (!this.canGuess() || !Object.hasOwn(GUESSES, choice)) return;
        this.hint = null;
        this.controller?.send({ type: 'guess', choice });
    }

    // ---- 更新 ----

    onUpdate() {
        if (!this.controller) return;
        this.view = this.controller.getView();
        // 結果の窓が出る前に戻っても残るように、終局を受け取った時点で記録する
        this.recordLocalResult(this.view);
        this.collectLogs();
        if (this.revealing) return;     // 返している間に届いた分は、返し終わってから見せる
        this.sync();
    }

    // 新しくめくった札があれば、返して見せる。なければそのまま描く
    sync() {
        const last = this.view.last;
        const fresh = Boolean(last) && last.n > this.shownGuess;
        if (fresh) {
            this.shownGuess = last.n;
            this.playSound(last);
            this.revealing = true;
            clearTimeout(this.revealTimer);
            this.revealTimer = setTimeout(() => {
                this.revealing = false;
                if (!this.controller) return;
                this.view = this.controller.getView();
                this.sync();
            }, REVEAL_MS);
        }
        this.render(fresh);
        this.afterRender();
    }

    // ログは、届いた分を足していく（オンラインでは、前に届いた分は送られてこない）
    collectLogs() {
        const view = this.view;
        const added = Math.min(view.logCount - this.logSeen, view.logs.length);
        if (added > 0) this.logLines.push(...view.logs.slice(-added));
        this.logSeen = view.logCount;
    }

    // めくったときの音：めくる音のあとに、当たり・外れ・引き分けの音
    playSound(last) {
        music.play('draw');
        if (last.result === 'tie') return music.play('notify', { delay: 0.3 });
        music.play(last.result === 'hit' ? 'capture' : 'pay', { delay: 0.3 });
    }

    // 描いたあと：自分の番になったら知らせ、終わっていれば結果を出す
    afterRender() {
        if (this.revealing) return;
        const view = this.view;
        const can = this.canGuess();
        if (can && !this.couldGuess && !view.solo && view.guesses > 0) music.play('turn', { delay: 0.2 });
        this.couldGuess = can;
        if (view.phase === 'end' && !this.timer && !$('#result').open) {
            this.timer = setTimeout(() => {
                this.timer = null;
                if (this.view?.phase === 'end') this.showResult();
            }, RESULT_DELAY_MS);
        }
    }

    // ---- ヒント ----

    showHint() {
        if (!this.canGuess() || this.controller?.isOnline) return;
        const command = suggest(this.controller.game, this.view.you);
        if (!command) return;
        music.play('select');
        this.hint = { n: this.view.guesses, choice: command.choice };
        this.markHint();
    }

    // おすすめのボタンに .recommended を付ける。予想したら消す
    markHint() {
        const can = this.canGuess();
        $('#hint').hidden = Boolean(this.controller?.isOnline); // ヒントはローカルだけ
        $('#hint').disabled = !can;
        document.querySelectorAll('.recommended').forEach(el => el.classList.remove('recommended'));
        const hint = this.hint;
        if (!hint || !can || hint.n !== this.view.guesses) {
            this.hint = null;
            return;
        }
        $(`#actions [data-guess="${hint.choice}"]`)?.classList.add('recommended');
    }

    // ---- 描く ----

    render(reveal) {
        if (!this.view) return;
        const view = this.view;
        $('#mode-info').textContent = view.solo ? '1人用' : `ラウンド ${view.round + 1}/${view.rounds}`;
        this.renderPlayers();
        this.renderStage(reveal);
        this.renderCounter();
        this.renderActions();
    }

    // 上の欄：1人用はライフ・得点・連続、交代制は全員の連続と最高
    renderPlayers() {
        const view = this.view;
        const box = $('#players');
        if (view.solo) {
            const p = view.players[0];
            const next = Math.min(5, 1 + Math.floor(p.streak / 3));
            box.className = 'players solo';
            box.innerHTML = `<div class="stat lives" aria-label="ライフ ${p.lives}"><span class="stat-label">ライフ</span><span class="hearts">${heartsHtml(p.lives, LIVES)}</span></div>
                <div class="stat"><span class="stat-label">得点</span><b>${p.score}</b></div>
                <div class="stat"><span class="stat-label">連続</span><b>${p.streak}</b>${next > 1 ? `<span class="mult">×${next}</span>` : ''}</div>`;
            return;
        }
        box.className = `players multi n${view.players.length}`;
        box.innerHTML = view.players.map(p => {
            const turn = view.phase === 'play' && p.id === view.turn;
            const mine = p.id === view.you && !this.shared();
            return `<div class="pchip ${turn ? 'turn' : ''} ${mine ? 'mine' : ''}" data-seat="${p.id}">
                <span class="p-name">${escapeHtml(p.name)}</span>
                <span class="p-stats"><span>連続 <b>${p.streak}</b></span><span>最高 <b>${p.best}</b></span></span>
                ${turn ? '<span class="p-turn">番</span>' : ''}
            </div>`;
        }).join('');
    }

    // 場：場の札と、山札（予想したあとは、めくった札）、結果の言葉
    renderStage(reveal) {
        const view = this.view;
        const last = view.last;
        const showing = reveal && last;
        const fieldCard = showing ? last.from : view.field;
        $('#slot-field').innerHTML = `${cardHtml(fieldCard, { cls: 'field' })}<span class="slot-name">場の札</span>`;
        if (showing) {
            const cls = last.result === 'hit' ? 'win' : last.result === 'miss' ? 'lose' : 'tie';
            $('#slot-next').innerHTML = `${cardHtml(last.card, { cls })}<span class="slot-name">めくった札</span>`;
            const el = $('#slot-next .card');
            if (el) this.flipIn(el);
        } else if (view.deckCount > 0) {
            $('#slot-next').innerHTML = `<div class="deck">${backHtml()}${backHtml()}${backHtml()}</div><span class="slot-name">山札 <b>${view.deckCount}</b>枚</span>`;
        } else {
            $('#slot-next').innerHTML = '<div class="slot-empty"></div><span class="slot-name">山札なし</span>';
        }
        $('#verdict').innerHTML = this.verdictHtml();
    }

    // めくった札を、裏から表へ返して見せる
    flipIn(el) {
        const back = document.createElement('div');
        back.className = 'card back';
        el.replaceWith(back);
        Motion.flipCard(back, { onHalf: () => back.replaceWith(el) });
    }

    verdictHtml() {
        const view = this.view;
        const last = view.last;
        const who = (seat) => (seat === view.you && !this.shared() ? '<b class="you">あなた</b>' : `<b>${escapeHtml(view.players[seat].name)}</b>`);
        if (view.phase === 'end') {
            if (view.reason === 'lives') return '<span>ライフがなくなりました</span>';
            return `<span>${view.reason === 'deck' ? '山札を使い切りました' : '全員が番を終えました'}</span>`;
        }
        if (!last) return `<span class="muted">${this.promptText()}</span>`;
        const head = view.solo ? '' : `${who(last.seat)}　`;
        if (last.result === 'hit') {
            const points = view.solo ? ` <b>+${last.gained}</b>点${last.multiplier > 1 ? `（×${last.multiplier}）` : ''}` : '';
            return `<span class="ok">${head}当たり！${points}　<b>${last.streak}</b>連続</span>`;
        }
        if (last.result === 'miss') return `<span class="ng">${head}外れ…${view.solo ? '　ライフ −1' : `　${last.streak}連続でストップ`}</span>`;
        return `<span>${head}同じ強さ。引き分け</span>`;
    }

    promptText() {
        const view = this.view;
        if (this.canGuess()) return this.shared() ? `${escapeHtml(view.players[view.turn].name)}：ハイ？　ロー？` : '次の札は、ハイ？　ロー？';
        return `${escapeHtml(view.players[view.turn].name)}の番です`;
    }

    // 数え上げ：場の札より低い・同じ・高い札の残りの枚数と、強さごとの残りの枚数
    renderCounter() {
        const view = this.view;
        const odds = oddsOf(view.remaining, view.field);
        $('#odds').innerHTML = `<span class="o-low">ロー <b>${odds.low}</b>枚</span><span class="o-same">同じ <b>${odds.same}</b>枚</span><span class="o-high">ハイ <b>${odds.high}</b>枚</span>`;
        $('#strip-box').innerHTML = rankStripHtml(view.remaining, view.field);
    }

    renderActions() {
        const view = this.view;
        if (!view) return;
        const can = this.canGuess();
        const arrow = (up) => `<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${up ? 'M6 15l6-7 6 7' : 'M6 9l6 7 6-7'}"/></svg>`;
        if (view.phase !== 'end') this.lookedAt = null;
        else if (this.lookedAt && this.lookedAt === this.controller) {
            const again = view.you === null ? '' : '<button type="button" class="btn primary small" data-end="again">もう一度</button>';
            $('#actions').innerHTML = `<span class="end-actions"><button type="button" class="btn secondary small" data-end="result">結果</button>${again}</span>`;
            return this.markHint();
        }
        $('#actions').innerHTML = view.phase === 'end' ? '' :
            `<button class="btn guess low" data-guess="low" ${can ? '' : 'disabled'}>${arrow(false)}ロー</button>
             <button class="btn guess high" data-guess="high" ${can ? '' : 'disabled'}>${arrow(true)}ハイ</button>`;
        this.markHint();
    }

    // ---- ダイアログ ----

    // 成績はほかのタブも同じ鍵に書くので、足す直前に読み直して、この1局の分だけを足す
    freshStats() {
        if (!this.unsaved) this.stats = loadStats();
        return this.stats;
    }

    // 書けなかった端末では、次からは読み直さずに、画面に持っている値へ足していく
    keepStats() {
        saveStats(this.stats);
        this.unsaved = JSON.stringify(loadStats()) !== JSON.stringify(this.stats);
    }

    // ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
    // id はシードから作る（同じ対戦を2回数えない）。1人用は、勝ち負けがないので回数だけ（outcome は null）
    recordLocalResult(view) {
        const controller = this.controller;
        if (!controller || controller.isOnline || !view || view.phase !== 'end') return;
        const id = `${GAME}-${controller.game.options.seed}`;
        if (this.recordedId === id) return;
        this.recordedId = id;
        if (view.solo) {
            this.freshStats();
            this.soloUpdated = recordSolo(this.stats, view.players[0]);
            this.keepStats();
            recordResult({ game: GAME, id, outcome: null });
        } else if (controller.humans === 1) {
            recordResult({ game: GAME, id, outcome: outcomeFromWinners(view.winners, view.you, view.players.length) });
        }
    }

    showResult() {
        if (this.lookedAt && this.lookedAt === this.controller) return; // 盤を見ている間は、出し直さない
        const view = this.view;
        this.recordLocalResult(view);
        if ($('#result').open) return;
        if (view.solo) this.showSoloResult(view);
        else this.showTurnsResult(view);
        $('#result').showModal();
    }

    showSoloResult(view) {
        const p = view.players[0];
        const updated = this.soloUpdated ?? {};
        music.play(updated.score || updated.streak ? 'win' : 'notify');
        $('#result-title').textContent = 'ゲーム終了';
        $('#result-note').textContent = view.reason === 'lives' ? 'ライフがなくなりました' : '山札を使い切りました';
        const badge = (on) => (on ? '<span class="badge">自己ベスト</span>' : '');
        const rows = [
            ['得点', `<b>${p.score}</b>点`, updated.score],
            ['最高の連続', `<b>${p.best}</b>連続`, updated.streak],
            ['当たり', `<b>${p.correct}</b>回 / ${p.correct + p.misses + p.ties}回`, false]
        ];
        $('#result-list').innerHTML = rows.map(([label, value, best]) =>
            `<li class="${best ? 'winner' : ''}"><span class="r-label">${label}</span><span class="r-count">${value}</span>${badge(best)}</li>`).join('');
    }

    showTurnsResult(view) {
        const you = view.you;
        const draw = view.winners.length > 1;
        const shared = this.shared();      // 1台で交代して遊んだとき
        const won = you !== null && view.winners.includes(you);
        const sound = shared || you === null || draw ? 'notify' : won ? 'win' : 'lose';
        music.play(sound);
        const names = view.winners.map(id => escapeHtml(view.players[id].name)).join('・');
        let title = '結果';
        if (shared) title = draw && view.winners.length === view.players.length ? '引き分け' : `${names}の勝ち`;
        else if (you !== null) title = draw && won ? (view.winners.length === view.players.length ? '引き分け' : '同点で1位') : won ? '勝ちました！' : '負けました';
        $('#result-title').innerHTML = title;
        $('#result-note').textContent = view.reason === 'deck' ? '山札を使い切りました。最高の連続が多い人の勝ちです' : '最高の連続が多い人の勝ちです（同じなら、当たった回数）';
        $('#result-list').innerHTML = view.places.map(({ id, place }) => {
            const p = view.players[id];
            const wins = view.winners.includes(id);
            return `<li class="turns ${wins ? 'winner' : ''} ${id === you && !shared ? 'mine' : ''}">
                <span class="r-place">${place}位</span><span class="r-name">${escapeHtml(p.name)}</span>
                <span class="r-count">最高 <b>${p.best}</b>連続</span>
                <span class="r-sub">当たり ${p.correct}回・外れ ${p.misses}回・引き分け ${p.ties}回</span></li>`;
        }).join('');
    }

    toast(message) {
        const el = $('#toast');
        el.textContent = message;
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
    }
}
