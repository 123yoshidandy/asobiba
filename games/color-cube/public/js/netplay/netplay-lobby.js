// netplay-kit 1.44.0（8caf51097）からコピーしたファイル。ここでは直さず、netplay-kit で直してから同期する
/**
 * オンライン対戦の入口とロビーの画面（どのゲームでも同じ見た目と流れ）と、ローカル対戦と同じ形のコントローラー
 * 画面は自分で作る（body の下に重ねて出す）。ゲームの側は、始まった・更新された・抜けた、の知らせを受けて盤面を描くだけ
 *
 * 使い方（ゲームの main.js。ES モジュール）:
 *   import { NetplayLobby, resolveOnlineServerUrl } from './netplay/netplay-lobby.js';
 *   const online = new NetplayLobby({
 *       title: 'アズール', game: 'azul',
 *       serverUrl: resolveOnlineServerUrl({ game: 'azul', deployed: DEPLOYED_SERVER_URL }), // null ならオンラインのボタンを隠す
 *       cpuStepDelayMs: 650, allowCpu: true, minPlayers: 2, maxPlayers: 4,
 *       settings: [{ key: 'level', label: 'CPU', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }] }],
 *                 // 複数を選ぶ設定は type: 'multi'（値は選んだ value の配列。options に note・tag を付けられる。下の renderSettings を参照）
 *       onStart: (controller) => { app.controller = controller; showScene('game'); update(); }, // 対戦が始まった（再戦・再接続でも呼ぶ）
 *       onUpdate: () => update(),                 // 対戦中にビューが届いた
 *       onPending: () => update(),                // 操作を送った（返事が届くまで controller.awaitingResponse が true。「送信中…」を出したいとき）
 *       onError: (message) => showNote(message),  // 対戦中に操作を断られた・接続が切れた
 *       onExit: () => showScene('title'),         // 部屋を出た
 *       protocol: 1,                              // 省略可。ゲームの通信の形が前の画面では続けられないほど変わったら、定義の protocol と一緒に上げる
 *       onShowHistory: () => openHistory()        // 省略可。「離れている間に進みました」の知らせに「記録を見る」を付ける
 *   });
 *   online.open();           // 「オンラインで遊ぶ」のボタンで
 *   await online.boot();     // 起動時に1回。招待URL（?room=）か、前回の部屋があれば入る（入ったら true）
 *   online.rematch();        // 結果の「もう一度」で（ロビーを出す。ホストが開始を押すと再戦）
 *   online.confirmLeave();   // 対戦中の「ホーム」で（確認してから部屋を出る）
 *
 * コントローラー（onStart で受け取る）は LocalGameController と同じく getView()・send(command) を持つ
 * hint・pause・resume・stop・undo は何もしない（オンラインではヒントと待ったを出さない。isOnline で見分ける）
 */

import NetplayClient from './netplay-client.mjs';

const LOCAL_SERVER_URL = 'ws://localhost:8787';
const NAME_KEY = 'netplay.name';           // 名前は全ゲームで共有する（同じサイトなので）
const REPLY_TIMEOUT_MS = 8000;             // 操作の返事がこれだけ来なければ、取りこぼしとみなして状態を取り直す
const MAX_NAME_LENGTH = 12;

// 切断した席の通知で［待つ］を押してから、出し直すまで
const TAKEOVER_SNOOZE_MS = 60 * 1000;
const RAISE_INTERVAL_MS = 500; // 出ている知らせが、ゲームの窓の後ろに隠れていないかを見直す間隔
const SLOW_SEND_MS = 1200;        // 対戦中の操作の返事がこれだけ来なければ「送信中…」を出す
const SLOW_BUTTON_MS = 500;       // ロビーのボタンの返事を待つ「送信中…」を出すまで
const PEER_AWAY_DELAY_MS = 3000;  // 相手の切断がこれだけ続いたら知らせる（一瞬の切り替わりでは出さない）
const LEFT_NOTICE_MS = 5000;      // ほかの人が部屋を出た知らせを出している時間
const OFFLINE_SEND_TEXT = 'サーバーとの接続が切れています。つなぎ直しています…';

// 対戦中に抜けた席の扱い（lobby.leaveEffect）ごとの、退出の確認の文と、切断した席を外すボタンの文字。前の版のサーバー（項目がない）は CPU の引き継ぎ
const LEAVE_TEXTS = {
    cpu: { note: '部屋を出ます。対戦中なら、あなたの席は CPU が引き継ぎます。', takeover: 'CPUに替える' },
    forfeit: { note: '部屋を出ます。対戦中なら、あなたの負けになります。', takeover: '相手を負けにする' },
    stop: { note: '部屋を出ます。対戦中なら、あなたはそこまでで対戦を抜けます。', takeover: '対戦から外す' },
    // 自分で出たら負け。切断した席は CPU に替える
    resign: { note: '部屋を出ます。対戦中なら、あなたの負けになります。', takeover: 'CPUに替える' },
    lose: { note: '部屋を出ます。対戦中なら、あなたの負けになります。', takeover: 'CPUに替える' }
};
const forfeitLoser = (lobby) => lobby.players.find(player => player.seat === lobby.forfeit.seat);
const leaveTexts = (lobby) => LEAVE_TEXTS[lobby?.leaveEffect] ?? LEAVE_TEXTS.cpu;

// 接続先：?server= があればそれ、手元（localhost）なら手元のテスト用サーバー、なければ配備先（空なら null：オンラインなし）
// どれにも ?game=<ゲーム> を付ける（1つのサーバーで全ゲームを受け持つため。付いていればそのまま）
export function resolveOnlineServerUrl({ game, deployed = '', local = LOCAL_SERVER_URL } = {}) {
    if (typeof location === 'undefined') return deployed ? withGame(deployed, game) : null;
    const override = NetplayClient.overrideParam('server');
    if (override) return withGame(override, game);
    if (NetplayClient.isLocalPage()) return withGame(local, game);
    return deployed ? withGame(deployed, game) : null;
}

// 配備先の接続先は、サイトの直下の online-url.js に1か所だけ書く（GitHub Pages では /asobiba/online-url.js）
// - ゲームの js/netplay/ から見て3つ上。ビルドなしの手元（ゲームの public/ だけを配る）にはないので、なくても止まらず「配備先なし」になる
// - 普通の <script> でも読めるように、export はなく globalThis.DEPLOYED_SERVER_URL に入れる（mine-blocks は index.html から <script> で読む）
// - 手元（localhost・file:）と ?server= のときは、配備先を使わないので読みにいかない（なくて 404 になるのを避ける）
export const DEPLOYED_URL_MODULE = '../../../online-url.js';

export async function loadDeployedServerUrl(specifier = DEPLOYED_URL_MODULE) {
    if (typeof location === 'undefined') return '';
    if (NetplayClient.isLocalPage() || NetplayClient.overrideParam('server')) return '';
    try {
        await import(/* @vite-ignore */ specifier);
    } catch {
        return '';
    }
    const url = globalThis.DEPLOYED_SERVER_URL;
    return typeof url === 'string' ? url : '';
}

// ゲームの online-config.js から呼ぶ：getServerUrl（接続先。つなぐ先がなければ null）を返す。トップレベルの await で使う
//   export const getServerUrl = await createServerUrlGetter('azul');
export async function createServerUrlGetter(game, { specifier } = {}) {
    const deployed = await loadDeployedServerUrl(specifier);
    return () => resolveOnlineServerUrl({ game, deployed });
}

function withGame(url, game) {
    if (!game) return url;
    const parsed = new URL(url);
    if (!parsed.searchParams.has('game')) parsed.searchParams.set('game', game);
    return parsed.toString();
}

// ===== 記録（logs・events）をためる =====

// 多くのゲームの定義は、操作のたびに「その操作で増えた分」だけの logs・events をビューに載せる（view の since で切る）
// ローカル対戦の getView() は対戦の初めからの記録を返すので、オンラインでも同じになるように、届いた分をためる
// - ためるのは、サーバー（netplay-kit 1.11.0 の RoomService）が state の history に挙げた配列だけ
//   （since で切っていない配列。最後の30行だけ・その手の演出だけ、のようなものは、届いたまま使う）
// - seq・n の番号を持つ項目（events など）は番号で重ねる（同じ番号は新しい方。何度届いても増えない）
// - 番号のない項目（文字の logs など）は、state の since を、その配列の位置として重ねる。since が null なら丸ごと入れ替える
//   間の版が届いていなければ、その位置は空けておく（返すビューには出さない）。順が入れ替わって後から届いた古い版の分は、空きだけを埋める
// - history に挙がる前に届いた分は、丸ごとの写しとして覚えておき、挙がったときの土台にする
// - 別の対戦（matchId が変わった）のビューが届いたら、ためた記録を捨てる
// 再接続（ページの読み込み直し）のあとは、サーバーが送り直す範囲（定義の joinMark から）より前の記録は戻らない
const HISTORY_KEYS = ['logs', 'events'];

const idKeyOf = (items) => ['seq', 'n'].find(key => items.length > 0
    && items.every(item => item && typeof item === 'object' && Number.isFinite(item[key])));

export function createViewHistory() {
    let matchId;
    let lists = new Map(); // logs・events → { idKey, start, items }

    const merge = (key, incoming, since) => {
        const list = lists.get(key) ?? { idKey: undefined, start: 0, items: [] };
        const idKey = idKeyOf(incoming) ?? (incoming.length === 0 ? list.idKey : undefined);
        let next;
        if (idKey) {
            const byId = new Map(list.items.map(item => [item[idKey], item]));
            incoming.forEach(item => byId.set(item[idKey], item));
            next = { idKey, start: 0, items: [...byId.values()].sort((x, y) => x[idKey] - y[idKey]) };
        } else if (!Number.isFinite(since)) {
            next = { idKey: undefined, start: 0, items: [...incoming] };                 // 丸ごとのビュー
        } else if (list.items.length === 0 || since < list.start) {
            next = { idKey: undefined, start: since, items: [...incoming] };             // 手元より前から送り直された
        } else {
            const items = list.items.slice(0, since - list.start);
            items.length = since - list.start;                                           // 届いていない版の分は空き
            next = { idKey: undefined, start: list.start, items: items.concat(incoming) };
        }
        lists.set(key, next);
        return present(next.items);
    };

    // 空き（届いていない版の分）を詰めた写し
    const present = (items) => items.filter(() => true);

    // 古い版の分：手元にないものだけを足す（新しい版で届いたものは書き換えない）
    const fill = (key, incoming, since) => {
        const list = lists.get(key) ?? { idKey: undefined, start: since, items: [] };
        const idKey = list.idKey ?? idKeyOf(incoming);
        if (idKey) {
            const byId = new Map(list.items.map(item => [item[idKey], item]));
            incoming.forEach(item => { if (!byId.has(item[idKey])) byId.set(item[idKey], item); });
            lists.set(key, { idKey, start: 0, items: [...byId.values()].sort((x, y) => x[idKey] - y[idKey]) });
            return;
        }
        const start = Math.min(list.start, since);
        const items = new Array(list.start - start).concat(list.items);
        incoming.forEach((item, index) => {
            const at = since - start + index;
            if (!(at in items)) items[at] = item;
        });
        lists.set(key, { idKey: undefined, start, items });
    };

    return {
        // state のメッセージ（{ matchId, since, history, view }）から、記録をためたビューを返す（届いたビューは書き換えない）
        apply(message) {
            const view = message?.view;
            if (!view || typeof view !== 'object') return view;
            if (message.matchId !== matchId) {
                matchId = message.matchId;
                lists = new Map();
            }
            const since = Number.isFinite(message.since) ? message.since : null;
            const incremental = new Set(Array.isArray(message.history) ? message.history : []);
            const next = { ...view };
            HISTORY_KEYS.filter(key => Array.isArray(view[key])).forEach(key => {
                if (incremental.has(key)) next[key] = merge(key, view[key], since);
                else lists.set(key, { idKey: idKeyOf(view[key]), start: 0, items: [...view[key]] }); // 丸ごとの写し。土台として覚えるだけ
            });
            return next;
        },
        // 順が入れ替わって後から届いた古い版の state。ビューは使わず、ためる記録の抜けだけを埋める
        backfill(message) {
            if (message?.matchId !== matchId || !Number.isFinite(message.since)) return;
            (message.history ?? []).filter(key => HISTORY_KEYS.includes(key) && Array.isArray(message.view?.[key]))
                .forEach(key => fill(key, message.view[key], message.since));
        },
        reset() {
            matchId = undefined;
            lists = new Map();
        }
    };
}

// ===== コントローラー（ローカル対戦の LocalGameController と同じ形） =====

export class OnlineGameController {
    constructor({ serverUrl, storageKey, game = '', cpuStepDelayMs = 0, hydrate = (view) => view, protocol = 1 }) {
        this.isOnline = true;
        this.view = null;
        this.viewMatchId = undefined; // view がどの対戦のものか（matchId）
        this.awaitingResponse = false; // 操作を送ってから返事が届くまで（二重に送らない）
        this.hydrate = hydrate;
        this.listeners = new Map();
        this.replyTimer = null;
        this.history = createViewHistory(); // logs・events を対戦の初めからためる（getView() をローカル対戦と同じにする）
        this.net = new NetplayClient({ serverUrl, storageKey, game, cpuStepDelayMs, protocol });
        this.net.on('state', (message) => {
            this.settle();
            this.view = this.hydrate(this.history.apply(message));
            this.viewMatchId = message.matchId;
            this.emit('update');
        });
        this.net.on('staleState', (message) => this.history.backfill(message));
        this.net.on('error', (error) => {
            this.settle();
            this.emit('error', error);
        });
    }

    on(type, listener) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type).add(listener);
    }

    emit(type, payload) {
        this.listeners.get(type)?.forEach(listener => listener(payload));
    }

    settle() {
        const waited = this.awaitingResponse;
        this.awaitingResponse = false;
        clearTimeout(this.replyTimer);
        if (waited) this.emit('settled');
    }

    get seat() { return this.net.seat; }
    get lobby() { return this.net.lobby; }
    isHost() { return this.net.isHost(); }

    getView() {
        return this.view;
    }

    // 送れたら true（返事を待つ間と、つながっていないときは false）
    send(command) {
        if (this.awaitingResponse) return false;
        // つなぎ直して部屋に戻る前に送ると断られるので、切れているときと同じ扱いにする
        if (this.net.awaitingRejoin || !this.net.send('command', { command })) {
            this.emit('error', { message: OFFLINE_SEND_TEXT, code: 'not_connected' });
            return false;
        }
        this.awaitingResponse = true;
        this.emit('pending');
        clearTimeout(this.replyTimer);
        this.replyTimer = setTimeout(() => {
            this.settle();
            this.net.ping(); // 通信だけが死んでいれば、返事がないことで分かる
            this.net.resume().catch(() => {});
        }, REPLY_TIMEOUT_MS);
        return true;
    }

    // ローカル対戦にだけある操作（画面が ?. で呼んでも困らないように置く）
    hint() { return null; }
    undo() { return false; }
    pause() {}
    resume() {}
    stop() {}
}

// ===== QR コード（招待の URL を、端末の中で描く。バイトモード・誤り訂正 M・版 1〜10） =====

// 版ごとの [1ブロックの誤り訂正の語数, 短いブロックの数, そのデータの語数, 長いブロックの数, そのデータの語数]
const QR_BLOCKS = [[10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27], [18, 4, 31],
    [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44]];
const QR_ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const QR_MASKS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
    (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
    (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0
];

// GF(256)（x^8+x^4+x^3+x^2+1）の掛け算
function gfMultiply(a, b) {
    let result = 0;
    for (let i = 7; i >= 0; i--) {
        result = (result << 1) ^ ((result >>> 7) * 0x11d);
        result ^= ((b >>> i) & 1) * a;
    }
    return result;
}

// リード・ソロモンの誤り訂正の語
export function qrErrorCorrection(data, length) {
    let divisor = [1];
    for (let i = 0, root = 1; i < length; i++, root = gfMultiply(root, 2)) {
        const next = new Array(divisor.length + 1).fill(0);
        divisor.forEach((value, at) => {
            next[at] ^= value;
            next[at + 1] ^= gfMultiply(value, root);
        });
        divisor = next;
    }
    const remainder = new Array(length).fill(0);
    data.forEach(byte => {
        const factor = byte ^ remainder.shift();
        remainder.push(0);
        divisor.slice(1).forEach((value, at) => { remainder[at] ^= gfMultiply(value, factor); });
    });
    return remainder;
}

// BCH の剰余を付けた値（形式情報・型番情報）
function bch(data, bits, poly) {
    let remainder = data;
    for (let i = 0; i < bits; i++) remainder = (remainder << 1) ^ ((remainder >>> (bits - 1)) * poly);
    return (data << bits) | remainder;
}
export const qrFormatBits = (mask) => bch(mask, 10, 0x537) ^ 0x5412; // 誤り訂正 M の2ビットは 00
export const qrVersionBits = (version) => bch(version, 12, 0x1f25);

// 長さに足りる版を選び、データと誤り訂正の語を並べる（長すぎれば null）
function qrCodewords(text) {
    const bytes = [...new TextEncoder().encode(text)];
    const countBits = (version) => (version < 10 ? 8 : 16);
    const capacity = ([, short, size, long = 0, longSize = 0]) => short * size + long * longSize;
    const index = QR_BLOCKS.findIndex((blocks, at) => 4 + countBits(at + 1) + bytes.length * 8 <= capacity(blocks) * 8);
    if (index < 0) return null;
    const version = index + 1;
    const [ecLength, short, size, long = 0, longSize = 0] = QR_BLOCKS[index];
    const total = capacity(QR_BLOCKS[index]);
    const bits = [];
    const push = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
    push(4, 4);
    push(bytes.length, countBits(version));
    bytes.forEach(byte => push(byte, 8));
    push(0, Math.min(4, total * 8 - bits.length));
    push(0, (8 - bits.length % 8) % 8);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(Number.parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let pad = 236; data.length < total; pad ^= 236 ^ 17) data.push(pad);
    const blocks = [];
    for (let i = 0, offset = 0; i < short + long; i++) {
        const length = i < short ? size : longSize;
        blocks.push(data.slice(offset, offset + length));
        offset += length;
    }
    const corrections = blocks.map(block => qrErrorCorrection(block, ecLength));
    const interleave = (lists, length) => Array.from({ length }, (_, at) => lists.filter(list => at < list.length).map(list => list[at])).flat();
    return { version, codewords: [...interleave(blocks, Math.max(size, longSize)), ...interleave(corrections, ecLength)] };
}

// マスクの良し悪し（小さいほど読みやすい）
function qrPenalty(modules) {
    const size = modules.length;
    const lines = [...modules, ...modules[0].map((_, x) => modules.map(row => row[x]))].map(line => line.map(Number).join(''));
    let penalty = 0;
    lines.forEach(line => {
        line.match(/0{5,}|1{5,}/g)?.forEach(run => { penalty += run.length - 2; });
        const padded = `0000${line}0000`;
        for (let at = 0; at + 11 <= padded.length; at++) {
            const part = padded.slice(at, at + 11);
            if (part === '10111010000' || part === '00001011101') penalty += 40;
        }
    });
    let dark = 0;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const value = modules[y][x];
            if (value) dark++;
            if (x + 1 < size && y + 1 < size && modules[y][x + 1] === value && modules[y + 1][x] === value && modules[y + 1][x + 1] === value) penalty += 3;
        }
    }
    return penalty + Math.floor(Math.abs(dark * 100 / (size * size) - 50) / 5) * 10;
}

// 文字列の QR コード（{ version, size, mask, modules[y][x]（true が黒） }）。長すぎれば null
export function encodeQr(text) {
    const encoded = qrCodewords(text);
    if (!encoded) return null;
    const { version, codewords } = encoded;
    const size = 17 + version * 4;
    const modules = Array.from({ length: size }, () => new Array(size).fill(false));
    const fixed = Array.from({ length: size }, () => new Array(size).fill(false)); // 模様と情報の場所（データを置かず、マスクもしない）
    const set = (x, y, dark) => {
        if (x < 0 || y < 0 || x >= size || y >= size) return;
        modules[y][x] = Boolean(dark);
        fixed[y][x] = true;
    };
    for (let i = 0; i < size; i++) {
        set(6, i, i % 2 === 0);
        set(i, 6, i % 2 === 0);
    }
    const square = (cx, cy, radius, dark) => {
        for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) set(cx + dx, cy + dy, dark(Math.max(Math.abs(dx), Math.abs(dy))));
        }
    };
    [[3, 3], [size - 4, 3], [3, size - 4]].forEach(([x, y]) => square(x, y, 4, d => d !== 2 && d !== 4)); // 位置検出（周りの白も）
    const centers = QR_ALIGN[version - 1];
    const last = centers.length - 1;
    centers.forEach((x, i) => centers.forEach((y, j) => {
        if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return; // 位置検出と重なる
        square(x, y, 2, d => d !== 1);
    }));
    const drawFormat = (mask) => {
        const bits = qrFormatBits(mask);
        const bit = (i) => (bits >>> i) & 1;
        for (let i = 0; i <= 5; i++) set(8, i, bit(i));
        set(8, 7, bit(6));
        set(8, 8, bit(7));
        set(7, 8, bit(8));
        for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
        for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
        for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
        set(8, size - 8, true);
    };
    drawFormat(0); // 場所を先に取る
    if (version >= 7) {
        const bits = qrVersionBits(version);
        for (let i = 0; i < 18; i++) {
            const a = size - 11 + i % 3;
            const b = Math.floor(i / 3);
            set(a, b, (bits >>> i) & 1);
            set(b, a, (bits >>> i) & 1);
        }
    }
    // 右下から2列ずつ、上下に折り返しながらデータを置く
    let at = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let step = 0; step < size; step++) {
            const y = ((right + 1) & 2) === 0 ? size - 1 - step : step;
            for (const x of [right, right - 1]) {
                if (fixed[y][x] || at >= codewords.length * 8) continue;
                modules[y][x] = Boolean((codewords[at >>> 3] >>> (7 - (at & 7))) & 1);
                at++;
            }
        }
    }
    const flip = (mask) => modules.forEach((row, y) => row.forEach((value, x) => {
        if (!fixed[y][x] && QR_MASKS[mask](x, y)) row[x] = !row[x];
    }));
    let best = null;
    QR_MASKS.forEach((_, mask) => {
        flip(mask);
        drawFormat(mask);
        const penalty = qrPenalty(modules);
        if (!best || penalty < best.penalty) best = { mask, penalty };
        flip(mask); // 同じマスクをもう一度かけると戻る
    });
    flip(best.mask);
    drawFormat(best.mask);
    return { version, size, mask: best.mask, modules };
}

// QR コードの SVG（白地に黒・余白は4マス）。長すぎれば null
export function qrSvg(text) {
    const qr = encodeQr(text);
    if (!qr) return null;
    const side = qr.size + 8;
    const path = qr.modules.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
    return `<svg viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges" role="img" aria-label="招待のQRコード"><rect width="${side}" height="${side}" fill="#fff"></rect><path d="${path}" fill="#000"></path></svg>`;
}

// ===== 入口とロビーの画面 =====

const STYLE = `
.netplay-lobby{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;box-sizing:border-box;
  padding:max(16px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(16px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));
  background:rgba(10,14,20,.55);font-family:inherit;touch-action:manipulation;overscroll-behavior:contain;-webkit-tap-highlight-color:transparent}
.netplay-lobby[hidden]{display:none}
.netplay-lobby *{box-sizing:border-box}
.np-spectating #again{display:none!important}
.np-card{width:min(420px,100%);max-height:100%;overflow:auto;overscroll-behavior:contain;background:var(--np-bg,#fffdf8);color:var(--np-fg,#1f2328);
  border-radius:16px;padding:18px 18px 14px;box-shadow:0 12px 40px rgba(0,0,0,.35);font-size:16px;line-height:1.5}
.np-title{margin:0 0 12px;font-size:20px;font-weight:700;text-align:center}
.np-panel[hidden],.np-card [hidden]{display:none!important}
.np-field{display:flex;align-items:center;gap:10px;margin:10px 0}
.np-field>span{flex:0 0 auto;min-width:4.5em;font-size:14px;color:var(--np-muted,#57606a)}
.np-field input[type=text]{flex:1 1 auto;min-width:0;height:44px;padding:0 12px;font:inherit;font-size:16px;color:inherit;background:var(--np-input,#fff);
  border:1px solid var(--np-line,#c9ced6);border-radius:10px}
.np-row input[type=text],.np-row select{flex:1 1 auto;min-width:0;height:44px;padding:0 12px;font:inherit;font-size:16px;color:inherit;background:var(--np-input,#fff);
  border:1px solid var(--np-line,#c9ced6);border-radius:10px}
.np-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:12px 0}
.np-row>button{flex:1 1 0}
.np-row>button[data-act=qr]{flex:0 0 auto}
.netplay-lobby button{min-height:44px;padding:8px 14px;font:inherit;font-size:15px;font-weight:600;color:var(--np-fg,#1f2328);background:var(--np-button,#eef1f4);
  border:1px solid var(--np-line,#c9ced6);border-radius:10px;cursor:pointer}
.netplay-lobby button.np-primary{color:var(--np-accent-fg,#fff);background:var(--np-accent,#2f6fde);border-color:transparent}
.netplay-lobby button:disabled{opacity:.45;cursor:default}
.np-message{margin:8px 0;padding:8px 10px;border-radius:8px;font-size:14px;background:var(--np-warn-bg,#fff1e5);color:var(--np-warn-fg,#8a3b00)}
.np-note{margin:8px 0;font-size:14px;color:var(--np-muted,#57606a);text-align:center}
.np-rooms,.np-players{list-style:none;margin:8px 0;padding:0}
.np-rooms li{margin:6px 0}
.np-rooms button{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;text-align:left}
.np-rooms .np-room-meta{font-size:13px;font-weight:400;color:var(--np-muted,#57606a)}
.np-subtitle{margin:16px 0 4px;font-size:14px;font-weight:700;color:var(--np-muted,#57606a)}
.np-players li{display:flex;align-items:center;gap:8px;min-height:44px;padding:4px 10px;margin:6px 0;border-radius:10px;background:var(--np-button,#eef1f4)}
.np-players .np-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.np-players .np-tag{flex:0 0 auto;font-size:12px;padding:2px 8px;border-radius:999px;background:var(--np-bg,#fffdf8);color:var(--np-muted,#57606a)}
.np-players button{min-height:36px;padding:4px 10px;font-size:13px}
.np-setting{margin:10px 0}
.np-setting>span{display:block;font-size:14px;color:var(--np-muted,#57606a);margin-bottom:4px}
.np-segment{display:flex;flex-wrap:wrap;gap:6px}
.np-segment button{flex:1 1 auto}
.np-segment button[aria-pressed=true]{color:var(--np-accent-fg,#fff);background:var(--np-accent,#2f6fde);border-color:transparent}
.np-multi-toggle{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;text-align:left}
.np-multi-toggle .np-multi-summary{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.np-multi-toggle .np-multi-change{flex:0 0 auto;font-size:13px;font-weight:400;color:var(--np-muted,#57606a)}
.np-multi-body{margin-top:6px}
.np-multi-presets{display:flex;gap:6px;margin-bottom:6px}
.np-multi-presets button{flex:1 1 0;min-height:36px;padding:4px 10px;font-size:13px}
.np-multi-list{display:flex;flex-direction:column;gap:6px;max-height:min(46vh,320px);overflow:auto;overscroll-behavior:contain}
.np-multi-list button{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;text-align:left}
.np-multi-list button .np-opt-head{display:flex;justify-content:space-between;gap:8px;width:100%}
.np-multi-list button .np-opt-note{font-size:12px;font-weight:400;opacity:.85}
.np-multi-list button[aria-pressed=true]{color:var(--np-accent-fg,#fff);background:var(--np-accent,#2f6fde);border-color:transparent}
.netplay-offline{position:fixed;left:50%;top:max(8px,env(safe-area-inset-top));transform:translateX(-50%);z-index:2147483001;padding:6px 14px;border-radius:999px;
  font-size:13px;color:#fff;background:rgba(180,40,40,.92);pointer-events:none}
.netplay-offline[hidden]{display:none}
.netplay-status{position:fixed;left:50%;top:max(8px,env(safe-area-inset-top));transform:translateX(-50%);z-index:2147483001;box-sizing:border-box;width:max-content;
  max-width:calc(100% - 24px);padding:6px 14px;border-radius:999px;font-size:13px;line-height:1.5;text-align:center;color:#fff;background:rgba(40,48,60,.92);pointer-events:none}
.netplay-status[hidden]{display:none}
.netplay-watching{position:fixed;left:50%;top:env(safe-area-inset-top,0px);transform:translateX(-50%);z-index:2147482999;padding:0 8px;border-radius:0 0 6px 6px;
  font-size:11px;font-weight:700;line-height:13px;white-space:nowrap;color:#fff;background:rgba(40,48,60,.88);pointer-events:none}
.netplay-watching[hidden]{display:none}
.netplay-takeover{position:fixed;left:50%;top:max(8px,env(safe-area-inset-top));transform:translateX(-50%);z-index:2147483002;box-sizing:border-box;width:min(420px,calc(100% - 24px));
  padding:10px 12px;border-radius:12px;font-family:inherit;font-size:14px;line-height:1.5;color:var(--np-fg,#1f2328);background:var(--np-bg,#fffdf8);box-shadow:0 8px 28px rgba(0,0,0,.35)}
.netplay-takeover[hidden]{display:none}
.netplay-takeover.netplay-ended{top:auto;bottom:max(8px,env(safe-area-inset-bottom))}
.netplay-offline[popover],.netplay-status[popover],.netplay-takeover[popover]{right:auto;bottom:auto;height:auto;margin:0;border:0;overflow:visible}
.netplay-takeover.netplay-update{z-index:2147483003}
.np-qr{position:absolute;inset:0;z-index:1;display:flex;align-items:center;justify-content:center;padding:inherit;background:rgba(10,14,20,.6)}
.np-qr[hidden]{display:none}
.np-qr-box{width:min(340px,100%);max-height:100%;overflow:auto;padding:12px;border-radius:16px;background:#fff;color:#1f2328;line-height:1.5}
.np-qr-box svg{display:block;width:min(100%,56vh);height:auto;margin:0 auto}
.np-qr-box .np-note{color:#57606a}
.np-qr-box .np-row{margin:8px 0 0}
.netplay-takeover p{margin:0 0 8px}
.netplay-takeover .np-row{display:flex;gap:10px;margin:0}
.netplay-takeover button{flex:1 1 0;min-height:44px;padding:8px 14px;font:inherit;font-size:15px;font-weight:600;color:var(--np-fg,#1f2328);background:var(--np-button,#eef1f4);
  border:1px solid var(--np-line,#c9ced6);border-radius:10px;cursor:pointer}
.netplay-takeover button.np-primary{color:var(--np-accent-fg,#fff);background:var(--np-accent,#2f6fde);border-color:transparent}
`;

const HTML = `
<div class="np-card" role="dialog" aria-modal="true" aria-labelledby="np-title">
  <h2 class="np-title" id="np-title"></h2>
  <p class="np-message" data-ref="message" hidden></p>
  <section class="np-panel" data-panel="menu">
    <label class="np-field"><span>名前</span><input type="text" data-ref="name" maxlength="${MAX_NAME_LENGTH}" autocomplete="nickname" enterkeyhint="done"></label>
    <p class="np-note" data-ref="name-note" hidden></p>
    <div data-ref="create-row">
      <div class="np-row"><button type="button" class="np-primary" data-act="create">部屋を作る</button></div>
      <p class="np-note">作った部屋は、下の「参加できる部屋」に出ます</p>
    </div>
    <div class="np-row" data-ref="join-row" hidden><button type="button" class="np-primary" data-act="join">参加する</button></div>
    <div data-ref="find-row">
      <p class="np-subtitle">参加できる部屋</p>
      <ul class="np-rooms" data-ref="rooms"></ul>
      <div data-ref="watch-row" hidden>
        <p class="np-subtitle">対戦中の部屋を観戦する</p>
        <ul class="np-rooms" data-ref="watch-rooms"></ul>
      </div>
      <div class="np-row"><button type="button" data-act="find">一覧を更新</button></div>
    </div>
    <div class="np-row"><button type="button" data-act="close">戻る</button></div>
  </section>
  <section class="np-panel" data-panel="lobby" hidden>
    <p class="np-note" data-ref="count"></p>
    <div class="np-row"><button type="button" data-act="invite">招待URLを共有</button><button type="button" data-act="qr">QRコード</button></div>
    <ul class="np-players" data-ref="players"></ul>
    <div class="np-row" data-ref="cpu-row"><button type="button" data-act="add-cpu">CPUを追加</button></div>
    <div data-ref="settings"></div>
    <p class="np-note" data-ref="sending" role="status" hidden>送信中…</p>
    <div class="np-row" data-ref="host-row"><button type="button" class="np-primary" data-act="start">ゲーム開始</button></div>
    <p class="np-note" data-ref="need-humans" hidden>ほかの人が入るまで始められません（CPU は数合わせです）</p>
    <p class="np-note" data-ref="guest-note">部屋を作った人がゲームを始めるまでお待ちください</p>
    <div data-ref="change-game" hidden>
      <p class="np-subtitle">別のゲームで遊ぶ</p>
      <div class="np-row"><select data-ref="game-select" hidden></select><input type="text" data-ref="game-input" placeholder="ゲームの名前（例：go）" hidden><button type="button" data-act="change-game">変える</button></div>
      <p class="np-note" data-ref="game-note" hidden></p>
    </div>
    <div class="np-row">
      <button type="button" data-act="back-to-game" hidden>盤面を見る</button>
      <button type="button" data-act="leave">部屋を出る</button>
    </div>
  </section>
  <section class="np-panel" data-panel="wait" hidden>
    <p class="np-note" data-ref="wait-text">つないでいます…</p>
    <div class="np-row"><button type="button" data-act="cancel">やめる</button></div>
  </section>
  <section class="np-panel" data-panel="leave" hidden>
    <p class="np-note" data-ref="leave-note">部屋を出ます。対戦中なら、あなたの席は CPU が引き継ぎます。</p>
    <div class="np-row">
      <button type="button" data-act="back-to-game">戻る</button>
      <button type="button" class="np-primary" data-act="leave">部屋を出る</button>
    </div>
  </section>
  <section class="np-panel" data-panel="forfeit" hidden>
    <p class="np-note" data-ref="forfeit-text"></p>
    <div class="np-row" data-ref="forfeit-rematch"><button type="button" class="np-primary" data-act="rematch">もう一度</button></div>
    <div class="np-row">
      <button type="button" data-act="back-to-game">盤を見る</button>
      <button type="button" data-act="leave">部屋を出る</button>
    </div>
  </section>
</div>
<div class="np-qr" data-ref="qr" hidden>
  <div class="np-qr-box" role="dialog" aria-modal="true" aria-label="招待のQRコード">
    <div data-ref="qr-code"></div>
    <p class="np-note">カメラで読み取ると、この部屋に参加できます</p>
    <div class="np-row"><button type="button" data-act="qr-close">閉じる</button></div>
  </div>
</div>`;

// 複数を選ぶ設定の、選んでいる項目の要約（全部なら「すべて（N件）」。summary(values) で差し替えられる）
function multiSummary({ options, summary }, values) {
    if (typeof summary === 'function') return summary(values);
    const picked = options.filter(option => values.includes(option.value));
    if (picked.length === options.length) return `すべて（${options.length}件）`;
    return picked.map(option => option.label).join('・');
}

const ERROR_TEXT = {
    not_connected: 'サーバーにつながりません。時間をおいてやり直してください',
    disconnected: 'サーバーとの接続が切れました',
    timeout: 'サーバーから返事がありません',
    room_not_found: 'その部屋は見つかりません'
};
// 画面を離れて戻ったとき、対戦がこの回数以上進んでいたら知らせる（1回なら、盤の最後の手の印で分かる）
const AWAY_NOTICE_STEPS = 2;
const AWAY_NOTICE_MS = 8000;

const errorText = (error) => (error?.fromServer ? error.message : ERROR_TEXT[error?.code] ?? error?.message ?? 'うまくいきませんでした');

export class NetplayLobby {
    constructor({
        title = 'オンライン対戦', game = '', serverUrl, storageKey = `${game || 'game'}.online`, cpuStepDelayMs = 0, hydrate,
        allowCpu = true, minPlayers = 2, maxPlayers = 4, settings = [],
        navigate = (url) => { location.href = url; }, // ゲームが変わったときのページ移動（試すときは差し替えられる）
        onStart = () => {}, onUpdate = () => {}, onPending = () => {}, onError = () => {}, onExit = () => {}, onLobby = () => {},
        protocol = 1, onShowHistory = null, reload = () => location.reload()
    } = {}) {
        Object.assign(this, { title, game, serverUrl, storageKey, cpuStepDelayMs, hydrate, allowCpu, minPlayers, maxPlayers, settings, navigate, protocol, onShowHistory, reload });
        this.lastState = null;   // 最後に届いた state（画面を離れたときの、進んだ回数を覚えるため）
        this.away = null;        // 対戦中に画面を離れたときの { matchId, step, returnedAt }
        this.awayTimer = null;
        this.visibilityListener = () => this.onVisibility();
        this.callbacks = { onStart, onUpdate, onPending, onError, onExit, onLobby };
        this.controller = null;
        this.mode = 'closed';   // closed（使っていない）/ menu / wait / lobby（ロビーの画面を出している）/ playing（盤面）
        this.matchId = null;    // onStart を呼んだ対戦
        this.root = null;
        this.gameList = null;       // ゲームの一覧（{ game, name }[]。読めたら覚える）
        this.gameListLoading = null;
        this.takeoverTarget = null;       // 今「CPUに替える／待つ」を出している席（{ seat, key, name }）
        this.takeoverSnoozed = new Map(); // ［待つ］で閉じた切断（席:切断の時刻）→ 通知を出し直す時刻（サーバーの時計）
        this.takeoverBusy = null;         // CPU に替えるよう頼んで、返事を待っている切断
        this.takeoverTimer = null;
        this.forfeitShown = null;  // 退出で決着した窓を出した対戦（matchId。閉じたあとに出し直さない）
        this.presence = null;      // 対戦中の、部屋を出た席 { matchId, left }（入った直後・つなぎ直した直後は null）
        this.leftNotice = '';      // 「〇〇さんが部屋を出ました」（出している間だけ）
        this.leftTimer = null;
        this.openedSettings = new Set();  // 開いている「複数を選ぶ」設定（ロビーが描き直されても開いたままにする）
        this.sending = new Set();    // 返事を待っているロビーの操作（同じ操作を重ねて送らない）
        this.sendingTimers = [];
        this.slowSend = false;       // 対戦中の操作の返事が遅い
        this.slowTimer = null;
        this.statusTimer = null;
    }

    // オンライン対戦ができるか（接続先がなければ、ゲームの側でボタンを隠す）
    get available() {
        return Boolean(this.serverUrl);
    }

    // 部屋に入っているか（対戦中・ロビー・再接続中）
    get active() {
        return this.mode !== 'closed' && this.mode !== 'menu';
    }

    // ===== ゲームから呼ぶ =====

    // 起動時に1回：招待URLか、前回の部屋に戻る。入ったら true
    async boot() {
        if (!this.available) return false;
        const invited = NetplayClient.inviteRoomCode();
        const session = this.connect().net.session;
        if (session && !session.leaving && (!invited || invited === session.roomCode)) return this.resumeSaved({ boot: true });
        if (invited) {
            this.open({ roomCode: invited, invited: true });
            if (this.savedName()) await this.join();
            return true;
        }
        return false;
    }

    // 保存した参加情報で、前の部屋に戻るのを試す。戻れたら true
    // boot: 起動時（戻れなければ何も出さない。席を外されたときだけ、入口に理由を出す）。「オンラインで遊ぶ」からは、戻れなければ入口を出す
    async resumeSaved({ boot = false } = {}) {
        const controller = this.connect();
        this.showWait('前回の部屋に戻っています…');
        this.pending = 'resume';
        try {
            await controller.net.enterSavedRoom();
            return this.controller === controller;
        } catch (error) {
            if (this.controller !== controller) return false; // やめた（閉じた）あとに届いた失敗
            this.close();
            const removed = ['seat_taken', 'removed'].includes(error.code);
            if (boot && !removed) return false;
            const refused = error.fromServer && !['busy', 'internal'].includes(error.code);
            if (refused && !removed) {
                this.open({ resume: false }); // もう終わった部屋（参加情報は NetplayClient が消した）
                return false;
            }
            // 通信の失敗なら参加情報を残す
            this.reopen(refused ? errorText(error) : `前の部屋に戻れませんでした（${errorText(error)}）`);
            return false;
        }
    }

    // いまの接続を捨てて、入口を出し直す（返事が遅れて届いても、ひとりでに部屋に入らない）
    // 保存してある参加情報を上書きしないように部屋は自動で作らず、前の部屋にひとりでに戻りもしない
    reopen(message, options = {}) {
        this.close();
        this.connect().net.autoRejoin = false;
        this.open({ ...options, resume: false, autoCreate: false });
        this.showMessage(message);
    }

    // 入口（名前・部屋を作る・参加できる部屋の一覧）を出す。部屋はすべて公開で、部屋番号は画面に出さない
    // 待っている部屋がなく、名前がわかれば、そのまま部屋を作る（名前がなければ入口のまま）
    // invited: 招待URLの部屋に入る画面（名前と「参加する」「戻る」だけ）
    // resume: 前の部屋の参加情報があれば、先にそこへ戻るのを試す
    open({ roomCode = null, invited = false, resume = true, autoCreate = true } = {}) {
        if (!this.available) return;
        if (resume && !invited) {
            const session = this.connect().net.session;
            if (session && !session.leaving) {
                this.resumeSaved();
                return;
            }
        }
        this.mount();
        this.invitedCode = invited ? roomCode : null;
        this.ref('name').value = this.savedName();
        this.updateNameNote();
        this.ref('rooms').replaceChildren();
        this.showWatchRooms([]);
        this.root.querySelector('#np-title').textContent = invited ? `${this.title}：招待された部屋に参加` : `${this.title}：オンライン対戦`;
        ['create-row', 'find-row'].forEach(name => { this.ref(name).hidden = invited; });
        this.ref('join-row').hidden = !invited;
        this.show('menu');
        if (invited && !this.savedName()) this.ref('name').focus();
        if (!invited) this.findRooms({ autoCreate });
    }

    // 結果の「もう一度」：ロビーを出す（ホストが「ゲーム開始」で再戦する）
    rematch() {
        if (!this.controller?.lobby) return;
        this.show('lobby');
        this.renderLobby(this.controller.lobby);
    }

    // 対戦中の「ホーム」：確認してから部屋を出る
    confirmLeave() {
        if (!this.controller) return this.callbacks.onExit();
        this.mount();
        this.ref('leave-note').textContent = this.controller.lobby?.spectator ? '観戦をやめて、部屋を出ます。' : leaveTexts(this.controller.lobby).note;
        this.show('leave');
    }

    // 部屋を出て、オンライン対戦を終える
    leave() {
        const net = this.controller?.net;
        // 部屋を作る・入る返事を待つ間の「やめる」では、保存してある前の部屋からは退出しない
        if (net && (net.isInRoom() || (net.session && !this.pending))) net.leave();
        else net?.close();
        this.close();
        this.callbacks.onExit();
    }

    // 部屋のゲームが変わった：別のゲームのページへ移る（部屋番号を持って行くので、同じ席に戻れる）
    moveToGame(game) {
        if (!game || game === this.game) return;
        const code = this.controller?.lobby?.roomCode ?? this.controller?.net.session?.roomCode;
        this.navigate(this.gamePageUrl(game, code));
    }

    // 別のゲームのページの URL。いまの URL のゲームの部分を置き換える（なければ、隣のフォルダとして足す）
    // ?server= は残し、?room=部屋番号 を付ける（それ以外の項目は落とす）
    gamePageUrl(game, roomCode) {
        const url = new URL(location.href);
        const needle = `/${this.game}/`;
        if (this.game && url.pathname.includes(needle)) url.pathname = url.pathname.replace(needle, `/${game}/`);
        else url.pathname = new URL(`../${game}/`, url).pathname;
        url.search = '';
        url.hash = '';
        const server = new URL(location.href).searchParams.get('server');
        if (server) url.searchParams.set('server', server);
        if (roomCode) url.searchParams.set('room', roomCode);
        return url.toString();
    }

    // ===== 接続 =====

    connect() {
        if (this.controller) return this.controller;
        const controller = new OnlineGameController({
            serverUrl: this.serverUrl, storageKey: this.storageKey, game: this.game, cpuStepDelayMs: this.cpuStepDelayMs, hydrate: this.hydrate,
            protocol: this.protocol
        });
        // 閉じたあとの古い接続（退出の手続きを裏で続けているもの）の知らせは、使わない
        const current = () => this.controller === controller;
        controller.net.on('lobby', (lobby) => { if (current()) this.onLobby(lobby); });
        controller.net.on('gameChanged', ({ game }) => { if (current()) this.moveToGame(game); });
        controller.net.on('outdated', () => { if (current()) this.showUpdate(); });
        controller.net.on('message', (message) => {
            if (!current() || message.type !== 'state') return;
            this.lastState = message;
            this.checkReturn(message);
        });
        if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', this.visibilityListener);
        // 切断している間に席が CPU に替わった・部屋がなくなった・席を外された：部屋を出て（盤面を止めたまま残さない）、
        // 入口に理由と次の操作を出す（前の部屋に戻る途中なら、resumeSaved が出す）
        const lost = (error) => {
            if (!current() || this.pending === 'resume') return;
            this.close();
            this.callbacks.onExit();
            this.reopen(['room_not_found', 'not_member'].includes(error.code) ? '接続が切れていた間に、部屋がなくなりました' : error.message);
        };
        controller.net.on('seatTaken', lost);
        controller.net.on('roomLost', lost);
        controller.net.on('connection', (connected) => {
            if (!current()) return;
            if (!connected) {
                this.settleLobby();
                this.presence = null; // 切れている間に出た人は、今出たようには知らせない
            }
            // つながっても、部屋に戻る（joined）までは出したままにする
            this.showOffline((!connected || controller.net.awaitingRejoin) && this.active);
            this.updateTakeover();
        });
        controller.net.on('joined', () => {
            if (!current()) return;
            this.presence = null;
            this.showOffline(false);
            this.updateTakeover();
        });
        controller.on('update', () => { if (current()) this.onState(); });
        controller.on('pending', () => {
            if (!current()) return;
            clearTimeout(this.slowTimer);
            this.slowTimer = setTimeout(() => {
                this.slowSend = true;
                this.updateStatus();
            }, SLOW_SEND_MS);
            if (this.mode === 'playing') this.callbacks.onPending(controller);
        });
        controller.on('settled', () => {
            if (!current()) return;
            this.clearSlowSend();
            this.updateStatus();
        });
        // サーバーの error（enterRoom の失敗は reject でも届くので、そちらで知らせる）
        controller.on('error', (error) => {
            if (!current()) return;
            const message = error?.message ?? 'うまくいきませんでした';
            this.takeoverBusy = null;  // CPU に替える操作が断られたら、まだ替えられるなら通知を出し直す
            this.settleLobby();
            this.updateTakeover();
            if (this.pending === 'resume') return; // 前の部屋に戻れなかった知らせは、resumeSaved で扱う
            const pending = this.pending;
            this.pending = null;
            if (this.mode === 'playing') this.callbacks.onError(message);
            else if (pending === 'create') {
                this.show('menu');
                this.showMessage(message);
            } else if (pending !== 'join' && this.mode !== 'closed') this.showMessage(message);
        });
        this.controller = controller;
        return controller;
    }

    get net() {
        return this.connect().net;
    }

    close() {
        clearTimeout(this.removableTimer);
        const controller = this.controller;
        this.controller = null;
        this.markSpectating(false);
        this.settleLobby();
        this.clearSlowSend();
        controller?.settle();
        controller?.net?.dispose?.(); // 捨てる接続が、裏でつなぎ直し続けないように（部屋を出る手続きの最中なら、その終わりまで閉じない）
        this.matchId = null;
        this.forfeitShown = null;
        this.presence = null;
        this.clearLeftNotice();
        this.lastState = null;
        this.away = null;
        this.hideBack();
        if (this.updateNotice) this.updateNotice.hidden = true;
        if (this.root) this.ref('qr').hidden = true;
        if (typeof document !== 'undefined') document.removeEventListener?.('visibilitychange', this.visibilityListener);
        this.pending = null;  // 返事を待っている入口の操作（resume・create・join）
        this.mode = 'closed';
        if (this.root) this.root.hidden = true;
        this.showOffline(false);
        this.updateTakeover();
        this.updateEnded();
    }

    // 観戦中は、結果の窓の「もう一度」（#again）を隠す（再戦を始めるのは席のある人）
    markSpectating(on) {
        document.documentElement?.classList?.toggle('np-spectating', on);
    }

    // 対局を観戦している間だけ、「観戦中」の札を出す（部屋の画面を出しているとき・対戦が終わったあとは出さない）
    updateWatching() {
        const lobby = this.controller?.lobby;
        if (this.watching) this.watching.hidden = !(this.mode === 'playing' && lobby?.status === 'playing' && lobby.spectator);
    }

    onLobby(lobby) {
        this.pending = null;
        this.markSpectating(Boolean(lobby.spectator));
        this.settleLobby();
        this.callbacks.onLobby(lobby);
        if (this.mode === 'closed') return;
        if (lobby.status !== 'playing') this.hideBack();
        this.noticeLeft(lobby);
        this.updateTakeover(lobby);
        if (lobby.status === 'lobby') {
            if (this.mode === 'playing') this.matchId = null;
            this.show('lobby');
            this.renderLobby(lobby);
            return;
        }
        if (this.mode === 'lobby' || this.mode === 'leave') this.renderLobby(lobby);
        this.onState();
        this.updateForfeit();
        this.updateEnded();
    }

    // 対戦中に、ほかの人が部屋を出たら知らせる（切断したまま CPU に替えた席も同じ）。比べる前の状態がないとき（対戦の始め・つなぎ直した直後）は
    // 覚えるだけ。部屋の画面を出している間と、対戦が終わったとき（終局・退出で決着）は出さない
    noticeLeft(lobby) {
        const before = this.presence;
        if (lobby.status !== 'playing') {
            this.presence = null;
            this.clearLeftNotice();
            return;
        }
        const left = (lobby.players ?? []).filter(player => player.left);
        this.presence = { matchId: lobby.matchId, left: new Set(left.map(player => player.seat)) };
        if (this.mode !== 'playing' || before?.matchId !== lobby.matchId) return;
        const gone = left.filter(player => !player.isCPU && player.seat !== lobby.seat && !before.left.has(player.seat));
        if (gone.length === 0) return;
        const names = `${gone[0].name}さん${gone.length > 1 ? `ほか${gone.length - 1}人` : ''}`;
        // 抜けた席を CPU が引き継ぐゲーム（leaveTexts の「CPUに替える」と同じ扱い）は、続きがあることも伝える
        this.leftNotice = leaveTexts(lobby).takeover === LEAVE_TEXTS.cpu.takeover
            ? `${names}が部屋を出たので、CPU が続けます`
            : `${names}が部屋を出ました`;
        clearTimeout(this.leftTimer);
        this.leftTimer = setTimeout(() => {
            this.leftNotice = '';
            this.updateStatus();
        }, LEFT_NOTICE_MS);
    }

    clearLeftNotice() {
        clearTimeout(this.leftTimer);
        this.leftNotice = '';
    }

    // 対戦の状態が届いた：新しい対戦なら onStart、続きなら onUpdate
    onState() {
        const controller = this.controller;
        const lobby = controller?.lobby;
        if (!controller?.view || !lobby || lobby.status === 'lobby' || this.mode === 'closed') return;
        // 再戦では、始まった知らせ（lobby）が新しい盤のビューより先に届く。手元のビューが前の対戦のものなら、新しいビューを待つ
        // （前の対戦の終局のビューで onStart を呼ぶと、結果の窓が出たまま次の対戦に入る。#390）
        if (controller.viewMatchId !== undefined && controller.viewMatchId !== lobby.matchId) return;
        if (this.matchId !== lobby.matchId) {
            this.matchId = lobby.matchId;
            this.mode = 'playing';
            this.root.hidden = true;
            this.ref('qr').hidden = true;
            this.callbacks.onStart(controller);
            this.updateStatus();
            this.updateForfeit(); // 戻ってきたら、もう退出で決着していた（lobby が先に届く）
            return;
        }
        if (this.mode === 'wait') {
            this.mode = 'playing';
            this.root.hidden = true;
            this.updateStatus();
        }
        this.callbacks.onUpdate(controller);
    }

    // 相手が部屋を出て決着した対戦：盤面の上に窓を出す（1つの対戦で1回。閉じたら出し直さない）
    // この対戦の盤面を作ったあと（matchId がそろってから）出す。先に出すと、onState が盤面を出すときに隠れる
    updateForfeit() {
        const lobby = this.controller?.lobby;
        if (this.mode === 'closed' || lobby?.status !== 'ended' || !lobby.forfeit || this.matchId !== lobby.matchId) return;
        if (this.mode !== 'forfeit' && this.forfeitShown === lobby.matchId) return;
        this.forfeitShown = lobby.matchId;
        const nameOf = (player) => `${player.name}さん`;
        const loser = forfeitLoser(lobby);
        const winners = lobby.players.filter(player => player !== loser);
        const winner = lobby.spectator ? winners.map(nameOf).join('と') : 'あなた';
        // ゲームが開いている窓（showModal）は、決着の窓より手前に出て、決着の窓を押せなくするので閉じる。書いている途中の要望の窓は残す
        document.body.querySelectorAll('dialog[open]').forEach(dialog => {
            if (!dialog.matches('.pwa-feedback')) dialog.close();
        });
        this.show('forfeit');
        this.ref('forfeit-text').textContent = `${loser ? nameOf(loser) : '相手'}が部屋を出たので、${winner}の勝ちです`;
        this.ref('forfeit-rematch').hidden = Boolean(lobby.spectator);
    }

    // 退出で決着した対戦の盤面を見ている間、画面の下に、終わったことと次の操作を出す
    // （ゲームの状態は途中のままなので、盤面だけでは終わったことが分からない）
    updateEnded() {
        const lobby = this.controller?.lobby;
        const visible = this.mode === 'playing' && lobby?.status === 'ended' && Boolean(lobby.forfeit);
        if (visible) {
            this.mount();
            const loser = forfeitLoser(lobby);
            this.ended.querySelector('[data-ref="ended-text"]').textContent = `${loser ? `${loser.name}さん` : '相手'}が部屋を出て、対戦は終わりました`;
            this.ended.querySelector('[data-act="rematch"]').hidden = Boolean(lobby.spectator);
        }
        if (this.ended) this.ended.hidden = !visible;
        this.updateWatching();
    }

    // ===== 入口の操作 =====

    savedName() {
        try {
            return localStorage.getItem(NAME_KEY) ?? '';
        } catch {
            return '';
        }
    }

    // 名前は全ゲームの共通で、ログイン名（記録の持ち主）も兼ねる。保存した名前と違う名前を入れたら、変わることを知らせる
    // （名前を変えて部屋に入ると、記録は新しい名前の分から数え直しになる。今までの名前の記録は消えず、元の名前に戻せば続く）
    updateNameNote() {
        const note = this.ref('name-note');
        const key = (value) => String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
        const saved = this.savedName();
        const typed = this.ref('name').value;
        const changed = Boolean(saved) && Boolean(key(typed)) && key(typed) !== key(saved);
        note.hidden = !changed;
        note.textContent = changed ? `名前を変えます（今は「${saved}」）。記録は、新しい名前の分から数え直しになります` : '';
    }

    readName() {
        const name = this.ref('name').value.trim().slice(0, MAX_NAME_LENGTH);
        if (!name) {
            this.showMessage('名前を入れてください');
            this.ref('name').focus();
            return null;
        }
        try {
            localStorage.setItem(NAME_KEY, name);
        } catch {
            // 保存できなくても遊べる
        }
        return name;
    }

    async create() {
        const name = this.readName();
        if (!name) return;
        this.showLobbyPending('部屋を作っています…', name);
        this.pending = 'create';
        const controller = this.connect();
        try {
            await controller.net.createAndEnter(name);
        } catch (error) {
            if (this.controller !== controller) return; // やめた（閉じた）あとに届いた失敗・時間切れ
            if (!error.fromServer) {
                // 返事がないまま時間切れ・切断。あとから部屋ができても、誰もつながっていないので一覧に出ず、やがて消える
                this.reopen(errorText(error));
                return;
            }
            this.show('menu');
            this.showMessage(errorText(error));
        }
    }

    // 一覧の部屋か、招待URLの部屋に入る。spectate: true なら観戦で入る
    async join(roomCode = this.invitedCode, { spectate = false } = {}) {
        const name = this.readName();
        if (!name) return;
        if (!NetplayClient.isRoomCode(roomCode)) {
            this.showMessage('その部屋には入れません');
            return;
        }
        const invited = roomCode === this.invitedCode;
        this.showLobbyPending('部屋に入っています…', name, spectate ? '観戦' : 'あなた');
        this.pending = 'join';
        const controller = this.connect();
        try {
            await controller.net.enterRoom(roomCode, name, { spectate });
        } catch (error) {
            if (this.controller !== controller) return; // やめた（閉じた）あとに届いた失敗・時間切れ
            this.pending = null;
            // 通信の失敗なら、招待の画面のまま（もう一度試せる）。断られたら、一覧を取り直した入口に戻す
            if (!error.fromServer) {
                this.reopen(errorText(error), invited ? { roomCode, invited: true } : {});
                return;
            }
            controller.net.setRoomUrl(null);
            this.open({ resume: false, autoCreate: !spectate });
            this.showMessage(errorText(error));
        }
    }

    // autoCreate: 待っている部屋がなく、名前がわかれば、そのまま部屋を作る（入口を開いたときだけ。「一覧を更新」では作らない）
    async findRooms({ autoCreate = false } = {}) {
        const list = this.ref('rooms');
        list.replaceChildren(this.item('探しています…'));
        const controller = this.connect();
        // 返事を待つ間に、部屋を作った・入った・閉じた（閉じて開き直したときは、前の接続の返事）
        const stale = () => this.controller !== controller || this.mode !== 'menu';
        try {
            const rooms = await controller.net.listRooms();
            if (stale()) return;
            // 観戦できるゲームだけ、対戦中の部屋も取る（取れなくても、入口は使える）
            const watchable = rooms.spectatable ? await controller.net.listRooms({ spectate: true }).catch(() => []) : [];
            if (stale()) return;
            this.showWatchRooms(watchable);
            if (!rooms.length) {
                list.replaceChildren(this.item('待っている部屋はありません'));
                // 観戦できる部屋があるときは、選べるように入口のままにする
                if (autoCreate && !watchable.length && this.savedName() && this.ref('name').value.trim()) this.create();
                return;
            }
            list.replaceChildren(...rooms.map(room => this.roomItem(`${room.hostName} の部屋`, this.roomDetails(room), () => this.join(room.roomCode))));
        } catch (error) {
            if (!stale()) list.replaceChildren(this.item(errorText(error)));
        }
    }

    roomItem(title, details, onClick) {
        const li = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        const host = document.createElement('span');
        host.textContent = title;
        const meta = document.createElement('span');
        meta.className = 'np-room-meta';
        meta.textContent = details;
        button.append(host, meta);
        button.addEventListener('click', onClick);
        li.append(button);
        return li;
    }

    showWatchRooms(rooms) {
        this.ref('watch-row').hidden = rooms.length === 0;
        this.ref('watch-rooms').replaceChildren(...rooms.map(room => this.roomItem(`${room.hostName} の部屋を観戦する`,
            `${this.roomDetails(room)}・観戦${room.spectators ?? 0}/${room.maxSpectators}人`,
            () => this.join(room.roomCode, { spectate: true }))));
    }

    // 一覧の部屋の説明（人数と、ロビーの設定の今の値。部屋番号は出さない）
    roomDetails(room) {
        const settings = this.settings.map((setting) => {
            const { key, label, options } = setting;
            if (setting.type === 'multi') {
                const values = room.settings?.[key];
                return Array.isArray(values) ? `${label}：${multiSummary(setting, values)}` : null;
            }
            const option = options.find(item => item.value === room.settings?.[key]);
            return option ? `${label}：${option.label}` : null;
        }).filter(Boolean);
        return [`${room.players}/${room.maxPlayers}人`, ...settings].join('・');
    }

    // 招待URLを送る。URL には部屋番号が入るが、文字では出さない
    async invite() {
        const net = this.controller?.net;
        const url = net?.inviteUrl();
        if (!url) return;
        try {
            if (navigator.share) {
                await navigator.share({ title: this.title, text: `${this.title}の部屋に招待します`, url });
                return;
            }
            await navigator.clipboard.writeText(url);
            this.showMessage('招待URLをコピーしました');
        } catch (error) {
            if (error?.name === 'AbortError') return;
            // コピーできなければ、このページの URL を招待URLにする（アドレスバーから送ってもらう）
            net.setRoomUrl(this.controller.lobby?.roomCode ?? net.session?.roomCode);
            this.showMessage('コピーできませんでした。このページのURLを送ると、この部屋に招待できます');
        }
    }

    // 入口の「戻る」。部屋に入っていなければ、一覧を取るための接続を閉じて、入口を閉じるだけ
    // （前の部屋の参加情報があっても退出せず、残す。次に「オンラインで遊ぶ」を押すと、戻るのを試す）
    closeMenu() {
        const net = this.controller?.net;
        if (net?.isInRoom()) {
            this.leave();
            return;
        }
        if (this.invitedCode) net?.setRoomUrl(null); // 読み込み直しで、また招待の画面を出さない
        net?.close();
        this.close();
    }

    // 招待URLを QR コードで出す（端末の中で描く。外には送らない）
    showQr() {
        const url = this.controller?.net.inviteUrl();
        if (!url) return;
        const svg = qrSvg(url);
        if (!svg) {
            this.showMessage('URLが長すぎて、QRコードにできません。招待URLを共有してください');
            return;
        }
        this.ref('qr-code').innerHTML = svg;
        this.ref('qr').hidden = false;
    }

    // ===== 版の違いと、画面を離れている間の知らせ =====

    // サーバーの通信の形が新しい：読み込み直しを勧める（追い出さない。読み込み直しても、保存した参加情報で対戦に戻る）
    showUpdate() {
        this.mount();
        this.updateNotice.hidden = false;
        this.raiseNotices();
    }

    onVisibility() {
        const controller = this.controller;
        if (document.visibilityState === 'hidden') {
            const state = this.lastState;
            this.away = controller?.lobby?.status === 'playing' && Number.isFinite(state?.step) && state.matchId === controller.lobby.matchId
                ? { matchId: state.matchId, step: state.step } : null;
            this.hideBack();
        } else if (this.away && controller) {
            this.away.returnedAt = controller.net.serverNow();
            this.checkReturn(this.lastState); // 離れている間も接続が続いていて、もう届いていたとき
        }
    }

    // 戻ったあとに目の前で進んだ分は数えない（戻る前に送られた state か、つなぎ直しで送り直された state だけを見る）
    checkReturn(message) {
        const away = this.away;
        if (!away || away.returnedAt === undefined || !message) return;
        if (!message.catchup && !(message.serverNow <= away.returnedAt)) return;
        if (message.matchId !== away.matchId || !(message.step - away.step >= AWAY_NOTICE_STEPS)) return;
        this.away = null;
        this.mount();
        this.back.hidden = false;
        clearTimeout(this.awayTimer);
        this.awayTimer = setTimeout(() => this.hideBack(), AWAY_NOTICE_MS);
    }

    hideBack() {
        clearTimeout(this.awayTimer);
        if (this.back) this.back.hidden = true;
    }

    // ===== 描画 =====

    mount() {
        if (this.root) return;
        if (!document.getElementById('netplay-lobby-style')) {
            const style = document.createElement('style');
            style.id = 'netplay-lobby-style';
            style.textContent = STYLE;
            document.head.append(style);
        }
        this.root = document.createElement('div');
        this.root.className = 'netplay-lobby';
        this.root.hidden = true;
        this.root.innerHTML = HTML;
        this.offline = document.createElement('div');
        this.offline.className = 'netplay-offline';
        this.offline.hidden = true;
        this.offline.textContent = '接続が切れました。つなぎ直しています…';
        this.offline.setAttribute('role', 'status');
        this.status = document.createElement('div'); // 対戦中の「送信中…」「〇〇さんが部屋を出ました」「〇〇さんの接続が切れています」
        this.status.className = 'netplay-status';
        this.status.setAttribute('role', 'status');
        this.status.hidden = true;
        this.watching = document.createElement('div');
        this.watching.className = 'netplay-watching';
        this.watching.hidden = true;
        this.watching.textContent = '観戦中';
        this.takeover = document.createElement('div');
        this.takeover.className = 'netplay-takeover';
        this.takeover.setAttribute('role', 'alert');
        this.takeover.hidden = true;
        this.takeover.innerHTML = '<p data-ref="takeover-text"></p><div class="np-row"><button type="button" class="np-primary" data-act="takeover" data-ref="takeover-button">CPUに替える</button><button type="button" data-act="takeover-wait">待つ</button></div>';
        this.ended = document.createElement('div');
        this.ended.className = 'netplay-takeover netplay-ended';
        this.ended.hidden = true;
        this.ended.innerHTML = '<p data-ref="ended-text"></p><div class="np-row"><button type="button" class="np-primary" data-act="rematch">もう一度</button><button type="button" data-act="leave">部屋を出る</button></div>';
        this.updateNotice = document.createElement('div');
        this.updateNotice.className = 'netplay-takeover netplay-update';
        this.updateNotice.setAttribute('role', 'alert');
        this.updateNotice.hidden = true;
        this.updateNotice.innerHTML = '<p>新しい版があります。読み込み直してください（対戦には戻れます）</p><div class="np-row"><button type="button" class="np-primary" data-act="reload">読み込み直す</button><button type="button" data-act="dismiss">閉じる</button></div>';
        this.back = document.createElement('div');
        this.back.className = 'netplay-takeover netplay-ended netplay-back';
        this.back.setAttribute('role', 'status');
        this.back.hidden = true;
        this.back.innerHTML = '<p>離れている間に、対戦が進みました</p><div class="np-row"><button type="button" class="np-primary" data-act="history" data-ref="history">記録を見る</button><button type="button" data-act="dismiss">閉じる</button></div>';
        this.back.querySelector('[data-ref="history"]').hidden = !this.onShowHistory;
        document.body.append(this.root, this.offline, this.status, this.takeover, this.ended, this.updateNotice, this.back, this.watching);
        this.updateNotice.addEventListener('click', (event) => {
            event.stopPropagation?.();
            const action = event.target.closest('[data-act]')?.dataset.act;
            if (action === 'reload') this.reload();
            if (action === 'dismiss') {
                this.updateNotice.hidden = true;
                this.raiseNotices();
            }
        });
        this.back.addEventListener('click', (event) => {
            const action = event.target.closest('[data-act]')?.dataset.act;
            if (!action) return;
            this.hideBack();
            if (action === 'history') this.onShowHistory?.();
        });
        this.ended.addEventListener('click', (event) => {
            const action = event.target.closest('[data-act]')?.dataset.act;
            if (action === 'rematch') this.rematch();
            if (action === 'leave') this.leave();
        });
        this.takeover.addEventListener('click', (event) => {
            event.stopPropagation?.(); // ゲームの窓の中にあるときに、窓の押した処理を動かさない
            const action = event.target.closest('[data-act]')?.dataset.act;
            const target = this.takeoverTarget;
            if (!action || !target) return;
            if (action === 'takeover') {
                this.takeoverBusy = target.key;
                this.controller?.net.takeoverSeat(target.seat);
            } else {
                // しばらく閉じる。切れたままなら出し直す（出なくなると、進める手段がなくなる）
                this.takeoverSnoozed.set(target.key, this.controller.net.serverNow() + TAKEOVER_SNOOZE_MS);
            }
            this.updateTakeover();
        });

        this.root.addEventListener('click', (event) => {
            if (event.target === this.ref('qr')) this.ref('qr').hidden = true; // 外側を押したら閉じる
            const action = event.target.closest('[data-act]')?.dataset.act;
            if (!action) return;
            this.showMessage(null);
            const net = this.controller?.net;
            if (action === 'create') this.create();
            if (action === 'join') this.join();
            if (action === 'find') this.findRooms();
            if (action === 'invite') this.invite();
            if (action === 'qr') this.showQr();
            if (action === 'qr-close') this.ref('qr').hidden = true;
            if (action === 'add-cpu') this.sendLobby('add-cpu', target => target.addCpu());
            if (action === 'change-game') this.changeGame();
            if (action === 'start') this.sendLobby('start', target => target.start());
            if (action === 'rematch') this.rematch();
            if (action === 'leave') this.leave();
            if (action === 'back-to-game') this.backToGame();
            if (action === 'close') this.closeMenu();
            if (action === 'cancel') {
                // 前の部屋に戻るのをやめる。退出はせず、参加情報を残す
                const resuming = this.controller;
                this.close();
                if (resuming) this.callbacks.onExit();
            }
        });
        this.root.addEventListener('input', (event) => {
            if (event.target === this.ref('name')) this.updateNameNote();
        });
        this.root.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' || event.isComposing) return;
            if (event.target === this.ref('name') && this.invitedCode) this.join();
        });
    }

    ref(name) {
        return this.root.querySelector(`[data-ref="${name}"]`);
    }

    item(text) {
        const li = document.createElement('li');
        li.className = 'np-note';
        li.textContent = text;
        return li;
    }

    show(panel) {
        this.mount();
        this.mode = panel;
        this.root.hidden = false;
        if (panel !== 'lobby') this.ref('qr').hidden = true;
        this.root.querySelectorAll('[data-panel]').forEach(section => { section.hidden = section.dataset.panel !== panel; });
        if (panel !== 'menu') this.root.querySelector('#np-title').textContent = this.title;
        this.updateEnded();
        this.updateStatus();
    }

    showWait(text) {
        this.show('wait');
        this.ref('wait-text').textContent = text;
    }

    // 部屋を作る・部屋に入る操作の返事を待つ間も、最初から部屋の画面（lobby）を出す（画面を切り替えない）
    // 返事が届くと renderLobby が同じ画面の中身を入れ替える。参加者は自分の名前だけを出し、操作は「やめる」だけ
    showLobbyPending(text, name = '', role = 'あなた') {
        this.show('lobby');
        this.ref('count').textContent = text;
        const li = document.createElement('li');
        const label = document.createElement('span');
        label.className = 'np-name';
        label.textContent = name;
        const tag = document.createElement('span');
        tag.className = 'np-tag';
        tag.textContent = role;
        li.append(label, tag);
        this.ref('players').replaceChildren(li);
        this.ref('settings').replaceChildren();
        ['change-game', 'host-row', 'cpu-row', 'guest-note', 'need-humans'].forEach(ref => { this.ref(ref).hidden = true; });
        this.root.querySelector('[data-act="invite"]').disabled = true;
        this.root.querySelector('[data-act="qr"]').disabled = true;
        this.root.querySelectorAll('[data-panel="lobby"] [data-act="back-to-game"]').forEach(button => { button.hidden = true; });
        this.root.querySelector('[data-panel="lobby"] [data-act="leave"]').textContent = 'やめる';
    }

    showMessage(text) {
        if (!this.root) return;
        this.ref('message').hidden = !text;
        this.ref('message').textContent = text ?? '';
    }

    showOffline(visible) {
        if (this.offline) this.offline.hidden = !visible;
        this.updateStatus();
        this.raiseNotices();
    }

    // ロビーのボタンの操作を送る。返事（lobby か error）が届くまで、同じ操作は送らない
    sendLobby(key, send) {
        const net = this.controller?.net;
        if (!net || this.sending.has(key)) return;
        if (net.awaitingRejoin || send(net) === false) {
            this.showMessage(OFFLINE_SEND_TEXT);
            return;
        }
        this.sending.add(key);
        if (this.sendingTimers.length > 0) return;
        this.sendingTimers = [
            setTimeout(() => { this.ref('sending').hidden = false; }, SLOW_BUTTON_MS),
            setTimeout(() => {
                this.settleLobby();
                this.showMessage('返事がありません。もう一度押してください');
                net.ping(); // 通信だけが死んでいれば、返事がないことで分かる
            }, REPLY_TIMEOUT_MS)
        ];
    }

    settleLobby() {
        this.sendingTimers.forEach(clearTimeout);
        this.sendingTimers = [];
        this.sending.clear();
        if (this.root) this.ref('sending').hidden = true;
    }

    clearSlowSend() {
        clearTimeout(this.slowTimer);
        this.slowSend = false;
    }

    // 盤面を見ている間の知らせ：自分の操作の返事が遅い・ほかの人が部屋を出た・相手の接続が切れている
    // （自分が切れているときと、「CPUに替える」の通知を出しているときは、そちらに任せる）
    updateStatus() {
        clearTimeout(this.statusTimer);
        this.updateWatching();
        if (!this.status) return;
        const controller = this.controller;
        const lobby = controller?.lobby;
        let text = '';
        if (controller && this.mode === 'playing' && this.offline.hidden) {
            if (this.slowSend && controller.awaitingResponse) text = '送信中…';
            else if (this.leftNotice) text = this.leftNotice;
            else if (lobby?.status === 'playing' && this.takeover.hidden) {
                const now = controller.net.serverNow();
                const away = (lobby.players ?? []).filter(player => !player.isCPU && !player.left && !player.connected
                    && player.seat !== lobby.seat && Number.isFinite(player.disconnectedAt));
                const due = away.filter(player => player.disconnectedAt + PEER_AWAY_DELAY_MS <= now);
                if (due.length > 0) text = `${due[0].name}さん${due.length > 1 ? `ほか${due.length - 1}人` : ''}の接続が切れています`;
                const next = Math.min(...away.map(player => player.disconnectedAt + PEER_AWAY_DELAY_MS).filter(at => at > now));
                if (Number.isFinite(next)) this.statusTimer = setTimeout(() => this.updateStatus(), next - now + 50);
            }
        }
        const changed = this.status.hidden !== !text;
        this.status.hidden = !text;
        if (this.status.textContent !== text) this.status.textContent = text;
        if (changed) this.raiseNotices();
    }

    // 出ている知らせ（つなぎ直し・CPU に替える）を、ゲームが開いている窓（showModal）の手前に出す
    // 窓の外は押せなくなるので、窓の中へ移して最前面（popover）に出す。窓は知らせのあとに開いたり中身を描き直したりするので、出ている間は見張る
    raiseNotices() {
        clearTimeout(this.raiseTimer);
        if (typeof document === 'undefined') return;
        const notices = [this.offline, this.status, this.takeover, this.updateNotice].filter(Boolean);
        const shown = notices.filter(notice => !notice.hidden);
        const dialog = shown.length > 0 ? [...document.body.querySelectorAll('dialog[open]')].pop() : null;
        notices.forEach(notice => {
            const host = notice.hidden ? document.body : dialog ?? document.body;
            if (notice.parentNode !== host) host.append(notice);
            if (host === document.body) {
                notice.removeAttribute('popover');
            } else if (notice.showPopover && !notice.matches(':popover-open')) {
                notice.setAttribute('popover', 'manual');
                notice.showPopover();
            }
        });
        if (shown.length > 0) this.raiseTimer = setTimeout(() => this.raiseNotices(), RAISE_INTERVAL_MS);
    }

    // 対戦中に誰かの接続が切れて、猶予（lobby.disconnectGraceMs）がたったら、「CPUに替える／待つ」の通知を出す（観戦者・自分が切れているときは出さない）
    // 切断ごとに（席と切断の時刻で）見分け、［待つ］で閉じたものは、TAKEOVER_SNOOZE_MS のあいだ出さない。猶予と待ちの終わりは端末の時計で待つ
    updateTakeover(lobby = this.controller?.lobby) {
        clearTimeout(this.takeoverTimer);
        const net = this.controller?.net;
        const grace = lobby?.disconnectGraceMs;
        const watching = Boolean(net && lobby && this.mode !== 'closed' && !lobby.spectator && lobby.status === 'playing'
            && Number.isFinite(grace) && net.isOpen());
        const disconnected = watching
            ? lobby.players.filter(player => !player.isCPU && !player.left && !player.connected && Number.isFinite(player.disconnectedAt))
                .map(player => ({ player, seat: player.seat, key: `${player.seat}:${player.disconnectedAt}` }))
            : [];
        // 戻った・替わった・抜けた席の［待つ］の記録は捨てる（部屋を出た・対戦が終わったときは disconnected が空なので、全部消える）
        this.takeoverSnoozed = new Map([...this.takeoverSnoozed ?? []].filter(([key]) => disconnected.some(entry => entry.key === key)));
        let due = null;
        let wait = Infinity;
        disconnected.forEach(({ player, seat, key }) => {
            if (key === this.takeoverBusy) return;
            const snoozed = (this.takeoverSnoozed.get(key) ?? 0) - net.serverNow();
            if (snoozed > 0) {
                wait = Math.min(wait, snoozed);
                return;
            }
            const remaining = player.disconnectedAt + grace - net.serverNow();
            if (remaining <= 0 || lobby.takeoverable?.includes(seat)) due ??= { seat, key, name: player.name };
            else wait = Math.min(wait, remaining);
        });
        this.takeoverTarget = due;
        if (!due) {
            if (this.takeover) this.takeover.hidden = true;
            this.updateStatus();
            this.raiseNotices();
            if (Number.isFinite(wait)) this.takeoverTimer = setTimeout(() => this.updateTakeover(), wait + 50);
            return;
        }
        this.mount();
        this.takeover.querySelector('[data-ref="takeover-text"]').textContent = `${due.name}さんの接続が切れています`;
        this.takeover.querySelector('[data-ref="takeover-button"]').textContent = leaveTexts(lobby).takeover;
        this.takeover.hidden = false;
        this.updateStatus();
        this.raiseNotices();
    }

    // ロビーの画面を閉じて盤面に戻る（対戦中・対戦後だけ）
    backToGame() {
        const status = this.controller?.lobby?.status;
        if (status === 'playing' || status === 'ended') {
            this.mode = 'playing';
            this.root.hidden = true;
            this.updateEnded();
            this.updateStatus();
        } else {
            this.show('lobby');
        }
    }

    renderLobby(lobby) {
        const me = lobby.seat;
        const isHost = me === lobby.hostSeat;
        const players = lobby.players.filter(player => !player.left);
        const inGame = lobby.status !== 'lobby';
        this.root.querySelector('[data-act="invite"]').disabled = false;
        this.root.querySelector('[data-act="qr"]').disabled = false;
        this.root.querySelector('[data-panel="lobby"] [data-act="leave"]').textContent = '部屋を出る';
        // 対戦が終わったあとの待合室では、ホストは設定と CPU を変えられる（次の対戦から使う）。対戦中だけは変えられない
        const playing = lobby.status === 'playing';
        const watching = (lobby.spectators ?? []).filter(spectator => spectator.connected).length;
        this.ref('count').textContent = `${players.length}/${this.maxPlayers}人（${this.minPlayers === this.maxPlayers ? this.minPlayers : `${this.minPlayers}〜${this.maxPlayers}`}人で遊べます）${watching ? `・観戦${watching}人` : ''}`;
        // 切断して猶予（disconnectGraceMs）がたった人は、ホストが外せる。猶予の終わりには何も届かないので、時刻が来たら描き直す
        clearTimeout(this.removableTimer);
        const now = this.controller?.net.serverNow() ?? Date.now();
        const removableAt = (player) => (!player.isCPU && !player.connected && Number.isFinite(lobby.disconnectGraceMs)
            && Number.isFinite(player.disconnectedAt) ? player.disconnectedAt + lobby.disconnectGraceMs : Infinity);
        const next = Math.min(...players.map(removableAt).filter(at => at > now));
        if (isHost && !playing && Number.isFinite(next)) {
            this.removableTimer = setTimeout(() => {
                if (this.controller?.lobby) this.renderLobby(this.controller.lobby);
            }, next - now + 50);
        }
        this.ref('players').replaceChildren(...players.map(player => {
            const li = document.createElement('li');
            const name = document.createElement('span');
            name.className = 'np-name';
            name.textContent = player.name;
            li.append(name);
            const tags = [];
            if (player.seat === lobby.hostSeat) tags.push('ホスト');
            if (player.seat === me) tags.push('あなた');
            if (player.isCPU) tags.push('CPU');
            else if (!player.connected) tags.push('切断中');
            tags.forEach(text => {
                const tag = document.createElement('span');
                tag.className = 'np-tag';
                tag.textContent = text;
                li.append(tag);
            });
            if (isHost && !playing && (player.isCPU || removableAt(player) <= now)) {
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.textContent = '外す';
                remove.addEventListener('click', () => this.sendLobby(`remove:${player.seat}`, net => net.removeCpu(player.seat)));
                li.append(remove);
            }
            return li;
        }));
        this.renderSettings(lobby, isHost && !playing);
        // ホストだけ、対戦中でなければ、ゲームを変えられる
        const canChangeGame = isHost && !playing;
        this.ref('change-game').hidden = !canChangeGame;
        if (canChangeGame) this.renderGamePicker();
        this.ref('host-row').hidden = !isHost;
        // CPU の追加は参加者の一覧の直下（ホストだけ）。空の行が余白だけ残らないよう、行ごと隠す
        this.ref('cpu-row').hidden = !isHost || !this.allowCpu || playing;
        this.root.querySelector('[data-act="add-cpu"]').hidden = !this.allowCpu || playing;
        this.root.querySelector('[data-act="add-cpu"]').disabled = players.length >= this.maxPlayers;
        this.root.querySelector('[data-act="start"]').textContent = inGame ? 'もう一度' : 'ゲーム開始';
        // 人間が足りないときは始められない（CPU は人数合わせ。人間1人＋CPU では始めない。サーバーも need_humans で断る）
        const humans = players.filter(player => !player.isCPU).length;
        const needHumans = lobby.status !== 'playing' && humans < (lobby.minHumans ?? 2);
        this.root.querySelector('[data-act="start"]').disabled = lobby.status === 'playing' || needHumans;
        this.ref('need-humans').hidden = !isHost || !needHumans;
        this.ref('guest-note').hidden = isHost;
        const waiting = inGame ? '部屋を作った人が次の対戦を始めるまでお待ちください' : '部屋を作った人がゲームを始めるまでお待ちください';
        this.ref('guest-note').textContent = lobby.spectator ? `観戦しています。${playing ? '' : waiting}` : waiting;
        this.root.querySelectorAll('[data-panel="lobby"] [data-act="back-to-game"]').forEach(button => { button.hidden = !inGame; });
    }

    // ゲームを変える選択肢を出す（一覧は、入口のページの games.json から読む。読めなければ名前を入れる）
    async renderGamePicker() {
        const select = this.ref('game-select');
        const input = this.ref('game-input');
        const note = this.ref('game-note');
        if (this.gameList) {
            if (select.children.length === 0) this.fillGameSelect(select);
            select.hidden = false;
            input.hidden = true;
            note.hidden = true;
            return;
        }
        if (!this.gameListLoading) {
            this.gameListLoading = this.loadGameList().then(list => {
                this.gameList = list;
                this.gameListLoading = null;
                return list;
            });
        }
        const list = await this.gameListLoading;
        if (!list) {
            select.hidden = true;
            input.hidden = false;
            note.hidden = false;
            note.textContent = 'ゲームの一覧が読めませんでした。ゲームの名前を入れてください';
            return;
        }
        this.fillGameSelect(select);
        select.hidden = false;
        input.hidden = true;
        note.hidden = true;
    }

    fillGameSelect(select) {
        const first = document.createElement('option');
        first.value = '';
        first.textContent = 'ゲームを選ぶ';
        select.replaceChildren(first, ...(this.gameList ?? []).map(({ game, name }) => {
            const option = document.createElement('option');
            option.value = game;
            option.textContent = name;
            return option;
        }));
    }

    // 入口のページの games.json（オンライン対戦のあるゲームの一覧）。読めなければ null
    async loadGameList() {
        if (typeof location === 'undefined' || typeof fetch === 'undefined') return null;
        try {
            const response = await fetch(new URL('../games.json', location.href));
            if (!response.ok) return null;
            const list = await response.json();
            if (!Array.isArray(list)) return null;
            return list
                .filter(item => item && typeof item.game === 'string' && item.game !== this.game && item.online !== false)
                .map(item => ({ game: item.game, name: typeof item.name === 'string' && item.name ? item.name : item.game }));
        } catch {
            return null;
        }
    }

    // 選んだ（入れた）ゲームに変える。断られたら、サーバーからの理由が画面に出る
    changeGame() {
        const net = this.controller?.net;
        if (!net) return;
        const select = this.ref('game-select');
        const input = this.ref('game-input');
        const next = select.hidden ? input.value.trim() : select.value;
        if (!next) {
            this.showMessage('ゲームを選んでください');
            return;
        }
        if (next === this.game) {
            this.showMessage('今のゲームです');
            return;
        }
        this.sendLobby(`game:${next}`, target => target.setGame(next));
    }

    // 設定の欄を作る。type を省くと、1つを選ぶボタン列（値は option.value）
    // type: 'multi'：複数を選ぶ（値は選んだ value の配列。min（既定 1）未満には減らせない）
    //   options: [{ value, label, note?, tag? }]（note は説明の1行、tag は右に出す印）、presets: [{ label, values: 'all' | [value] }]、summary(values)：閉じているときの要約
    renderSettings(lobby, editable) {
        const container = this.ref('settings');
        container.replaceChildren(...this.settings.map(setting => (setting.type === 'multi'
            ? this.renderMultiSetting(setting, lobby, editable)
            : this.renderSegmentSetting(setting, lobby, editable))));
    }

    renderSegmentSetting({ key, label, options }, lobby, editable) {
        const wrap = document.createElement('div');
        wrap.className = 'np-setting';
        const caption = document.createElement('span');
        caption.textContent = label;
        const segment = document.createElement('div');
        segment.className = 'np-segment';
        options.forEach(option => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = option.label;
            button.setAttribute('aria-pressed', String(lobby.settings?.[key] === option.value));
            button.disabled = !editable;
            button.addEventListener('click', () => {
                // 今の値を押しても lobby は届かないので、返事を待たない
                if (lobby.settings?.[key] === option.value) this.controller?.net.setSettings({ [key]: option.value });
                else this.sendLobby(`set:${key}:${option.value}`, net => net.setSettings({ [key]: option.value }));
            });
            segment.append(button);
        });
        wrap.append(caption, segment);
        return wrap;
    }

    renderMultiSetting(setting, lobby, editable) {
        const { key, label, options, presets = [], min = 1 } = setting;
        const values = Array.isArray(lobby.settings?.[key]) ? lobby.settings[key] : [];
        const send = (next) => {
            if (next.length < min) return;
            const picked = options.filter(option => next.includes(option.value)).map(option => option.value);
            if (JSON.stringify(picked) === JSON.stringify(values)) this.controller?.net.setSettings({ [key]: picked });
            else this.sendLobby(`set:${key}:${picked.join(',')}`, net => net.setSettings({ [key]: picked }));
        };
        const wrap = document.createElement('div');
        wrap.className = 'np-setting';
        const caption = document.createElement('span');
        caption.textContent = label;
        // 閉じた状態では、選んでいる項目の要約を出すボタン1つ。押すと一覧を開く（描き直しても開閉を覚えておく）
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'np-multi-toggle';
        const summary = document.createElement('span');
        summary.className = 'np-multi-summary';
        summary.textContent = multiSummary(setting, values);
        const change = document.createElement('span');
        change.className = 'np-multi-change';
        change.textContent = editable ? '変更' : '';
        toggle.append(summary, change);
        const body = document.createElement('div');
        body.className = 'np-multi-body';
        const opened = this.openedSettings.has(key);
        body.hidden = !opened;
        toggle.setAttribute('aria-expanded', String(opened));
        toggle.addEventListener('click', () => {
            const next = body.hidden;
            body.hidden = !next;
            toggle.setAttribute('aria-expanded', String(next));
            if (next) this.openedSettings.add(key);
            else this.openedSettings.delete(key);
        });
        if (presets.length) {
            const row = document.createElement('div');
            row.className = 'np-multi-presets';
            presets.forEach(preset => {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = preset.label;
                button.disabled = !editable;
                button.addEventListener('click', () => send(preset.values === 'all' ? options.map(option => option.value) : preset.values));
                row.append(button);
            });
            body.append(row);
        }
        const list = document.createElement('div');
        list.className = 'np-multi-list';
        options.forEach(option => {
            const button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('aria-pressed', String(values.includes(option.value)));
            button.disabled = !editable;
            const head = document.createElement('span');
            head.className = 'np-opt-head';
            const name = document.createElement('span');
            name.textContent = option.label;
            head.append(name);
            if (option.tag) {
                const tag = document.createElement('span');
                tag.textContent = option.tag;
                head.append(tag);
            }
            button.append(head);
            if (option.note) {
                const note = document.createElement('span');
                note.className = 'np-opt-note';
                note.textContent = option.note;
                button.append(note);
            }
            button.addEventListener('click', () => send(values.includes(option.value) ? values.filter(value => value !== option.value) : [...values, option.value]));
            list.append(button);
        });
        body.append(list);
        wrap.append(caption, toggle, body);
        return wrap;
    }
}

export default NetplayLobby;
