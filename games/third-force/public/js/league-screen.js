/**
 * 総当たりの画面：顔ぶれを選ぶ → 計算（Web Worker。途中で止められる） → 順位と表 → マスを押して1戦を見る
 * 画面を離れたら計算を止める。記録や成績には数えない
 */

import { GAMES_PER_PAIR, MIN_ENTRIES, MAX_ENTRIES, pairsOf, playPair, standings, gameToWatch, sanitizeSelection } from './league.js';
import { BUILTIN, BUILTIN_LIST, builtinTactic } from './cpu-tactics.js';
import { STAGES, loadProgress } from './stages.js';
import { KEYS, store } from './storage.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DOUBLE_TAP_MS = 450; // 結果が出た直後のタップは数えない

/** deps: { rulesets(), watch({ tactics, seed, mySide, names }), edit(tactic, id), sound(name) } */
export function createLeagueScreen({ rulesets, watch, edit, sound }) {
    let selected = [];
    let result = null; // { sig, entries, cells, rows, shownAt }
    let job = null; // { stop() }

    // 選べる戦術。勝ち抜きの相手は、突破したものだけ（ほかは名前も出さない）
    function candidates() {
        const progress = loadProgress();
        return [
            { title: '自分の戦術', items: rulesets().map((r) => ({ ref: r.id, name: r.tactic.name, tactic: r.tactic, own: true })) },
            { title: '組み込みの戦術', items: BUILTIN_LIST.map((l) => ({ ref: `b:${l.id}`, name: BUILTIN[l.id].name, tactic: builtinTactic(l.id) })) },
            { title: '突破した勝ち抜きの相手', items: STAGES.filter((s) => progress[s.id] >= 1).map((s) => ({ ref: `s:${s.id}`, name: s.who, tactic: s.tactic })) }
        ].filter((g) => g.items.length > 0);
    }

    const all = () => candidates().flatMap((g) => g.items);
    const entriesOf = (refs) => { const list = all(); return refs.map((ref) => list.find((e) => e.ref === ref)).filter(Boolean); };
    const signature = (entries) => JSON.stringify(entries.map((e) => [e.ref, e.name, e.tactic]));

    function view(name) {
        for (const id of ['setup', 'progress', 'result']) $(`league-${id}`).hidden = id !== name;
    }

    function renderSetup() {
        $('league-list').innerHTML = candidates().map((g) => `<h3 class="list-head">${g.title}</h3><div class="league-picks">${g.items.map((e) =>
            `<button type="button" data-ref="${esc(e.ref)}" aria-pressed="${selected.includes(e.ref)}"><i aria-hidden="true"></i><span>${esc(e.name)}</span></button>`).join('')}</div>`).join('');
        renderCount();
        view('setup');
    }

    function renderCount() {
        for (const b of $('league-list').querySelectorAll('[data-ref]')) b.setAttribute('aria-pressed', String(selected.includes(b.dataset.ref)));
        const n = selected.length;
        $('league-count').textContent = `${n} / ${MAX_ENTRIES} 個${n < MIN_ENTRIES ? `（${MIN_ENTRIES} 個以上選ぶ）` : `・${pairsOf(n).length} 組 × ${GAMES_PER_PAIR} 戦`}`;
        $('league-start').disabled = n < MIN_ENTRIES;
    }

    function show() {
        const refs = all().map((e) => e.ref);
        selected = sanitizeSelection(store.load(KEYS.league), refs);
        // 戦術を直したあとは、前の結果を出さない
        if (result && signature(entriesOf(result.entries.map((e) => e.ref))) !== result.sig) result = null;
        if (result) renderResult();
        else renderSetup();
    }

    function leave() {
        job?.stop();
        job = null;
    }

    // tactics の全部の組を流す。1組ごとに onGames。Worker が動かなければ、画面の側で1組ずつ流す
    function compute(tactics, onGames, onError) {
        let worker = null;
        let timer = null;
        let count = 0;
        const direct = () => {
            worker?.terminate();
            worker = null;
            const pairs = pairsOf(tactics.length);
            const next = () => {
                try {
                    const [i, j] = pairs[count++];
                    const games = playPair(tactics[i], tactics[j]);
                    if (count < pairs.length) timer = setTimeout(next, 0);
                    onGames(games);
                } catch (error) {
                    onError(error.message);
                }
            };
            timer = setTimeout(next, 0);
        };
        try {
            worker = new Worker(new URL('./league-worker.js', import.meta.url), { type: 'module' });
            worker.addEventListener('message', ({ data }) => {
                if (data.error) { onError(data.error); return; }
                count++;
                onGames(data.games);
            });
            worker.addEventListener('error', () => { if (count === 0) direct(); else onError('計算できませんでした'); });
            worker.postMessage({ tactics });
        } catch {
            direct();
        }
        return { stop: () => { worker?.terminate(); clearTimeout(timer); } };
    }

    function start() {
        const entries = entriesOf(selected);
        if (entries.length < MIN_ENTRIES || job) return;
        const total = pairsOf(entries.length).length;
        const pairs = [];
        const progress = () => {
            $('league-bar').value = pairs.length;
            $('league-done').textContent = `${pairs.length} / ${total} 組`;
        };
        $('league-bar').max = total;
        progress();
        view('progress');
        sound('select');
        job = compute(entries.map((e) => e.tactic), (games) => {
            pairs.push(games);
            progress();
            if (pairs.length < total) return;
            leave();
            result = { sig: signature(entries), entries, ...standings(entries.length, pairs), shownAt: performance.now() };
            renderResult();
            sound('gain');
        }, (message) => {
            leave();
            renderSetup();
            $('league-count').textContent = message;
            sound('error');
        });
    }

    function renderResult() {
        const { entries, cells, rows } = result;
        const record = (c) => `${c.wins}勝${c.losses}敗${c.draws ? `${c.draws}分` : ''}`;
        $('league-ranks').innerHTML = rows.map((r, p) => {
            const worst = r.worst === null ? '全部の相手に全勝' : `苦手：${esc(entries[r.worst].name)}（${record(cells[r.index][r.worst])}）`;
            return `<li><b class="rank">${r.rank}位</b>
                <span class="info"><b>${p + 1}. ${esc(entries[r.index].name)}</b><span>勝ち点 ${r.points}　${record(r)}</span><span>${worst}</span></span>
                ${entries[r.index].own ? `<button type="button" class="tertiary small" data-edit="${esc(entries[r.index].ref)}">直す</button>` : ''}</li>`;
        }).join('');
        const head = rows.map((_, p) => `<th scope="col">${p + 1}</th>`).join('');
        const body = rows.map((r, p) => {
            const line = rows.map((o) => {
                const c = cells[r.index][o.index];
                if (!c) return '<td class="self">－</td>';
                const tone = c.wins > c.losses ? 'won' : c.wins < c.losses ? 'lost' : 'even';
                return `<td><button type="button" class="${tone}" data-i="${r.index}" data-j="${o.index}" aria-label="${esc(entries[r.index].name)} 対 ${esc(entries[o.index].name)} ${record(c)}。1戦を見る"><b>${c.wins}-${c.losses}</b><small>${c.draws ? `分${c.draws}` : tone === 'won' ? '勝ち越し' : tone === 'lost' ? '負け越し' : '五分'}</small></button></td>`;
            }).join('');
            return `<tr><th scope="row"><span>${p + 1}. ${esc(entries[r.index].name)}</span></th>${line}</tr>`;
        }).join('');
        $('league-table').innerHTML = `<tr><th></th>${head}</tr>${body}`;
        view('result');
    }

    $('league-list').addEventListener('click', (event) => {
        const ref = event.target.closest('[data-ref]')?.dataset.ref;
        if (!ref) return;
        if (selected.includes(ref)) selected = selected.filter((r) => r !== ref);
        else if (selected.length < MAX_ENTRIES) selected = [...selected, ref];
        else { sound('error'); return; }
        store.save(KEYS.league, selected);
        renderCount();
        sound('select');
    });
    $('league-start').addEventListener('click', start);
    $('league-stop').addEventListener('click', () => { leave(); renderSetup(); sound('cancel'); });
    $('league-again').addEventListener('click', () => { result = null; renderSetup(); sound('select'); });
    $('league-ranks').addEventListener('click', (event) => {
        const ref = event.target.closest('[data-edit]')?.dataset.edit;
        const entry = rulesets().find((r) => r.id === ref);
        if (entry) edit(entry.tactic, entry.id);
    });
    $('league-table').addEventListener('click', (event) => {
        const b = event.target.closest('[data-i]');
        if (!b || !result || (event.detail > 0 && performance.now() - result.shownAt < DOUBLE_TAP_MS)) return;
        const [a, o] = [result.entries[b.dataset.i], result.entries[b.dataset.j]];
        const game = gameToWatch(result.cells[b.dataset.i][b.dataset.j]);
        const [tactics, names] = game.seat === 0 ? [[a.tactic, o.tactic], [a.name, o.name]] : [[o.tactic, a.tactic], [o.name, a.name]];
        watch({ tactics, names, seed: game.seed, mySide: game.seat });
    });

    return { show, leave };
}
