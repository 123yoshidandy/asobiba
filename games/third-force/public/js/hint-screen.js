/**
 * ヒントの窓：直し方を探している間の進み具合と「やめる」、勧めの表示と「直しを入れる」
 * 探すたびに Worker を1つ作り、やめる・窓を閉じるで止める
 */

import { advise, adviceKey, createAdviceSlot, runSliced } from './cpu-suggest.js';
import { conditionText } from './challenges.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const record = (t) => `${t.wins}勝${t.losses}敗${t.draws ? `${t.draws}分` : ''}`;

/**
 * deps: { editor, rival()（{ name, tactic }）, condition()（しばりの条件か null）, toast(text), sound(name) }
 */
export function createHintScreen({ editor, rival, condition, toast, sound }) {
    const slot = createAdviceSlot();
    let job = null;
    let shownAt = 0; // 「入れる」を出した時刻。押すつもりのない2度目のタップを受けない

    function stop() {
        if (!job) return;
        job.cancelled = true;
        job.worker?.terminate();
        job = null;
    }

    function search(current, tactic, opponent, cond, onProgress) {
        const here = () => runSliced(advise(tactic, opponent, cond), current, onProgress);
        let worker;
        try { worker = new Worker(new URL('./hint-worker.js', import.meta.url), { type: 'module' }); } catch { return here(); }
        current.worker = worker;
        return new Promise((resolve, reject) => {
            const end = () => { worker.terminate(); current.worker = null; };
            worker.addEventListener('message', ({ data }) => {
                if (current.cancelled) return;
                if (data.progress) { onProgress(data.progress); return; }
                end();
                if (data.error) reject(new Error(data.error));
                else resolve(data.result);
            });
            // Worker でモジュールを読めない環境では、こちらで少しずつ進める
            worker.addEventListener('error', (event) => { event.preventDefault?.(); end(); here().then(resolve, reject); });
            worker.postMessage({ id: 1, type: 'advise', tactic, opponent, condition: cond });
        });
    }

    function finish(html, found) {
        $('hint-body').innerHTML = html;
        $('hint-apply').hidden = !found;
        $('hint-close').textContent = '閉じる';
        shownAt = performance.now();
    }

    async function open() {
        let tactic;
        try { tactic = editor.normalized(); } catch (error) { toast(error.message); sound('error'); return; }
        const { name, tactic: opponent } = rival();
        const cond = condition();
        stop();
        slot.clear();
        const current = job = { cancelled: false, worker: null };
        $('hint-body').innerHTML = `<p class="import-text">「${esc(name)}」を相手に、1か所の直し方を探しています…</p>
            ${cond ? `<p class="note">しばり（${esc(conditionText(cond))}）を守る直しだけを探します</p>` : ''}
            <progress id="hint-progress" class="hint-progress" max="1" value="0" aria-label="進み具合"></progress>
            <p id="hint-count" class="note">準備しています</p>`;
        $('hint-apply').hidden = true;
        $('hint-close').textContent = 'やめる';
        $('hint-dialog').showModal();
        sound('select');
        try {
            const result = await search(current, tactic, opponent, cond, ({ done, total }) => {
                if (current.cancelled) return;
                $('hint-progress').max = total;
                $('hint-progress').value = done;
                $('hint-count').textContent = `${total} 戦のうち ${done} 戦`;
            });
            if (current.cancelled || !result) return;
            job = null;
            if (result.status === 'blocked') {
                finish('<p class="import-text">しばりの条件に合わない行があります。先に直してから、もう一度押してください。</p>', false);
                return;
            }
            if (result.status !== 'found') {
                finish(`<p class="import-text">「${esc(name)}」への勝ちが増える直し方は、1か所では見つかりませんでした。2か所以上を変えるか、「行ごとの働き」を見て組み直してみよう。</p>`, false);
                return;
            }
            const { change, before, after, games } = result;
            slot.put(change, adviceKey(tactic, opponent, cond));
            finish(`<p class="import-text">「${esc(name)}」を相手に、直すならここ：</p>
                <ul class="hint-line"><li><b>${esc(change.text)}</b>${change.detail ? `<small>${esc(change.detail)}</small>` : ''}</li></ul>
                <p class="import-text">確かめの${games}戦<br>直す前：${record(before)}<br>直した後：${record(after)}</p>
                <p class="note">本番とは別の戦いで確かめた成績です。</p>`, true);
            sound('notify');
        } catch (error) {
            if (current.cancelled) return;
            job = null;
            finish(`<p class="import-text">${esc(error.message)}</p>`, false);
        }
    }

    function apply() {
        if (performance.now() - shownAt < 450) return;
        let tactic;
        try { tactic = editor.normalized(); } catch (error) { toast(error.message); sound('error'); return; }
        const change = slot.take(tactic, rival().tactic, condition());
        $('hint-apply').hidden = true;
        if (!$('hint-dialog').open) return;
        $('hint-dialog').close();
        if (!change) { toast('戦術か相手が変わりました。もう一度「ヒント」を押してください'); return; }
        editor.applyHint(change);
        sound('place');
    }

    function close() {
        stop();
        slot.clear();
        if ($('hint-dialog').open) $('hint-dialog').close();
    }

    $('hint').addEventListener('click', open);
    $('hint-apply').addEventListener('click', apply);
    $('hint-close').addEventListener('click', () => { close(); sound('cancel'); });
    // 戻るボタンや Esc で閉じたときも、探すのをやめる
    $('hint-dialog').addEventListener('close', () => { stop(); slot.clear(); });

    return { open, close };
}
