/**
 * 通信簿の画面：戦術を選んで「調べる」→ 苦手な順の一覧 → 相手を押して、直す・ヒントを探す・挑む
 * 画面を離れたら計算を止める
 */

import { cardFoes, cardJobs, emptyTally, addGames, played, rate, weakestFirst, contentOf, previousOf, saveCard, CARD_SEEDS } from './card.js';
import { runJobs } from './league-run.js';
import { loadProgress } from './stages.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** deps: { tactic()（選んでいる戦術）, options(), pick(value), act('edit'|'hint'|'fight', stageId), sound(name) } */
export function createCardScreen({ tactic, options, pick, act, sound }) {
    let result = null; // { sig, rows, previous, finished, total, done }
    let job = null;
    let startedAt = -Infinity; // 調べ始めた時刻。同じ場所に「止める」が出るので、二度押しは受けない
    let opened = null; // 押して開いている相手の id

    const signature = () => JSON.stringify([contentOf(tactic()), tactic().name, cardFoes(loadProgress()).map((s) => s.id)]);

    function leave() {
        job?.stop();
        job = null;
        if (result && !result.finished) result = null;
    }

    function render() {
        const running = Boolean(job);
        $('card-start').hidden = running;
        $('card-start').textContent = result ? 'もう一度調べる' : '調べる';
        $('card-stop').hidden = !running;
        $('card-bar').hidden = $('card-done').hidden = !running;
        if (running) {
            $('card-bar').max = result.total;
            $('card-bar').value = result.done;
            $('card-done').textContent = `${result.total * 2} 戦のうち ${result.done * 2} 戦`;
        }
        $('card-list').innerHTML = result ? weakestFirst(result.rows).map((r) => {
            const value = rate(r.tally);
            const before = result.previous?.[r.id];
            const diff = result.finished && before ? value - rate(before) : null;
            const t = r.tally;
            return `<li><button type="button" class="card-row" data-foe="${r.id}" aria-expanded="${opened === r.id}">
                    <span class="info"><b>${r.no}. ${esc(r.title)}</b><span>${esc(r.who)}</span></span>
                    <span class="score"><b>${value === null ? '…' : `${value}%`}</b><span>${played(t) ? `${t.wins}勝${t.losses}敗${t.draws ? `${t.draws}分` : ''}` : ''}</span></span>
                    <span class="diff${diff > 0 ? ' up' : diff < 0 ? ' down' : ''}">${diff === null ? '' : diff > 0 ? `+${diff}` : diff === 0 ? '±0' : diff}</span>
                </button>${opened === r.id ? `<div class="card-actions">
                    <button type="button" class="secondary small" data-act="edit" data-id="${r.id}">直す</button>
                    <button type="button" class="secondary small" data-act="hint" data-id="${r.id}">ヒントを探す</button>
                    <button type="button" class="primary small" data-act="fight" data-id="${r.id}">挑む</button></div>` : ''}</li>`;
        }).join('') : '';
        $('card-diff').hidden = !(result?.finished && result.previous);
    }

    function show() {
        $('card-tactic').innerHTML = options();
        if (result && result.sig !== signature()) result = null; // 戦術や相手が変わったら、調べ直す
        render();
    }

    function start() {
        if (job) return;
        const mine = tactic();
        const foes = cardFoes(loadProgress());
        const jobs = cardJobs(foes.length);
        const content = contentOf(mine);
        const current = result = {
            sig: signature(), previous: previousOf(mine.name, content), finished: false, total: jobs.length, done: 0,
            rows: foes.map((s) => ({ id: s.id, no: s.no, title: s.title, who: s.who, tally: emptyTally() }))
        };
        opened = null;
        startedAt = performance.now();
        sound('select');
        job = runJobs([mine, ...foes.map((s) => s.tactic)], jobs, (games) => {
            addGames(current.rows[current.done % foes.length].tally, games);
            current.done++;
            if (current.done < current.total) {
                // 一覧は、全員と1回ずつ戦うごとに書き換える（押す行が、すぐには動かないように）
                if (current.done % foes.length === 0) render();
                else { $('card-bar').value = current.done; $('card-done').textContent = `${current.total * 2} 戦のうち ${current.done * 2} 戦`; }
                return;
            }
            current.finished = true;
            job.stop();
            job = null;
            saveCard(mine.name, content, current.rows);
            render();
            sound('gain');
        }, (message) => {
            leave();
            render();
            $('card-done').textContent = message;
            $('card-done').hidden = false;
            sound('error');
        });
        render();
    }

    $('card-note').textContent = `今開いている勝ち抜きの相手と、${CARD_SEEDS.length * 2} 戦ずつ戦います（左右を入れ替えながら）。本番の3戦とは別の戦いで、星・しばり・指揮の印には数えません。`;
    $('card-tactic').addEventListener('change', (e) => { pick(e.target.value); leave(); result = null; render(); sound('select'); });
    $('card-start').addEventListener('click', start);
    $('card-stop').addEventListener('click', (event) => { if (event?.detail > 0 && performance.now() - startedAt < 450) return; job?.stop(); job = null; render(); sound('cancel'); });
    $('card-list').addEventListener('click', (event) => {
        const action = event.target.closest('[data-act]');
        if (action) { act(action.dataset.act, action.dataset.id); return; }
        const id = event.target.closest('[data-foe]')?.dataset.foe;
        if (!id) return;
        opened = opened === id ? null : id;
        render();
        sound('select');
    });

    return { show, leave };
}
