// packages/clock 1.0.7 からコピーしたファイル。ここでは直さず、packages/clock で直してから同期する
/**
 * 持ち時間の画面（DOM を使う部分）。元は packages/clock。各ゲームの public/js/ へ写して使う（scripts/sync.mjs）
 * - paintClocks：時計の数字を描き直し、残り10秒の知らせと、オンラインの時間切れの確かめをする
 * - withClockUI：UI のクラスを包み、タイトル画面の持ち時間の選択・対局の時計・時間切れの表示・遊び方を足す
 */

import { reading, isLow, formatClock } from './clock.js';
import { FISCHER_PRESETS } from './clock-kit.js';
import { loadJson, saveJson } from './safe-storage.js';

const CLOCK_TICK_MS = 100;
const FLAG_PING_MS = 1000;   // オンラインで時計が0になったあと、サーバーに時間切れを確かめてもらう間隔

// blur でも止める対局：持ち時間の時計が進んでいて（clockSeat）、人が1人以上いる（players）
const stopsOnBlur = (game) => Boolean(game) && (game.clockSeat?.() ?? null) !== null && game.players.some(p => !p.isCPU);

// ロビーの設定の持ち時間
export const clockSetting = (presets = FISCHER_PRESETS) => ({
    key: 'clock',
    label: '持ち時間',
    options: Object.entries(presets).map(([value, preset]) => ({ value, label: preset.label }))
});

/**
 * [data-clock-seat] の要素に、残りの時間を出す
 * state：知らせの音と ping の間隔を覚えておくオブジェクト（UI ごとに1つ）。notify()：自分の時計が残り10秒になったら、手番ごとに1回呼ぶ
 */
export function paintClocks(view, controller, state, notify, turnKey = `${view?.ply}`) {
    if (!view?.clock || !controller) return;
    const { config, sides, running, startedAt } = view.clock;
    const now = controller.isOnline ? controller.net.serverNow() : controller.clockNow();
    const elapsed = running !== null && startedAt !== null ? Math.max(0, now - startedAt) : 0;
    let runningRead = null;
    document.querySelectorAll('[data-clock-seat]').forEach(el => {
        const seat = Number(el.dataset.clockSeat);
        const read = reading(config, sides[seat], seat === running ? elapsed : 0);
        if (seat === running) runningRead = read;
        // 秒読みが2回以上の設定では、残りの回数も出す（時間切れのあとは出さない）
        const count = read.byoyomi && config.periods > 1 && read.periods > 0 ? `×${read.periods}` : '';
        const text = `${formatClock(read.shown)}${count}`;
        if (el.textContent !== text) el.textContent = text;
        el.classList.toggle('running', seat === running && !view.over);
        el.classList.toggle('low', !view.over && isLow(read) && (seat === running || read.total === 0));
        el.classList.toggle('paused', seat === running && Boolean(view.clockPaused));
    });
    if (running === null || view.over || !runningRead) return;
    // 自分の時計（2人で遊ぶときは手番の人の時計）の知らせ
    const you = view.you === undefined ? view.seat : view.you; // 自分の席を seat で持つゲームもある
    const mine = view.twoPlayers || you === null || you === undefined || running === you;
    const key = `${turnKey}:${running}:${startedAt}`;
    if (mine && isLow(runningRead) && runningRead.total > 0 && state.lowWarned !== key) {
        state.lowWarned = key;
        notify();
    }
    // オンラインで時計が0になったら、サーバーに時間切れを確かめてもらう（相手が操作しないときも終わるように）
    if (controller.isOnline && runningRead.total === 0 && Date.now() - (state.lastFlagPing ?? 0) >= FLAG_PING_MS) {
        state.lastFlagPing = Date.now();
        controller.net.ping();
    }
}

const STYLE = `
.clock-setting { display: flex; flex-direction: column; align-items: center; gap: 4px; margin: 0 auto; }
.clock-caption { font-size: 13px; font-weight: 700; opacity: .75; }
.clock-setting .segmented.clocks { display: inline-grid; grid-template-columns: repeat(3, auto); }
.clock-setting .segmented.clocks button { height: 32px; min-height: 0; padding: 0 12px; font-size: 14px; white-space: nowrap; }
.game-clock { flex: none; margin-left: auto; padding: 1px 6px; border-radius: 6px; background: rgba(0, 0, 0, .3); color: #fff;
    font: 700 15px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
.game-clock.running { background: #1f6f43; }
.game-clock.low { background: #b42318; }
.game-clock.paused { opacity: .5; }
`;

function injectStyle() {
    if (document.getElementById('clock-ui-style')) return;
    const style = document.createElement('style');
    style.id = 'clock-ui-style';
    style.textContent = STYLE;
    document.head.prepend(style);
}

export const clockHelp = (presets = FISCHER_PRESETS) => {
    const byoyomi = Object.values(presets).some(p => p.clock?.byoyomi);
    const added = byoyomi
        ? '<strong>3分+10秒</strong>・<strong>10分+30秒</strong>は、持ち時間を使い切ったあと、1手10秒・30秒の<strong>秒読み</strong>になります。'
        : '<strong>3分+2秒</strong>・<strong>5分+5秒</strong>は、1手指すたびに2秒・5秒が足されます（フィッシャー方式）。相手がパスになる手のように、指したあとも自分の番が続くときは足されません。';
    return `<h3 data-tab="持ち時間">持ち時間</h3>
<p>タイトル画面（オンラインはロビー）で選べます（はじめは、なし）。<strong>切れ負け</strong>（3分・5分・10分）は、持ち時間を使い切ると負けです。${added}</p>
<p>時計は手番の側の分が減ります。残り10秒で赤くなり、音で知らせます。CPU 戦では、アプリを閉じている間は時計が止まります（オンラインでは止まりません）。「続きから」と待ったでは、その手番の分は数え直します。</p>`;
};

/**
 * UI のクラスを包む。UI は controller・view を持ち、タイトル画面が #screen-title .buttons、遊び方が #help-body のゲーム
 * game：ゲームのフォルダ名（選んだ持ち時間の保存に使う）。seats：席ごとの表示（data-seat を持つ要素）の選び方。時計はその中に足す
 * notify()：残り10秒の知らせの音
 */
export function withClockUI(Base, { game, presets = FISCHER_PRESETS, seats = '#players [data-seat]', notify = () => {} }) {
    const key = `${game}.clock`;
    const startKey = `${key}.start`; // 対局を始めたときの持ち時間の控え（「もう一度」で使う）
    const load = () => {
        const saved = loadJson(key, 'none');
        return Object.hasOwn(presets, saved) ? saved : 'none';
    };
    return class ClockedUI extends Base {
        constructor(...args) {
            super(...args);
            injectStyle();
            this.clockState = {};
            this.mountClockPicker();
            const help = document.querySelector('#help-body');
            if (help && !help.querySelector('[data-tab="持ち時間"]')) help.insertAdjacentHTML('beforeend', clockHelp(presets));
            setInterval(() => this.tickClocks(), CLOCK_TICK_MS);
            // 隠れたときはどの対局も止める。窓が見えたまま操作がほかに移ったとき（blur）は、持ち時間を使う対局だけ
            // （持ち時間なしや CPU どうしは、横に置いて眺められるように進める）。両方届いても、止めるのも再開も1回
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) this.leaveScreen();
                else this.resumeWhenClosed();
            });
            window.addEventListener('blur', () => { if (stopsOnBlur(this.controller?.game)) this.leaveScreen(); });
            window.addEventListener('focus', () => this.resumeWhenClosed());
        }

        leaveScreen() {
            if (this.away) return;
            this.away = true;
            this.controller?.pause?.();
        }

        // 遊び方などの窓が開いている間は再開せず、閉じたときに再開する
        resumeWhenClosed() {
            if (!this.away || document.hidden) return;
            const dialog = document.querySelector('dialog[open]');
            if (dialog) {
                if (this.waitingClose) return;
                this.waitingClose = true;
                dialog.addEventListener('close', () => {
                    this.waitingClose = false;
                    this.resumeWhenClosed();
                }, { once: true });
                return;
            }
            this.away = false;
            this.controller?.resume?.();
        }

        // 遊び方を画面の側で入れるゲームは、入れ直すたびに足す
        renderHelp(...args) {
            super.renderHelp?.(...args);
            document.querySelector('#help-body')?.insertAdjacentHTML('beforeend', clockHelp(presets));
        }

        // 新しい対局を始めるときの持ち時間（なければ {}）
        clockOptions() {
            const clock = presets[this.sameClock ?? load()].clock;
            return clock ? { clock: { ...clock } } : {};
        }

        withClockSetup(setup) {
            if (!setup || setup.commands) return setup;
            const options = { ...setup.options };
            delete options.clock; // 前の対局の設定から始めるゲームでも、持ち時間はここで決める
            saveJson(startKey, this.sameClock ?? load());
            return { ...setup, options: { ...options, ...this.clockOptions() } };
        }

        // 結果の「もう一度」：終わった対局を始めたときの持ち時間で始める（タイトルの選びは変えない。控えがなければタイトルの選び）
        playAgain(...args) {
            const used = loadJson(startKey, null);
            this.sameClock = typeof used === 'string' && Object.hasOwn(presets, used) ? used : null;
            try {
                return super.playAgain?.(...args);
            } finally {
                this.sameClock = null;
            }
        }

        // 対局を始める関数の名前は、ゲームによって startGame か start
        startGame(setup, ...args) {
            return super.startGame?.(this.withClockSetup(setup), ...args);
        }

        start(setup, ...args) {
            return super.start?.(super.startGame ? setup : this.withClockSetup(setup), ...args);
        }

        render(...args) {
            super.render?.(...args);
            this.tickClocks();
        }

        mountClockPicker() {
            const buttons = document.querySelector('#screen-title .buttons') ?? document.querySelector('#start')?.parentElement;
            if (!buttons || document.querySelector('#clock')) return;
            const box = document.createElement('div');
            box.className = 'clock-setting';
            box.innerHTML = `<span class="clock-caption">持ち時間</span><div id="clock" class="segmented clocks" role="radiogroup" aria-label="持ち時間">${
                Object.entries(presets).map(([value, preset]) => `<button type="button" role="radio" data-value="${value}">${preset.label}</button>`).join('')}</div>`;
            const mark = () => box.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === load())));
            box.addEventListener('click', (event) => {
                const button = event.target.closest('button[data-value]');
                if (!button) return;
                saveJson(key, button.dataset.value);
                mark();
            });
            buttons.before(box);
            mark();
        }

        // 席の表示に時計を足して、数字を描き直す
        tickClocks() {
            const view = this.view;
            document.querySelectorAll(seats).forEach(el => {
                const clock = el.querySelector(':scope > .game-clock');
                if (!view?.clock) clock?.remove();
                else if (!clock) {
                    const span = document.createElement('span');
                    span.className = 'game-clock';
                    span.dataset.clockSeat = el.dataset.seat;
                    el.append(span);
                }
            });
            paintClocks(view, this.controller, this.clockState, notify);
        }

        // 時間切れで終わったときは、理由の行を差し替える
        showResult(...args) {
            super.showResult(...args);
            const view = this.view ?? this.controller?.getView();
            if (view?.timedOut === null || view?.timedOut === undefined) return;
            const text = document.querySelector('#result-text, #result-detail');
            const name = view.players?.[view.timedOut]?.name;
            if (text) text.textContent = name ? `${name}の時間切れ` : '時間切れ';
        }
    };
}
