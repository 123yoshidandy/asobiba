/**
 * 挑戦状の窓：戦術を選ぶ → 3戦の結果（1戦ずつ見られる） → 直す・もう一度
 * 受け取った戦術は、一覧に入れずにここで持つ。星・印・成績には数えない
 */

import { playDuel, tallyDuel, DUEL_GAMES } from './duel.js';
import { sameTactic } from './edit-state.js';
import { MAX_SAVED } from './storage.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DOUBLE_TAP_MS = 450; // 結果が出た直後のタップは数えない

/** deps: { tactic(), options(), pick(value), edit(相手, 戻る画面), saved(相手), save(相手), share(自分の戦術), watch(対戦), leave(戻る画面), sound(name) } */
export function createDuelScreen({ tactic, options, pick, edit, saved, save, share, watch, leave, sound }) {
    let state = null; // { foe, back, mine, games, justSaved, full, failed }
    let shownAt = 0;

    function show() {
        const dialog = $('duel-dialog');
        if (!dialog.open) dialog.showModal();
        shownAt = performance.now();
    }

    // 受け取った戦術の保存。同じ中身が一覧にあれば、保存済み
    function saveButton() {
        const done = saved(state.foe);
        // 知らせ（toast）は窓の下に隠れるので、保存できないことはボタンに出す
        const label = state.failed ? '保存できません（一覧の「共有」で控えて）' : state.justSaved ? '保存しました' : done ? '保存済み' : state.full ? `保存は${MAX_SAVED}個まで` : '相手の戦術を保存';
        return `<button type="button" class="tertiary" data-duel="save"${done || state.full || state.failed ? ' disabled' : ''}>${label}</button>`;
    }

    // 相手と同じ中身（名前だけ違う）の戦術は、返事にしない
    const replyButton = () => (sameTactic(state.mine, { ...state.foe, name: state.mine.name })
        ? '' : '<button type="button" class="secondary" data-duel="reply">この戦術で返事を送る</button>');

    function renderSetup() {
        $('duel-title').textContent = '挑戦状';
        $('duel-title').classList.remove('win');
        $('duel-body').innerHTML = `<p class="import-text">「${esc(state.foe.name)}」（${state.foe.rules.length}行）と${DUEL_GAMES}戦します。左右の席と戦いの展開は、2つの戦術の中身で決まります（同じ組なら、いつも同じ結果）。成績や星には数えません。</p>
            <div class="row"><label class="row-label" for="duel-tactic">戦術</label><select id="duel-tactic" class="select">${options()}</select></div>`;
        $('duel-buttons').innerHTML = `<button type="button" class="primary" data-duel="go">挑む（${DUEL_GAMES}戦）</button>
            <button type="button" class="secondary" data-duel="edit">戦術を直す</button>
            ${saveButton()}
            <button type="button" class="tertiary" data-duel="close">閉じる</button>`;
    }

    function renderResult() {
        const { wins, losses, draws } = tallyDuel(state.games);
        $('duel-title').textContent = wins > losses ? '勝ち越し！' : wins < losses ? '負け越し' : '五分';
        $('duel-title').classList.toggle('win', wins > losses);
        const rows = state.games.map((g, i) => `<li><span class="${g.result > 0 ? 'won' : 'lost'}">第${i + 1}戦 ${g.result > 0 ? '勝利' : g.result < 0 ? '敗北' : '引き分け'}</span>
            <small>${Math.max(0, g.life[0])} 対 ${Math.max(0, g.life[1])}</small>
            <button type="button" class="tertiary small" data-watch="${i}" aria-label="第${i + 1}戦を見る">見る</button></li>`).join('');
        $('duel-body').innerHTML = `<p class="result-life">「${esc(state.foe.name)}」に ${wins}勝${losses}敗${draws ? `${draws}分` : ''}（${esc(state.mine.name)}）</p><ul class="stage-games">${rows}</ul>`;
        $('duel-buttons').innerHTML = `<button type="button" class="primary" data-duel="edit">戦術を直す</button>
            <button type="button" class="secondary" data-duel="again">戦術を選び直す</button>
            ${replyButton()}
            ${saveButton()}
            <button type="button" class="tertiary" data-duel="close">閉じる</button>`;
    }

    // 受け取った画面や、エディタから戻ったとき
    function open(foe, back) {
        state = { foe, back, mine: null, games: null, justSaved: false, full: false, failed: false };
        renderSetup();
        show();
    }

    // 見ていた1戦が終わったとき（「結果を見る」で開き直すときも）
    function showResult() {
        if (!state?.games) return;
        renderResult();
        show();
    }

    function close() {
        $('duel-dialog').close();
    }

    $('duel-dialog').addEventListener('change', (event) => {
        if (event.target.id !== 'duel-tactic') return;
        pick(event.target.value);
        sound('select');
    });
    $('duel-dialog').addEventListener('click', (event) => {
        if (!state || (event.detail > 0 && performance.now() - shownAt < DOUBLE_TAP_MS)) return;
        const index = event.target.closest('[data-watch]')?.dataset.watch;
        if (index !== undefined) {
            const game = state.games[Number(index)];
            close();
            const names = game.seat === 0 ? [state.mine.name, state.foe.name] : [state.foe.name, state.mine.name];
            watch({ tactics: game.tactics, seed: game.seed, mySide: game.seat, names, number: Number(index) + 1 });
            return;
        }
        const action = event.target.closest('[data-duel]')?.dataset.duel;
        if (action === 'go') {
            state.mine = tactic();
            state.games = playDuel(state.mine, state.foe);
            const { wins, losses } = tallyDuel(state.games);
            sound(wins > losses ? 'win' : wins < losses ? 'lose' : 'notify');
            renderResult();
            show();
        } else if (action === 'save') {
            const result = save(state.foe); // true 保存した・false 上限・'failed' 書けなかった
            if (result === 'failed') state.failed = true;
            else if (result) state.justSaved = true;
            else state.full = true;
            // 開いている方を描き直す
            if ($('duel-buttons').innerHTML.includes('data-duel="go"')) renderSetup();
            else renderResult();
        } else if (action === 'reply') {
            share(state.mine); // 共有の窓は上に重なる。閉じると、この結果に戻る
        } else if (action === 'again') {
            renderSetup();
            sound('select');
        } else if (action === 'edit') {
            const { foe, back } = state;
            close();
            edit(foe, back);
        } else if (action === 'close') {
            close();
            sound('cancel');
            leave(state.back);
        }
    });

    return { open, showResult };
}
