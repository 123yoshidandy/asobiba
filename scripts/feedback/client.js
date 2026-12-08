// 要望・不具合のページ（/feedback/）の JS。POST /feedback に送る（server/src/feedback.js）。docs/feedback.md
// ?game=<ゲームの名前> でゲームから開くと、そのゲームの要望・不具合になる。?api=<URL> で送り先を変えられる（手元のテスト用）

export const LIMITS = { title: 100, body: 4000, contact: 100 };
const GAME_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const KIND_VALUES = ['bug', 'request', 'other'];

// 入力欄の値を、送る本文にする。タイトルがなければ文字の理由（なければ null と本文）
export function buildPayload({ title = '', body = '', kind = 'other', contact = '', game = '', website = '' }) {
    const payload = {
        title: title.trim().slice(0, LIMITS.title),
        body: body.trim().slice(0, LIMITS.body),
        kind: KIND_VALUES.includes(kind) ? kind : 'other',
        contact: contact.trim().slice(0, LIMITS.contact),
        game: GAME_NAME.test(game) ? game : '',
        website
    };
    return payload.title ? { error: null, payload } : { error: 'タイトルを書いてください', payload };
}

// 送る。{ ok, message }。通信できない・断られたときは ok: false（入力は消さずに、もう一度送れるようにする）
export async function submitFeedback(apiUrl, payload, fetchImpl = fetch) {
    try {
        const response = await fetchImpl(`${apiUrl.replace(/\/+$/, '')}/feedback`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (response.ok) return { ok: true, message: '送りました。ありがとうございます。30分ほどで GitHub の Issue になります。' };
        const detail = await response.json().then((json) => json.error, () => '');
        return { ok: false, message: detail || `送れませんでした（${response.status}）。あとでもう一度お試しください。` };
    } catch {
        return { ok: false, message: '通信できませんでした。電波のよいところで、もう一度お試しください。' };
    }
}

async function gameName(game) {
    try {
        const response = await fetch(`../${game}/manifest.webmanifest`);
        const { name } = await response.json();
        return typeof name === 'string' && name ? name : game;
    } catch {
        return game;
    }
}

function init() {
    const params = new URLSearchParams(location.search);
    const apiUrl = (params.get('api') || document.documentElement.dataset.api).replace(/\/+$/, '');
    const game = GAME_NAME.test(params.get('game') ?? '') ? params.get('game') : '';
    const form = document.getElementById('feedback-form');
    const status = document.getElementById('status');
    const send = document.getElementById('send');
    const back = document.getElementById('back');
    if (game) {
        back.href = `../${game}/`;
        back.textContent = 'ゲームにもどる';
        gameName(game).then((name) => {
            document.getElementById('game-name').textContent = name;
            document.getElementById('game-row').hidden = false;
        });
    }
    for (const [id, max] of [['title', LIMITS.title], ['body', LIMITS.body], ['contact', LIMITS.contact]]) {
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
            title: form.elements.title.value, body: form.elements.body.value, kind, contact: form.elements.contact.value,
            game, website: form.elements.website.value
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
            form.reset();
            for (const id of ['title', 'body', 'contact']) form.elements[id].dispatchEvent(new Event('input'));
        }
        send.disabled = false;
    });
}

if (typeof document !== 'undefined') init();
