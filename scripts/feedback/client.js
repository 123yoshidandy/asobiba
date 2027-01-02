// 要望・不具合のページ（/feedback/）の JS。POST /feedback に送る（server/src/feedback.js）。docs/feedback.md
// ?embed=1 はゲームの上のダイアログ（iframe）に入れるときで、送れたら親に知らせる（親が閉じる）。
// ?game=<ゲームの名前> でゲームから開くと、「このゲーム（ゲーム名）／全般」の2択が出る（既定はこのゲーム）。?game= がなければ、選ぶ欄は出さず全般として送る（game なし。#131）。?api=<URL> で送り先を変えられる（手元のテスト用。ページか送り先が手元（localhost）のときだけ使う）

export const LIMITS = { title: 100, body: 4000 };
const GAME_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const KIND_VALUES = ['bug', 'request', 'other'];
const NAME_KEY = 'netplay.name'; // ロビー・ログインと同じ名前の置き場（packages/netplay-kit/client/user-stats.js の NAME_KEY と同じ。ページには写しだけ置くので、ここに書く）
const MAX_NAME_LENGTH = 12;

// 入力欄の値を、送る本文にする。タイトルがなければ文字の理由（なければ null と本文）
export function buildPayload({ title = '', body = '', kind = 'other', game = '', website = '', name = '' }) {
    const payload = {
        title: title.trim().slice(0, LIMITS.title),
        body: body.trim().slice(0, LIMITS.body),
        kind: KIND_VALUES.includes(kind) ? kind : 'other',
        game: GAME_NAME.test(game) ? game : '',
        name: String(name ?? '').trim().slice(0, MAX_NAME_LENGTH),
        website
    };
    return payload.title ? { error: null, payload } : { error: 'タイトルを書いてください', payload };
}

// 利用者が自分で付けた表示名（ログイン・ロビーの名前）。なければ ''
export function savedName() {
    try {
        return localStorage.getItem(NAME_KEY) ?? '';
    } catch {
        return '';
    }
}

// 送る。{ ok, message }。通信できない・断られたときは ok: false（入力は消さずに、もう一度送れるようにする）
export async function submitFeedback(apiUrl, payload, fetchImpl = fetch, timeoutMs = 15000) {
    // 送り先が空（online-url.js の DEPLOYED_STATS_URL を '' にした）ときは送らない
    if (!apiUrl) return { ok: false, message: 'いまは送れません。あとでもう一度お試しください。' };
    // 返事が来ないままだと「送る」が押せないので打ち切る
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
        const response = await fetchImpl(`${apiUrl.replace(/\/+$/, '')}/feedback`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: abort.signal
        });
        if (response.ok) return { ok: true, message: '送りました。ありがとうございます。' };
        const detail = await response.json().then((json) => json.error, () => '');
        return { ok: false, message: detail || `送れませんでした（${response.status}）。あとでもう一度お試しください。` };
    } catch {
        // 打ち切ったときは、サーバーには届いているかもしれない
        if (abort.signal.aborted) return { ok: false, message: '返事がなく、送れたか確かめられませんでした。届いているかもしれません。必要なら、少し待ってからもう一度お送りください。' };
        return { ok: false, message: '通信できませんでした。電波のよいところで、もう一度お試しください。' };
    } finally {
        clearTimeout(timer);
    }
}

const isLocalHost = (hostname) => ['localhost', '127.0.0.1'].includes(hostname);

// 送り先。?api= は、ページが手元（localhost）か、値が手元のときだけ使う（公開したページのリンクで、要望をよそに送らせない）
export function resolveApiUrl({ search = '', hostname = '', deployed = '' } = {}) {
    const override = new URLSearchParams(search).get('api');
    let use = false;
    if (override) {
        try {
            use = isLocalHost(hostname) || isLocalHost(new URL(override).hostname);
        } catch {
            use = false;
        }
    }
    return (use ? override : deployed).replace(/\/+$/, '');
}

function init() {
    const params = new URLSearchParams(location.search);
    const apiUrl = resolveApiUrl({ search: location.search, hostname: location.hostname, deployed: document.documentElement.dataset.api });
    const game = GAME_NAME.test(params.get('game') ?? '') ? params.get('game') : '';
    const form = document.getElementById('feedback-form');
    const status = document.getElementById('status');
    const send = document.getElementById('send');
    const back = document.getElementById('back');
    const embedded = params.get('embed') === '1' && window.parent !== window;
    let gameNames = {};
    try { gameNames = JSON.parse(document.documentElement.dataset.games || '{}'); } catch { /* 名前がなければゲームの名前（フォルダ名）を出す */ }
    // ゲームから開いたときだけ、「このゲーム／全般」を選ばせる。「このゲーム」が初期値なので、送ったあとの form.reset() でももどる
    if (game) {
        back.href = `../${game}/`;
        back.textContent = 'ゲームにもどる';
        document.getElementById('scope-game').textContent = `このゲーム（${gameNames[game] || game}）`;
        document.getElementById('scope').hidden = false;
    }
    for (const [id, max] of [['title', LIMITS.title], ['body', LIMITS.body]]) {
        const field = form.elements[id];
        const counter = document.getElementById(`${id}-count`);
        const update = () => { counter.textContent = `${[...field.value].length} / ${max}`; };
        field.addEventListener('input', update);
        update();
    }
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const kind = form.elements.kind.value;
        const { error, payload } = buildPayload({
            title: form.elements.title.value, body: form.elements.body.value, kind,
            game: game && form.elements.scope.value === 'game' ? game : '', website: form.elements.website.value,
            name: savedName()
        });
        status.className = '';
        if (error) {
            status.textContent = error;
            status.className = 'error';
            form.elements.title.focus();
            return;
        }
        send.disabled = true;
        status.textContent = '送っています…';
        const result = await submitFeedback(apiUrl, payload);
        status.textContent = result.message;
        status.className = result.ok ? 'ok' : 'error';
        if (result.ok) {
            if (embedded) parent.postMessage({ type: 'asobiba-feedback-sent' }, '*');
            form.reset();
            for (const id of ['title', 'body']) form.elements[id].dispatchEvent(new Event('input'));
        }
        send.disabled = false;
    });
}

if (typeof document !== 'undefined') init();
