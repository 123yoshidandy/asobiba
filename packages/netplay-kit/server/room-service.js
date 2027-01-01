/**
 * オンライン対戦の部屋の処理（ゲームに共通の部分）
 * 保存先（store）と送信（send）は外から渡すので、AWS でも手元のテスト用サーバーでも同じ処理を使える
 *
 * 部屋の作成・参加・再接続・退出・ホストの引き継ぎ・開始・再戦・CPU・スタンプ・観戦・ping はここで扱い、
 * ゲームの中身は「ゲームの定義」として外から差し込む。ここからゲームのコードは import しない
 * 部屋はゲームに縛られない：部屋のレコードが gameName（今のゲームの名前）を正として持ち、
 * 定義は loadGame(名前) で遅れて読み込み、部屋ごとに解決する（#34 の基盤再設計・段階1）
 */

const DEFAULTS = {
    minPlayers: 2,
    // 開始に必要な人間の数（既定は 2。CPU は人数合わせで、人間1人＋CPU では始められない）。ひとり用の同時競争などは 1 を宣言する（1.24.0）
    // 人間が足りないときの start は need_humans で断る（始まっている対局は、人間が1人になっても続く）
    minHumans: undefined,
    maxPlayers: 4,
    maxPlayersFor: undefined,    // 部屋の設定で変わる人数の上限。(settings) => 人数（maxPlayers 以下。1.41.0）
    joinMidGame: false,          // 対戦中に新しい人が参加できるか（token での再接続は、これと関係なくいつでもできる）
    allowCpu: false,             // ロビーで CPU を足せるか
    rematch: 'host',             // 'host'：部屋を作った人が始める / 'ready'：全員が「もう1回」を押したら始まる
    stamps: [],                  // 送れるスタンプの種類
    maxNameLength: 12,
    roomTtlSeconds: 2 * 24 * 60 * 60, // 部屋は最後の操作から2日で消える
    maxCpuSteps: 1000,           // CPU が止まらなくなったときの安全装置
    maxSpectators: 0,            // 観戦者の上限（つながっている人の数）。0 なら観戦できない
    disconnectGraceMs: 30 * 1000, // 対戦中に切断した席を、残った人が CPU に替えられるようになるまでの時間（Infinity で替えられなくする）
    maxMessageLength: 8192,      // 端末から受け付けるメッセージの大きさの上限（JSON の文字数）
    messagesPerSecond: 10,       // 1接続あたりの送信回数の上限（Lambda のメモリで数えるので目安）
    messagesBurst: 20
};
// netplay-kit の通信の形の番号。前の版の画面では続けられない変更のときだけ上げる（画面側の NetplayClient.PROTOCOL と同じにする）
export const PROTOCOL = 1;
// lobby と state に添える番号（1 のうちは何も足さない）。gameProtocol は定義の protocol（ゲームの通信の形が変わったときに上げる）
const protocolFields = (definition) => ({
    ...(PROTOCOL > 1 ? { protocol: PROTOCOL } : {}),
    ...(definition.protocol > 1 ? { gameProtocol: definition.protocol } : {})
});
const CODE_ALPHABET = '0123456789'; // 部屋番号は数字だけ（スマホの数字キーボードで入れやすい）
export const ROOM_CODE_LENGTH = 4; // 部屋番号の桁数（画面側の NetplayClient.ROOM_CODE_LENGTH と同じにする）
const MAX_RETRIES = 8;              // 同時に操作されて保存がぶつかったときに試す回数（全員が同時に選ぶゲームでも足りるように）
const RETRY_WAIT_MIN_MS = 10;       // ぶつかってやり直す前の待ち。同じ相手と何度もぶつからないように、この幅の乱数にする
const RETRY_WAIT_MAX_MS = 50;
const MAX_REAP_ROUNDS = 3;          // 送れなかった接続の片付けをくり返す回数
const MAX_CODE_ATTEMPTS = 10;       // 部屋番号が使用中の部屋とぶつかったときに作り直す回数
const CONNECTION_CACHE_SIZE = 1000;
const ABANDONED_ROOM_TTL_SECONDS = 60;        // 誰も残っていない部屋（人間の席がすべて退出済み・つながっている観戦者もない）の期限。番号をすぐ使い回せる
const DISCONNECTED_LOBBY_TTL_SECONDS = 10 * 60; // ロビーで全員が切断しているだけの部屋の期限（戻ってくるかもしれないので少し待つ）
const CREATE_LIMIT = 5;                       // 1接続が部屋を作れる回数
const CREATE_WINDOW_MS = 60 * 1000;           // の、数える時間（空の部屋で番号をふさぐ使い方を防ぐ）
const REMOVED_TOKENS_LIMIT = 8;              // ロビーで外した人の token を覚える数（戻ってきたときに理由を伝える）
const PUBLIC_ROOMS_LIMIT = 20;      // 公開の部屋の一覧に載せる数（新しく作られた順）
// ゲームをまたいだ部屋の一覧（入口のページ）に載せる部屋に付ける印。DynamoDB では、この項目を鍵にした索引（OpenRooms）で引く
export const OPEN_LIST = 'OPEN';

const GAME_NAME_SHAPE = /^[a-z0-9][a-z0-9-]*$/;
// 移行前の部屋のキー（ROOM#ゲーム#部屋番号）からゲームの名前を取る。今のキー（ROOM#部屋番号）では取れないので null
export function legacyGameOfPk(pk) {
    const match = /^ROOM#([a-z0-9][a-z0-9-]*)#\d+$/.exec(pk ?? '');
    return match ? match[1] : null;
}

// 保存した部屋から、ゲームをまたいだ一覧の1行を作る（ゲームの名前が分からない部屋は載せない）
// ゲームの名前は部屋の gameName が正。移行前の部屋（キーにゲームの名前が付いた形）だけ、キーから取る
export function openRoomOf(item) {
    if (!item?.lobbyEntry) return null;
    const fromKey = /^ROOM#(?:([a-z0-9][a-z0-9-]*)#)?(\d+)$/.exec(item.pk ?? '');
    if (!fromKey) return null;
    const game = item.gameName ?? fromKey[1] ?? null;
    if (!game || !GAME_NAME_SHAPE.test(game)) return null;
    const { hostName = '', players = 0, maxPlayers = 0 } = item.lobbyEntry;
    return { game, roomCode: fromKey[2], hostName, players, maxPlayers, createdAt: item.openAt ?? null };
}
// 観戦者ができる操作（ほかは code: 'spectator' で断る）
const SPECTATOR_ACTIONS = ['ping', 'leave', 'stamp'];

// ビューの中で、定義が since で切る（新しい分だけを運ぶ）ことのある配列。画面側（netplay-lobby.js）が、挙げたものを対戦の初めからためる
const HISTORY_KEYS = ['logs', 'events'];
// 定義ごと・ビューの種類（席・観戦者）ごとに、配列を since で切っているかを1回だけ調べて覚える（Lambda の呼び出しをまたいで使う）
const historyKinds = new WeakMap();

// 共通側が受け付ける操作（ゲームの定義の actions に同じ名前は使えない）
export const RESERVED_ACTIONS = ['create', 'join', 'leave', 'ping', 'start', 'ready', 'backToLobby',
    'setSettings', 'addCpu', 'removeCpu', 'stamp', 'listRooms', 'setGame', 'takeoverSeat'];

// 保存がぶつかったとき（他の操作が先に保存した）に store が投げるエラー
export class ConflictError extends Error {}

// やり直しの前の待ち。ゲームの乱数（random）は使わない（使うと、ぶつかり方でゲームの出目や配り方の順がずれる）
const waitBeforeRetry = () => new Promise(resolve => setTimeout(resolve, RETRY_WAIT_MIN_MS + Math.random() * (RETRY_WAIT_MAX_MS - RETRY_WAIT_MIN_MS)));

// 利用者に伝えるエラー（メッセージをそのまま画面に出す）。ゲームの定義からも投げてよい
export class GameError extends Error {
    constructor(message, code = 'invalid') {
        super(message);
        this.code = code;
    }
}

// 操作を断る（理由と一緒に、今の状態を本人に返す）。ctx.reject() で投げる
class RejectError extends GameError {
    constructor(message) {
        super(message, 'rejected');
    }
}

// 1接続あたりの送信回数を数える（決まった速さで回数が戻る方式）
export class RateLimiter {
    constructor({ perSecond, burst, now = () => Date.now() }) {
        this.perSecond = perSecond;
        this.burst = burst;
        this.now = now;
        this.buckets = new Map();
    }

    allow(key) {
        const now = this.now();
        const bucket = this.buckets.get(key) ?? { tokens: this.burst, at: now };
        bucket.tokens = Math.min(this.burst, bucket.tokens + (now - bucket.at) / 1000 * this.perSecond);
        bucket.at = now;
        this.buckets.delete(key);
        this.buckets.set(key, bucket);
        if (this.buckets.size > CONNECTION_CACHE_SIZE) this.buckets.delete(this.buckets.keys().next().value);
        if (bucket.tokens < 1) return false;
        bucket.tokens -= 1;
        return true;
    }

    forget(key) {
        this.buckets.delete(key);
    }
}

// 名前に記号が入っても表示が崩れないように、記号は全角にして、制御文字は落とす（字数は増えない）
const WIDE_SYMBOLS = { '<': '＜', '>': '＞', '&': '＆', '"': '＂', "'": '＇' };
const cleanPlayerName = (name, maxLength) => String(name ?? '')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/[<>&"']/g, ch => WIDE_SYMBOLS[ch])
    .trim()
    .slice(0, maxLength);

export class RoomService {
    // loadGame: (名前) => ゲームの定義（README の「ゲームの定義」。モジュールの形でもよい。なければ null。非同期でもよい）
    // defaultGame: 接続のゲームが分からないときに使うゲームの名前（1つのゲームだけを受け持つ使い方のため）
    // store: getRoom(code) / getLegacyRoom(game, code) / putRoom(room, previousVersion) / listPublicRooms(nowSeconds, { status }) / getConnection(id) / putConnection(connection) / deleteConnection(id)
    // send: (connectionId, message) => Promise（接続が切れていれば失敗してよい）
    // connectionCache / definitionCache / limiter / limiters: Lambda の呼び出しをまたいで使い回すもの（省略するとこのインスタンスだけで持つ）
    // onMatchEnd: ({ room, game }) => Promise。対戦が終わったことを保存できたときに、対戦ごとに1回だけ呼ぶ（利用者ごとの記録。stats.js）
    // retryWait: 保存がぶつかってやり直す前に待つ関数（テストは待たないものを渡す）
    constructor({ loadGame, retryWait = waitBeforeRetry, defaultGame = null, store, send, createToken = () => crypto.randomUUID(), now = () => Date.now(), random = Math.random,
        connectionCache = new Map(), definitionCache = new Map(), limiter = null, limiters = new Map(), createLog = new Map(), onMatchEnd = null }) {
        this.loadGame = loadGame;
        this.defaultGame = defaultGame;
        this.definitions = definitionCache; // 名前 → 定義（DEFAULTS を重ねたもの。なければ null）の Promise
        this.limiters = limiters;           // 名前 → RateLimiter（定義ごとの上限で作る。limiter を渡したときはそちらだけを使う。まとめた入口は呼び出しをまたいで共有する）
        this.roomDefs = new WeakMap();      // 部屋 → その部屋のゲームの定義（部屋を読む・作るときに解決して覚える）
        this.legacyRooms = new WeakSet();   // 移行前のキーから読んだ部屋（次の保存で今のキーへ移す）
        this.store = store;
        this.sendRaw = send;
        this.goneConnections = new Set(); // 送信が 410 で失敗した接続（操作のあとで disconnect と同じ片付けをする）
        this.createToken = createToken;
        this.now = now;
        this.random = random;
        this.connectionCache = connectionCache;
        this.onMatchEnd = onMatchEnd;
        this.retryWait = retryWait;
        this.limiter = limiter;
        this.createLog = createLog;         // 接続 → 部屋を作った時刻の並び（create の回数の上限。まとめた入口は呼び出しをまたいで共有する）
    }

    // ゲームの定義を名前で解決する（読み込みはゲームごとに1回だけ。知らない名前・読み込めないものは null）
    async definitionOf(name) {
        if (!name) return null;
        if (!this.definitions.has(name)) {
            this.definitions.set(name, Promise.resolve()
                .then(() => this.loadGame(name))
                .catch(() => null)
                .then(loaded => {
                    const raw = loaded?.default ?? loaded ?? null;
                    if (!raw) return null;
                    const definition = { ...DEFAULTS, ...raw };
                    const reserved = Object.keys(definition.actions ?? {}).filter(action => RESERVED_ACTIONS.includes(action));
                    if (reserved.length > 0) throw new Error(`ゲームの定義の actions に共通の操作名は使えません: ${reserved.join(', ')}`);
                    if (!historyKinds.has(definition)) historyKinds.set(definition, { player: {}, spectator: {} });
                    return definition;
                })
                // 知らない名前・読み込めなかった名前は覚えない（setGame で別の名前を送り続けられても、覚える数が増えない）
                .then(definition => {
                    if (!definition) this.definitions.delete(name);
                    return definition;
                }));
        }
        return this.definitions.get(name);
    }

    // 部屋のゲームの定義（部屋を読む・作るときに解決済み）
    defOf(room) {
        return this.roomDefs.get(room);
    }

    // 送信回数の制限はゲームごと（定義の messagesPerSecond / messagesBurst）。limiter を渡されたときはそれを使う
    limiterFor(name, definition) {
        if (this.limiter) return this.limiter;
        if (!this.limiters.has(name)) {
            this.limiters.set(name, new RateLimiter({ perSecond: definition.messagesPerSecond, burst: definition.messagesBurst, now: this.now }));
        }
        return this.limiters.get(name);
    }

    // ===== 入口 =====

    // 届いた生のメッセージ（文字列）を処理する。大きすぎる・送りすぎ・読めないものは黙って捨てる
    // context.game: その接続がつないだゲームの名前（部屋を作るときの既定のゲーム。部屋に入ったあとは部屋の gameName が正）
    async handleRaw(connectionId, raw, context = {}) {
        const gameName = context.game ?? this.defaultGame;
        const definition = await this.definitionOf(gameName);
        const text = typeof raw === 'string' ? raw : String(raw ?? '');
        if (text.length > (definition?.maxMessageLength ?? DEFAULTS.maxMessageLength)) return;
        if (!this.limiterFor(gameName, definition ?? DEFAULTS).allow(connectionId)) return;
        let message;
        try {
            message = JSON.parse(text || '{}');
        } catch {
            return;
        }
        if (!message || typeof message !== 'object' || Array.isArray(message)) return;
        await this.handle(connectionId, message, context);
    }

    // 端末からのメッセージを処理する。保存がぶつかったら読み直してやり直す
    async handle(connectionId, message, context = {}) {
        const gameName = context.game ?? this.defaultGame;
        for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
            if (attempt > 0) await this.retryWait();
            try {
                const outbox = await this.route(connectionId, message ?? {}, gameName);
                await this.flush(outbox);
                await this.reapGone(context);
                return;
            } catch (error) {
                if (error instanceof ConflictError) continue;
                if (error instanceof GameError) {
                    await this.send(connectionId, { type: 'error', message: error.message, code: error.code });
                    return;
                }
                // 予期しない例外（ゲームの定義のバグなど）：部屋・操作・ゲームを構造化して1行残し、端末に知らせてから投げ直す
                console.log(JSON.stringify({ event: 'action_failed', game: gameName, action: message?.action, room: message?.roomCode ?? this.connectionCache.get(connectionId) ?? null, error: error?.name, message: error?.message }));
                await this.send(connectionId, { type: 'error', message: 'うまくいきませんでした', code: 'internal' }).catch(() => {});
                throw error;
            }
        }
        await this.send(connectionId, { type: 'error', message: '混み合っています。もう一度操作してください', code: 'busy' });
    }

    // 接続が切れたら、参加者を「切断中」にする（席はそのまま残し、再接続できるようにする）
    // context.game: その接続がつないだゲームの名前（移行前のキーで保存された部屋を探すときに使う）
    async disconnect(connectionId, context = {}) {
        const gameName = context.game ?? this.defaultGame;
        // 接続の記録は、部屋を直せたあとに消す（諦めたときは残し、次の 410 の片付けでもう一度直せるようにする）
        const connection = await this.store.getConnection(connectionId);
        this.connectionCache.delete(connectionId);
        this.limiter?.forget(connectionId);
        this.limiters.get(gameName)?.forget(connectionId);
        this.createLog.delete(connectionId);
        if (!connection) return;

        for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
            if (attempt > 0) await this.retryWait();
            const room = await this.loadRoom(connection.roomCode, gameName);
            const seat = room ? this.seatOf(room, connectionId) : -1;
            const spectator = room && seat < 0 ? this.spectatorOf(room, connectionId) : null;
            if (seat < 0 && !spectator) {
                await this.store.deleteConnection(connectionId);
                return;
            }
            const lobbyBefore = this.lobbyKey(room);
            // 観戦者も、token で戻れるように一覧に残す（上限に数えるのは、つながっている人だけ）
            if (spectator) spectator.connectionId = null;
            else {
                room.players[seat].connectionId = null;
                if (!room.players[seat].isCPU) room.players[seat].disconnectedAt = this.now(); // 残った人が CPU に替えられるまでの猶予の起点
            }
            const outbox = [];
            if (seat >= 0 && room.status === 'playing') {
                outbox.push(...this.runHook(room, seat, {}, ctx => this.defOf(room).onPlayerGone?.(ctx, { seat, reason: 'disconnected' })));
            }
            try {
                await this.saveRoom(room);
                await this.store.deleteConnection(connectionId);
                await this.flush(this.withVersion(room, this.withLobby(room, lobbyBefore, outbox)));
                await this.reapGone(context);
                return;
            } catch (error) {
                if (!(error instanceof ConflictError)) throw error;
            }
        }
        // 保存のぶつかりでやり直しを使い切った（席の connectionId が残ったままになる）。あとで調べられるよう1行残す
        console.log(JSON.stringify({ event: 'disconnect_conflict', connectionId, room: connection.roomCode, game: gameName }));
    }

    // 送信が「接続がもうない」（410）で失敗した接続を、切断と同じ片付けにかける
    // （$disconnect が届かなかった・保存のぶつかりで片付けきれなかった席が「接続中」のまま残らないように）
    async reapGone(context = {}) {
        for (let round = 0; round < MAX_REAP_ROUNDS && this.goneConnections.size > 0; round++) {
            const ids = [...this.goneConnections];
            this.goneConnections.clear();
            for (const id of ids) {
                try {
                    await this.disconnect(id, context);
                } catch (error) {
                    console.log(JSON.stringify({ event: 'reap_failed', connectionId: id, error: error?.name, message: error?.message }));
                }
            }
        }
        this.goneConnections.clear();
    }

    async route(connectionId, message, gameName) {
        switch (message.action) {
            case 'create': return this.createRoom(connectionId, message, gameName);
            case 'join': return this.joinRoom(connectionId, message, gameName);
            case 'listRooms': return this.listPublicRooms(connectionId, { spectate: message.spectate === true, gameName });
            case 'ping': {
                // 期限を使わないゲームで、端末の版が付いていなければ、部屋を読まずに返す（接続を保つための ping で読み込みを増やさない）
                const definition = await this.definitionOf(gameName);
                if (!definition?.deadline && !Number.isFinite(message.version)) return [this.pong(connectionId, message)];
                break;
            }
        }

        // ここから先は部屋に入っている端末だけ
        const { room, seat, spectator } = await this.loadMember(connectionId, { quiet: message.action === 'ping', gameName });
        if (!room) return [this.pong(connectionId, message)];
        if (spectator && !SPECTATOR_ACTIONS.includes(message.action)) throw new GameError('観戦中は操作できません', 'spectator');
        const lobbyBefore = this.lobbyKey(room);
        const deadline = this.checkDeadline(room);

        if (spectator) {
            let outbox;
            switch (message.action) {
                case 'ping': outbox = [this.pong(connectionId, message), ...this.spectatorResyncMessages(room, spectator, message.version)]; break;
                case 'leave': return this.withVersion(room, [...deadline.outbox, ...await this.leaveAsSpectator(room, spectator, connectionId, lobbyBefore)]);
                default: outbox = this.stamp(room, { spectator }, message.stamp); break;
            }
            if (deadline.save) await this.saveRoom(room);
            return this.withVersion(room, this.withLobby(room, lobbyBefore, [...deadline.outbox, ...outbox]));
        }

        let outbox;
        switch (message.action) {
            case 'ping': outbox = [this.pong(connectionId, message), ...this.resyncMessages(room, seat, message.version)]; break;
            case 'leave': return this.withVersion(room, [...deadline.outbox, ...await this.leaveRoom(room, seat, connectionId, lobbyBefore)]);
            case 'start': outbox = this.startMatch(room, seat); break;
            case 'ready': outbox = this.setReady(room, seat, message.ready !== false); break;
            case 'backToLobby': outbox = this.backToLobby(room, seat); break;
            case 'setSettings': outbox = this.setSettings(room, seat, message.settings); break;
            case 'setGame': outbox = await this.setGame(room, seat, message.game); break;
            case 'addCpu': outbox = this.addCpu(room, seat); break;
            case 'removeCpu': outbox = this.removeCpu(room, seat, message.seat); break;
            case 'takeoverSeat': outbox = this.takeoverSeat(room, message.seat); break;
            case 'stamp': outbox = this.stamp(room, { seat }, message.stamp); break;
            default: outbox = this.gameAction(room, seat, message); break;
        }

        // 保存するのは、部屋が変わったときだけ（期限切れの処理を含む）
        if (outbox.save || deadline.save) await this.saveRoom(room);
        return this.withVersion(room, this.withLobby(room, lobbyBefore, [...deadline.outbox, ...outbox]));
    }

    // ===== 部屋に入る =====

    // 部屋はすべて公開にする（listRooms の一覧から入れる）。古い画面が public: false を送ってきても公開にする（1.12.0）
    // 部屋のゲームは、接続がつないだゲーム（gameName）で決まる。部屋の gameName がそのあとの正になる
    async createRoom(connectionId, { name }, gameName) {
        const definition = await this.definitionOf(gameName);
        if (!definition) throw new GameError('ゲームが見つかりません', 'unknown_game');
        this.claimCreate(connectionId);
        await this.leaveCurrentRoom(connectionId, gameName);
        const room = {
            code: null,
            version: 0,
            gameName,        // この部屋のゲームの名前（部屋のキーはゲームに縛られない）
            isPublic: true,
            createdAt: this.now(),
            status: 'lobby', // lobby → playing → ended → playing（再戦）／lobby
            matchId: 0,      // 対戦ごとに増える番号（前の対戦のメッセージが混ざらないように）
            settings: definition.settings?.defaults?.() ?? {},
            players: [],
            spectators: [],  // 観戦者（席を持たず、操作も送れない。人数の上限に数えない）
            game: null,
            carry: null      // 対戦をまたいで残すもの（通算の勝ち数など。ゲームの carryOver が決める）
        };
        this.roomDefs.set(room, definition);
        room.players.push(this.newPlayer(room, name, connectionId));

        // 部屋番号が既存の部屋とぶつかったら作り直す
        for (let attempt = 0; ; attempt++) {
            room.code = this.createRoomCode();
            try {
                await this.saveRoom(room);
                break;
            } catch (error) {
                if (!(error instanceof ConflictError) || attempt >= MAX_CODE_ATTEMPTS - 1) throw error;
            }
        }
        await this.putConnection(connectionId, room);
        return this.withVersion(room, [this.joinedMessage(room, 0), ...this.lobbyMessages(room)]);
    }

    // 1つの接続が部屋を作る回数を絞る（くり返して、空の部屋で4桁の番号を使い切るのを防ぐ）
    claimCreate(connectionId) {
        const now = this.now();
        const recent = (this.createLog.get(connectionId) ?? []).filter(at => now - at < CREATE_WINDOW_MS);
        if (recent.length >= CREATE_LIMIT) {
            this.createLog.set(connectionId, recent);
            throw new GameError('部屋を作る回数が多すぎます。しばらくしてからやり直してください', 'create_limit');
        }
        recent.push(now);
        this.createLog.delete(connectionId);
        this.createLog.set(connectionId, recent);
        if (this.createLog.size > CONNECTION_CACHE_SIZE) this.createLog.delete(this.createLog.keys().next().value);
    }

    // 部屋に参加する。token が参加者のものなら、その席に再接続する（対戦中でも戻れる。退出した人は戻れない）
    // spectate: true なら観戦者として入る（対戦中でも入れる）。token が観戦者のものなら、観戦者として戻る
    // 再接続したら joined → lobby → state の順で送る
    async joinRoom(connectionId, { roomCode, name, token, spectate }, gameName) {
        const room = await this.loadRoom(String(roomCode ?? '').trim(), gameName);
        // ほかのゲームの部屋には入らない（部屋番号が全ゲームで共通になったため、ゲームの名前で確かめる）
        // ただし、token がこの部屋の人のものなら通す。切断中にホストがゲームを変えても席に戻れる（画面は lobby の game を見て移る）
        if (!room || (gameName && room.gameName !== gameName && !this.isMemberToken(room, token, name))) {
            throw new GameError('部屋が見つかりません', 'room_not_found');
        }
        const definition = this.defOf(room);
        const lobbyBefore = this.lobbyKey(room);

        let seat = token ? room.players.findIndex(player => player.token === token && !player.left) : -1;
        const watcher = seat < 0 && token ? this.spectatorsOf(room).find(spectator => spectator.token === token) : null;
        // token だけで（名前なしで）入り直そうとして合う席も観戦者もないときは、期限切れで番号が使い回された別の部屋。他人の部屋に入れない
        if (!watcher && seat < 0 && token && !String(name ?? '').trim()) {
            // 席が退出済み（切断中に残った人が CPU に替えた）なら、画面で理由を出せるよう別のコードで断る
            if (room.players.some(player => player.token === token && player.takenOver)) {
                const how = { cpu: '席が CPU に替わった', forfeit: '負けになった', stop: '対戦から外れた', resign: '席が CPU に替わった', lose: '席が CPU に替わった' }[this.leaveEffectOf(definition, room)];
                throw new GameError(`接続が切れていた間に、${how ?? '席が替わった'}ので、この部屋には戻れません`, 'seat_taken');
            }
            if (room.removedTokens?.includes(token)) {
                throw new GameError('接続が切れていた間に、部屋を作った人があなたの席を外しました', 'removed');
            }
            throw new GameError('部屋に入っていません', 'not_member');
        }
        // この接続が別の部屋にいれば、先にそこを出る（token で戻る場合も。前の部屋に「接続中」の席が残らないように）。
        // 同じ部屋への token なしの参加は断る。このあと入れない部屋なら、今いる部屋を出る前に断る
        const returning = Boolean(watcher) || seat >= 0;
        if (!returning && this.seatOf(room, connectionId) < 0 && !this.spectatorOf(room, connectionId)) this.assertCanJoin(room, spectate === true);
        await this.leaveCurrentRoom(connectionId, gameName, room.code, { stay: returning });
        if (watcher || (seat < 0 && spectate === true)) return this.joinAsSpectator(room, connectionId, { name, watcher, lobbyBefore });
        const outbox = [];
        if (seat >= 0) {
            room.players[seat].connectionId = connectionId;
            delete room.players[seat].disconnectedAt;
        } else {
            const canJoinMidGame = definition.joinMidGame && room.status !== 'lobby';
            this.assertCanJoin(room, false);
            // 対戦後の部屋に新しい人が来たら、ロビーに戻して迎える（抜けた人の代わりや、招待し直した人と、次の対戦を始められるように）
            if (room.status === 'ended' && !definition.joinMidGame) this.resetToLobby(room);
            room.players.push(this.newPlayer(room, name, connectionId));
            seat = room.players.length - 1;
            if (canJoinMidGame && room.game) {
                outbox.push(...this.runHook(room, seat, {}, ctx => definition.onJoin?.(ctx, { seat })));
            }
        }

        await this.saveRoom(room);
        await this.putConnection(connectionId, room);

        const messages = [this.joinedMessage(room, seat), ...this.lobbyMessages(room)];
        if (room.status !== 'lobby' && room.game) {
            const game = this.restoreGame(room);
            const since = definition.joinMark ? definition.joinMark(game) : null;
            messages.push(this.stateMessage(room, game, seat, since, { catchup: true }));
        }
        const others = this.withLobby(room, lobbyBefore, outbox)
            .filter(entry => entry.connectionId !== connectionId);
        return this.withVersion(room, [...messages, ...others]);
    }

    // token が、この部屋の席（退出していない）か観戦者のものか
    // CPU に替えられた席は、名前なし（入り直し）なら含める（seat_taken で理由を伝える。名前があると新しい席を作るので通さない）
    isMemberToken(room, token, name) {
        if (!token) return false;
        return room.players.some(player => player.token === token && (!player.left || (player.takenOver && !String(name ?? '').trim())))
            || this.spectatorsOf(room).some(spectator => spectator.token === token);
    }

    // 新しく入れる部屋かを確かめる（席なら開始済み・満員、観戦なら観戦できるか・つながっている観戦者の数）。入れなければ GameError
    assertCanJoin(room, spectate) {
        const definition = this.defOf(room);
        if (spectate) {
            if (!definition.maxSpectators || definition.canSpectate?.(room.settings) === false) {
                throw new GameError('この部屋は観戦できません', 'spectate_unavailable');
            }
            if (this.spectatorsOf(room).filter(entry => entry.connectionId).length >= definition.maxSpectators) {
                throw new GameError('観戦できる人数がいっぱいです', 'spectators_full');
            }
            return;
        }
        if (room.status === 'playing' && !definition.joinMidGame) throw new GameError('この部屋は対戦が始まっています', 'already_started');
        if (this.activePlayers(room).length >= this.maxPlayersOf(definition, room)) throw new GameError('この部屋は満員です', 'room_full');
    }

    // 観戦者として入る（watcher があれば、その人として戻る）
    // 上限に数えるのはつながっている観戦者だけ。満ちていたら、切れたままの観戦者を古い順に外して空ける
    async joinAsSpectator(room, connectionId, { name, watcher, lobbyBefore }) {
        const definition = this.defOf(room);
        if (!definition.maxSpectators) throw new GameError('この部屋は観戦できません', 'spectate_unavailable');
        room.spectators = this.spectatorsOf(room);
        let spectator = watcher;
        if (spectator) {
            spectator.connectionId = connectionId;
        } else {
            while (room.spectators.length >= definition.maxSpectators) {
                const gone = room.spectators.findIndex(entry => !entry.connectionId);
                if (gone < 0) throw new GameError('観戦できる人数がいっぱいです', 'spectators_full');
                room.spectators.splice(gone, 1);
            }
            spectator = this.newSpectator(room, name, connectionId);
            room.spectators.push(spectator);
        }

        await this.saveRoom(room);
        await this.putConnection(connectionId, room);

        // 途中から入っても、再接続と同じく joined → lobby → 今の state（観戦者用のビュー）の順で届く
        const messages = [this.spectatorJoinedMessage(room, spectator), this.spectatorLobbyMessage(room, spectator)];
        if (room.status !== 'lobby' && room.game && definition.spectatorView) {
            const game = this.restoreGame(room);
            messages.push(this.spectatorStateMessage(room, game, spectator, definition.joinMark ? definition.joinMark(game) : null, { catchup: true }));
        }
        const others = this.lobbyMessagesIfChanged(room, lobbyBefore).filter(entry => entry.connectionId !== connectionId);
        return this.withVersion(room, [...messages, ...others]);
    }

    // 接続がすでに部屋にいれば、先にその部屋を出る（leave と同じ片付け。ほかの人への知らせはすぐに送る）
    // keepCode の部屋にいるときは、出ずに already_in_room で断る（同じ部屋に token なしで2回入って席が2つできるのを防ぐ）
    // stay: true（token で同じ席・観戦者に戻る）なら、keepCode の部屋にいても断らない
    async leaveCurrentRoom(connectionId, gameName, keepCode = null, { stay = false } = {}) {
        const { room, seat, spectator } = await this.loadMember(connectionId, { quiet: true, gameName });
        if (!room) return;
        if (keepCode && room.code === keepCode) {
            if (stay) return;
            throw new GameError('すでにこの部屋に入っています', 'already_in_room');
        }
        const lobbyBefore = this.lobbyKey(room);
        const outbox = spectator
            ? await this.leaveAsSpectator(room, spectator, connectionId, lobbyBefore)
            : await this.leaveRoom(room, seat, connectionId, lobbyBefore);
        await this.flush(this.withVersion(room, outbox.filter(entry => entry.connectionId !== connectionId)));
    }

    // 観戦をやめる（一覧から外す）
    async leaveAsSpectator(room, spectator, connectionId, lobbyBefore) {
        room.spectators = this.spectatorsOf(room).filter(entry => entry !== spectator);
        await this.saveRoom(room);
        await this.store.deleteConnection(connectionId);
        this.connectionCache.delete(connectionId);
        return [
            { connectionId, message: { type: 'left' } },
            ...this.lobbyMessagesIfChanged(room, lobbyBefore).filter(entry => entry.connectionId !== connectionId)
        ];
    }

    // 部屋を出る。ロビーでは席から外し（後ろの人の席が詰まる）、対戦中・対戦後は「退出」として席を残す
    async leaveRoom(room, seat, connectionId, lobbyBefore) {
        const outbox = [];
        if (room.status === 'lobby') {
            room.players.splice(seat, 1);
        } else {
            const player = room.players[seat];
            player.left = true;
            player.ready = false;
            player.connectionId = null;
            delete player.disconnectedAt;
            if (room.status === 'playing') {
                if (this.forfeitsOnLeave(room)) {
                    // 出た人の負けで対戦を終える。ゲームの状態は変えず、決着は部屋に残す
                    room.status = 'ended';
                    room.forfeit = { seat, matchId: room.matchId };
                } else {
                    outbox.push(...this.runHook(room, seat, {}, ctx => this.defOf(room).onPlayerGone?.(ctx, { seat, reason: 'left' })));
                }
            }
        }
        // 抜けた人以外が全員「もう1回」を押していれば、ここで始まる
        const started = this.readyStartIfAll(room);
        await this.saveRoom(room);
        await this.store.deleteConnection(connectionId);
        this.connectionCache.delete(connectionId);
        return [
            { connectionId, message: { type: 'left' } },
            ...this.withLobby(room, lobbyBefore, outbox).filter(entry => entry.connectionId !== connectionId),
            ...started
        ];
    }

    // 自分で部屋を出たら、ゲームに知らせずに部屋の側で負けにするか（leaveEffect: 'lose'）。ゲームが終わっていれば、ゲームに任せる
    forfeitsOnLeave(room) {
        const definition = this.defOf(room);
        return Boolean(room.game) && this.leaveEffectOf(definition, room) === 'lose' && !definition.isOver?.(this.restoreGame(room));
    }

    // 切断したまま戻らない席を、CPU に替える（部屋にいる誰でも送れる。切断から disconnectGraceMs がたった席だけ）
    // その席は「抜けた」（reason: 'left'）と同じ道でゲームに知らせるので、ゲームの定義は CPU の引き継ぎだけを書けばよい
    takeoverSeat(room, targetSeat) {
        const player = Number.isInteger(targetSeat) ? room.players[targetSeat] : null;
        if (room.status !== 'playing' || !room.game || !player || player.isCPU) throw new GameError('その席は替えられません', 'takeover_invalid');
        if (player.left) throw new GameError('その席はもう替わっています', 'takeover_done');
        if (player.connectionId) throw new GameError('その人はつながっています', 'takeover_connected');
        if (!this.takeoverableSeats(room).includes(targetSeat)) throw new GameError('もう少し待ってから替えてください', 'takeover_too_early');
        player.left = true;
        player.takenOver = true; // 切断中に CPU に替えられた席（戻ってきたら seat_taken で理由を伝える）
        player.ready = false;
        player.connectionId = null;
        delete player.disconnectedAt;
        return withSave(this.runHook(room, targetSeat, {}, ctx => this.defOf(room).onPlayerGone?.(ctx, { seat: targetSeat, reason: 'left', takeover: true })));
    }

    // CPU に替えられる席：対戦中に切断し、まだ戻らず、切断から猶予（定義の disconnectGraceMs）がたった人の席
    takeoverableSeats(room) {
        const grace = this.defOf(room).disconnectGraceMs;
        if (room.status !== 'playing' || !room.game || !Number.isFinite(grace)) return [];
        const now = this.now();
        return room.players
            .map((player, seat) => ({ player, seat }))
            .filter(({ player }) => !player.isCPU && !player.left && !player.connectionId
                && Number.isFinite(player.disconnectedAt) && now - player.disconnectedAt >= grace)
            .map(({ seat }) => seat);
    }

    // 入れる公開の部屋の一覧を返す（部屋に入っていなくてよい）
    // 載せるのは、ロビーで待っていて、満員でなく、つながっている人がいる部屋だけ。token などは載せない
    // spectate: true なら、観戦できる部屋（対戦中で、観戦の枠が空いている部屋）の一覧にする
    async listPublicRooms(connectionId, { spectate = false, gameName = null } = {}) {
        const nowSeconds = Math.floor(this.now() / 1000);
        const definition = await this.definitionOf(gameName);
        if (!definition) return [{ connectionId, message: { type: 'rooms', spectate, rooms: [] } }];
        if (spectate && !definition.maxSpectators) return [{ connectionId, message: { type: 'rooms', spectate, rooms: [] } }];
        // 観戦できるゲームだけ、ふだんの一覧に印を足す（画面はこれがあるときだけ、観戦の一覧を頼む。前の版の画面は読まない）
        const spectatable = !spectate && definition.maxSpectators && definition.spectatorView ? { spectatable: true } : {};
        const status = spectate ? 'playing' : 'lobby';
        const watching = (room) => this.spectatorsOf(room).filter(spectator => spectator.connectionId).length;
        const rooms = (await this.store.listPublicRooms(nowSeconds, { status }))
            // 保存先は全ゲームの部屋を返すので、この接続のゲームの部屋だけに絞る（移行前の部屋はキーからゲームを取る）
            .filter(room => (room.gameName ?? legacyGameOfPk(room.pk)) === gameName)
            .filter(room => room.isPublic && room.status === status && room.expiresAt > nowSeconds)
            .filter(room => spectate ? watching(room) < definition.maxSpectators && definition.canSpectate?.(room.settings) !== false
                : this.activePlayers(room).length < this.maxPlayersOf(definition, room))
            .filter(room => room.players.some(player => !player.isCPU && player.connectionId))
            .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
            .slice(0, PUBLIC_ROOMS_LIMIT)
            .map(room => ({
                roomCode: room.code,
                hostName: room.players[this.hostSeat(room)]?.name ?? '',
                players: this.activePlayers(room).length,
                maxPlayers: this.maxPlayersOf(definition, room),
                settings: definition.settings?.forLobby ? definition.settings.forLobby(room.settings) : room.settings,
                createdAt: room.createdAt ?? null,
                ...(spectate ? { spectators: watching(room), maxSpectators: definition.maxSpectators } : {})
            }));
        return [{ connectionId, message: { type: 'rooms', spectate, rooms, ...spectatable } }];
    }

    // ===== ロビー・開始・再戦 =====

    setSettings(room, seat, patch) {
        this.assertHost(room, seat);
        if (room.status === 'playing') throw new GameError('対戦中は変更できません', 'already_started');
        const validate = this.defOf(room).settings?.validate;
        if (!validate) throw new GameError('変えられる設定がありません');
        room.settings = validate(patch ?? {}, room.settings);
        return withSave([]);
    }

    // ゲームを変える（部屋を作った人だけ。ロビーか対戦後のみ）
    // 対戦の状態・通算の記録は捨て、設定は新しいゲームの既定にし、ready を外し、対戦番号を増やす
    // 人数が新しいゲームに合わないとき、観戦者がいて観戦できないゲームに変えるときは断る
    // CPU は、新しいゲームが使えなければ外す（あとでまた足せる）
    async setGame(room, seat, game) {
        this.assertHost(room, seat);
        if (room.status === 'playing') throw new GameError('対戦中は変更できません', 'already_started');
        const name = String(game ?? '').trim();
        if (!name || name === room.gameName) return withoutSave([]);
        if (name.length > 64 || !GAME_NAME_SHAPE.test(name)) throw new GameError('ゲームが見つかりません', 'unknown_game');
        const definition = await this.definitionOf(name);
        if (!definition) throw new GameError('ゲームが見つかりません', 'unknown_game');
        // 残る参加者（退出した人と、使えない CPU は除く）で人数が合うか確かめてから変える
        const staying = room.players.filter(player => !player.left && (definition.allowCpu || !player.isCPU));
        if (staying.length < definition.minPlayers || staying.length > definition.maxPlayers) {
            throw new GameError('今の人数ではそのゲームは遊べません', 'player_count_mismatch');
        }
        if (!definition.maxSpectators && this.spectatorsOf(room).some(spectator => spectator.connectionId)) {
            throw new GameError('観戦者がいるため、そのゲームには変えられません', 'spectate_unavailable');
        }
        this.removeLeftPlayers(room);
        if (!definition.allowCpu) room.players = room.players.filter(player => !player.isCPU);
        room.gameName = name;
        this.roomDefs.set(room, definition);
        room.game = null;
        room.carry = null;
        room.status = 'lobby';
        delete room.forfeit;
        room.matchId += 1;
        room.settings = definition.settings?.defaults?.() ?? {};
        room.players.forEach(player => { player.ready = false; });
        return withSave([]);
    }

    addCpu(room, seat) {
        const definition = this.defOf(room);
        this.assertHost(room, seat);
        if (!definition.allowCpu) throw new GameError('CPU は使えません');
        if (room.status === 'playing') throw new GameError('対戦中は変更できません', 'already_started');
        if (this.activePlayers(room).length >= this.maxPlayersOf(definition, room)) throw new GameError('これ以上参加できません', 'room_full');
        const cpuCount = room.players.filter(player => player.isCPU).length;
        room.players.push({ id: this.createPlayerId(), name: `CPU${cpuCount + 1}`, isCPU: true, token: null, connectionId: null });
        return withSave([]);
    }

    // CPU と、切断してから猶予（disconnectGraceMs）がたった人の席を外す（つながっている人・切れてすぐの人は外さない）
    removeCpu(room, seat, targetSeat) {
        this.assertHost(room, seat);
        if (room.status === 'playing') throw new GameError('対戦中は変更できません', 'already_started');
        const target = room.players[targetSeat];
        const grace = this.defOf(room).disconnectGraceMs;
        const gone = Boolean(target) && !target.isCPU && !target.left && !target.connectionId
            && Number.isFinite(target.disconnectedAt) && this.now() - target.disconnectedAt >= grace;
        if (!target?.isCPU && !gone) throw new GameError('外せるのは CPU だけです');
        if (gone) room.removedTokens = [...(room.removedTokens ?? []), target.token].slice(-REMOVED_TOKENS_LIMIT);
        // 対戦後（ended）は、終わった対戦の局面が席の番号で残っている。席を詰めるとずれるので、先にロビーへ戻して局面を閉じる
        if (room.status === 'ended') this.resetToLobby(room);
        room.players.splice(room.players.indexOf(target), 1);
        return withSave([]);
    }

    // 対戦を始める（ロビーから、または対戦後の再戦）。部屋を作った人だけが操作できる
    startMatch(room, seat) {
        this.assertHost(room, seat);
        if (room.status === 'playing') throw new GameError('対戦中です', 'already_started');
        return this.beginMatch(room);
    }

    // 「もう1回」の準備ができた（rematch: 'ready' のとき、全員がそろったら始まる）
    setReady(room, seat, ready) {
        if (this.defOf(room).rematch !== 'ready') throw new GameError('今はその操作はできません');
        if (room.status === 'playing') return withoutSave([]);
        room.players[seat].ready = ready;
        const started = this.readyStartIfAll(room);
        return withSave(started);
    }

    readyStartIfAll(room) {
        const definition = this.defOf(room);
        if (definition.rematch !== 'ready' || room.status === 'playing') return [];
        const humans = this.activePlayers(room).filter(player => !player.isCPU);
        if (humans.length === 0 || !humans.every(player => player.ready)) return [];
        if (this.activePlayers(room).length < definition.minPlayers) return [];
        if (humans.length < this.minHumansOf(definition)) return [];
        return this.beginMatch(room);
    }

    beginMatch(room) {
        const definition = this.defOf(room);
        if (room.status === 'ended') this.removeLeftPlayers(room);
        const players = this.activePlayers(room);
        if (players.length < definition.minPlayers) {
            throw new GameError(`${definition.minPlayers}人以上で始めてください`, 'not_enough_players');
        }
        // オンライン対戦は人間同士。CPU は人数合わせなので、人間が少なすぎる部屋（人間1人＋CPU など）は始めない
        if (players.filter(player => !player.isCPU).length < this.minHumansOf(definition)) {
            throw new GameError('ほかの人が入るまで始められません（CPU は数合わせです）', 'need_humans');
        }
        // ゲームが足す開始の条件（全員が接続しているときだけ、など）。理由を返したら始めない
        const reason = definition.canStart?.(this.lobbyState(room));
        if (reason) throw new GameError(reason, 'cannot_start');
        room.players.forEach(player => {
            player.ready = false;
            // ロビー・対戦後に切れていた席の猶予は、対戦を始めた時刻から数え直す（始まった直後に替えられないように）
            if (!player.isCPU && !player.left && !player.connectionId) player.disconnectedAt = this.now();
        });
        room.status = 'playing';
        delete room.forfeit;
        room.matchId += 1;
        room.step = 0; // この対戦が進んだ回数（state に載せる。画面が、離れている間に進んだかを知る）
        // 先手の席は毎回ランダムに決める（席順は変えない。席順を変えるとホスト役まで入れ替わるため）
        // 再戦でも先手が固定されないように、初戦・再戦の区別なく毎回引き直す
        const firstSeat = Math.floor(this.random() * players.length);
        const game = definition.create({
            players: room.players.map(({ id, name, isCPU }) => ({ id, name, isCPU: Boolean(isCPU) })),
            settings: definition.settings?.forStart ? definition.settings.forStart(room.settings) : room.settings,
            carry: room.carry,
            matchId: room.matchId,
            firstSeat,
            random: this.random,
            now: this.now()
        });
        const ctx = new GameContext(this, room, null, {});
        ctx.setGame(game);
        return withSave(this.afterGameChange(ctx, null));
    }

    // 部屋（ロビー）に戻る。対戦後は誰でも、対戦中は部屋を作った人だけが操作できる
    // 退出した人はここで席から外し、残った人の先頭が部屋を作った人の役を引き継ぐ
    backToLobby(room, seat) {
        if (room.status === 'lobby') return withoutSave([]);
        if (room.status === 'playing') this.assertHost(room, seat);
        this.resetToLobby(room);
        return withSave([]);
    }

    // 局面を閉じてロビーにする（退出した人の席は外す）
    resetToLobby(room) {
        room.status = 'lobby';
        room.game = null;
        delete room.forfeit;
        this.removeLeftPlayers(room);
        room.players.forEach(player => { player.ready = false; });
    }

    // スタンプ（短い定型の反応）を全員（観戦者も）に送る。保存しない
    // 観戦者が送ったものは seat: null と、観戦者の id・名前を付ける
    stamp(room, { seat = null, spectator = null }, stamp) {
        if (!this.defOf(room).stamps.includes(stamp)) return withoutSave([]);
        const from = spectator ? { seat: null, spectator: { id: spectator.id, name: spectator.name } } : { seat };
        const message = { type: 'stamp', ...from, stamp };
        return withoutSave([...this.toConnected(room, () => message), ...this.toSpectators(room, message)]);
    }

    // ===== ゲームの操作 =====

    gameAction(room, seat, message) {
        const definition = this.defOf(room);
        const action = definition.actions?.[message.action];
        if (!action) throw new GameError('不明な操作です');
        const { handle, readOnly = false, when = 'playing' } = typeof action === 'function' ? { handle: action } : action;

        // 対戦中だけの操作は、対戦の外や前の対戦（matchId 違い）から届いたら黙って捨てる
        if (when === 'playing' && (room.status !== 'playing' || !room.game)) return withoutSave([]);
        if (message.matchId !== undefined && message.matchId !== room.matchId) return withoutSave([]);

        const ctx = new GameContext(this, room, seat, message);
        const since = !readOnly && definition.mark && room.game ? definition.mark(ctx.game) : null;
        try {
            handle(ctx);
        } catch (error) {
            if (!(error instanceof RejectError)) throw error;
            // 受け付けられなかったら理由と今の状態を返し、画面を正しい状態に戻す
            const reply = [{ connectionId: room.players[seat].connectionId, message: { type: 'error', message: error.message, code: error.code } }];
            if (room.game) {
                const game = this.restoreGame(room);
                reply.push(this.stateMessage(room, game, seat, definition.mark ? definition.mark(game) : null));
            }
            return withoutSave(reply);
        }
        if (readOnly || ctx.ignored) return withoutSave(ctx.outbox);
        // ロビーでも受け付ける操作（when: 'any'）で、まだゲームがないときは、ビューを作らずに保存だけする
        if (!room.game && !ctx.liveGame) return withSave(ctx.outbox);
        room.step = (room.step ?? 0) + 1;
        return withSave(this.afterGameChange(ctx, since));
    }

    // 退出・切断・参加・期限切れをゲームに知らせる。ゲームが何もしなければ（ignore）状態は送らない
    runHook(room, seat, message, call) {
        if (!room.game) return [];
        const definition = this.defOf(room);
        const ctx = new GameContext(this, room, seat, message);
        const since = definition.mark ? definition.mark(ctx.game) : null;
        call(ctx);
        if (ctx.ignored || !ctx.touched) return ctx.outbox;
        return this.afterGameChange(ctx, since);
    }

    // 届いたメッセージのたびに、ゲームの期限（手番の時間制限など）を確かめる。Lambda はタイマーを持てないため
    checkDeadline(room) {
        const definition = this.defOf(room);
        if (!definition.deadline || room.status !== 'playing' || !room.game) return { outbox: [], save: false };
        const deadline = definition.deadline(this.restoreGame(room), room);
        if (deadline === null || deadline === undefined || this.now() < deadline) return { outbox: [], save: false };
        room.step = (room.step ?? 0) + 1; // 時間切れでも対戦は進む
        const outbox = this.runHook(room, null, {}, ctx => { ctx.touched = true; definition.onDeadline(ctx); });
        return { outbox, save: true };
    }

    // ゲームが変わったあと：CPU を進め、終わりを判定し、保存する形に戻して、各人のビューを作る
    afterGameChange(ctx, since) {
        const { room } = ctx;
        const definition = this.defOf(room);
        const game = ctx.game;
        const states = [];
        if (!ctx.stateSuppressed) states.push(...this.snapshot(room, game, since));
        states.push(...this.runCpu(room, game));

        if (room.status === 'playing' && definition.isOver?.(game)) room.status = 'ended';
        // 退出で決着した対戦（forfeit）は、ゲームが決着していないので carryOver を呼ばない
        if (room.status === 'ended' && !room.forfeit && definition.carryOver) room.carry = definition.carryOver(game, room.carry);
        room.game = definition.persist ? definition.persist(game) : game;
        return [...ctx.outbox, ...states];
    }

    // 人間の操作が必要になるまで CPU を進め、1手ごとの各人のビューを残す（画面で間を置いて見せるため cpu: true を付ける）
    runCpu(room, game) {
        const definition = this.defOf(room);
        const cpu = definition.cpu;
        if (!cpu || room.status !== 'playing') return [];
        // 残っている人の席がなければ進めない（見る人も記録もない対局を、終局まで計算しない）。切断中の人は残っている
        if (!room.players.some(player => !player.isCPU && !player.left)) return [];
        const states = [];
        for (let step = 0; step < definition.maxCpuSteps; step++) {
            if (definition.isOver?.(game)) break;
            if (cpu.needsStep && !cpu.needsStep(game, room)) break;
            const since = definition.mark ? definition.mark(game) : null;
            const progressBefore = cpu.progress?.(game);
            const moved = cpu.step(game, { random: this.random, now: this.now(), room });
            if (moved === false) break;
            if (cpu.progress && cpu.progress(game) === progressBefore) break; // 記録が増えなければ止める
            room.step = (room.step ?? 0) + 1;
            states.push(...this.snapshot(room, game, since, { cpu: true }));
        }
        return states;
    }

    // ===== 保存と送信 =====

    // 部屋を保存する（読み込んだときと版が違えば ConflictError）
    // 対戦が終わったことを初めて保存できたら、onMatchEnd を呼ぶ。どの対戦まで知らせたかを部屋に残すので、
    // 保存がぶつかってやり直しても、終わったあとに退出などで保存し直しても、2回は呼ばない
    async saveRoom(room) {
        const previousVersion = room.version;
        const previousReported = room.reportedMatchId;
        const justEnded = Boolean(this.onMatchEnd) && room.status === 'ended' && room.reportedMatchId !== room.matchId;
        room.version = previousVersion + 1;
        room.expiresAt = this.expiresAt(room);
        if (justEnded) room.reportedMatchId = room.matchId;
        this.markOpenListing(room);
        try {
            // 移行前のキーから読んだ部屋は、今のキーへ移す（保存先に legacy を伝える。移せたら印を外す）
            await this.store.putRoom(room, previousVersion, Math.floor(this.now() / 1000), { legacy: this.legacyRooms.has(room) });
        } catch (error) {
            room.version = previousVersion;
            room.reportedMatchId = previousReported;
            throw error;
        }
        this.legacyRooms.delete(room);
        if (justEnded) await this.reportMatchEnd(room);
    }

    // ゲームをまたいだ部屋の一覧に載せるか（ゲームごとの一覧 listPublicRooms と同じ条件：公開・ロビー・満員でない・人がつながっている）
    // 載せる部屋にだけ openList・openAt・lobbyEntry を付け、ほかは外す（保存先は部屋をそのまま保存するので、索引は疎になる）
    // lobbyEntry は一覧に出す分だけ（token などを索引に写さない）。定員はゲームの定義にしかないので、ここで書く
    markOpenListing(room) {
        const definition = this.defOf(room);
        const active = this.activePlayers(room);
        const maxPlayers = this.maxPlayersOf(definition, room);
        const open = Boolean(room.isPublic) && room.status === 'lobby' && active.length < maxPlayers
            && room.players.some(player => !player.isCPU && !player.left && player.connectionId);
        if (!open) {
            delete room.openList;
            delete room.openAt;
            delete room.lobbyEntry;
            return;
        }
        room.openList = OPEN_LIST;
        room.openAt = room.createdAt ?? this.now();
        room.lobbyEntry = { hostName: room.players[this.hostSeat(room)]?.name ?? '', players: active.length, maxPlayers };
    }

    // 知らせる側（記録）の失敗で、対戦の処理を止めない
    async reportMatchEnd(room) {
        try {
            await this.onMatchEnd({ room, game: room.game ? this.restoreGame(room) : null });
        } catch (error) {
            console.log(JSON.stringify({ event: 'match_end_failed', room: room.code, matchId: room.matchId, error: error.name, message: error.message }));
        }
    }

    // 部屋の状態（lobby）とビュー（state）に、部屋の版を付ける（保存したなら保存したあとの版）
    // 操作ごとに別の Lambda が送るので、届く順は入れ替わりうる。端末は、前に受け取ったものより古い版を捨てる
    withVersion(room, outbox) {
        return outbox.map(entry => ['lobby', 'state'].includes(entry.message?.type)
            ? { ...entry, message: { ...entry.message, version: room.version } }
            : entry);
    }

    async flush(outbox) {
        // 同じ端末へのメッセージは順番を守り、端末どうしは並べて送る
        // すべてのメッセージにサーバーの今の時刻を付ける（端末で時計のずれを直すため）
        const serverNow = this.now();
        const byConnection = new Map();
        outbox.forEach(({ connectionId, message }) => {
            if (!connectionId) return;
            if (!byConnection.has(connectionId)) byConnection.set(connectionId, []);
            byConnection.get(connectionId).push({ ...message, serverNow });
        });
        await Promise.all([...byConnection].map(async ([connectionId, messages]) => {
            for (const message of messages) {
                await this.send(connectionId, message);
            }
        }));
    }

    async send(connectionId, message) {
        try {
            await this.sendRaw(connectionId, message.serverNow ? message : { ...message, serverNow: this.now() });
        } catch (error) {
            // 切れた接続には送れなくてよい（切断の通知で片付ける）。410 なら、通知が届かなかったかもしれないので、操作のあとで片付ける
            if (error?.name === 'GoneException' || error?.$metadata?.httpStatusCode === 410) this.goneConnections.add(connectionId);
        }
    }

    // ===== メッセージ =====

    joinedMessage(room, seat) {
        const player = room.players[seat];
        return {
            connectionId: player.connectionId,
            message: { type: 'joined', roomCode: room.code, seat, token: player.token, playerId: player.id }
        };
    }

    spectatorJoinedMessage(room, spectator) {
        return {
            connectionId: spectator.connectionId,
            message: { type: 'joined', roomCode: room.code, seat: null, spectator: true, token: spectator.token, playerId: spectator.id }
        };
    }

    // 部屋の状態（参加者・接続状況・ホスト・設定）。対戦中も、参加者の状態が変わるたびに全員へ送る
    // 席番号は詰まることがあるので、受け取る人の今の席番号を添える。観戦者には seat: null・spectator: true
    lobbyMessages(room) {
        const lobby = this.lobbyState(room);
        return [
            ...room.players
                .map((player, seat) => ({ player, seat }))
                .filter(({ player }) => player.connectionId)
                .map(({ player, seat }) => ({ connectionId: player.connectionId, message: { ...lobby, seat } })),
            ...this.spectatorsOf(room)
                .filter(spectator => spectator.connectionId)
                .map(spectator => ({ connectionId: spectator.connectionId, message: { ...lobby, seat: null, spectator: true } }))
        ];
    }

    spectatorLobbyMessage(room, spectator) {
        return { connectionId: spectator.connectionId, message: { ...this.lobbyState(room), seat: null, spectator: true } };
    }

    lobbyState(room) {
        return {
            type: 'lobby',
            roomCode: room.code,
            game: room.gameName,
            ...protocolFields(this.defOf(room)),
            status: room.status,
            public: Boolean(room.isPublic),
            matchId: room.matchId,
            hostSeat: this.hostSeat(room),
            // 対戦中に切断した席を CPU に替えられるまでの猶予（ミリ秒。替えられないゲームは null）と、今替えられる席（1.23.0）
            disconnectGraceMs: Number.isFinite(this.defOf(room).disconnectGraceMs) ? this.defOf(room).disconnectGraceMs : null,
            takeoverable: this.takeoverableSeats(room),
            leaveEffect: this.leaveEffectOf(this.defOf(room), room), // 対戦中に抜けた席の扱い（'cpu'・'forfeit'・'stop'・'resign'・'lose'。1.28.0）
            rematch: this.defOf(room).rematch,
            minHumans: this.minHumansOf(this.defOf(room)), // 開始に必要な人間の数（これ未満では始められない。1.24.0）
            // 退出で決着した対戦の、出た人（負け）の席。ほかの対戦では項目を付けない（1.34.0）
            ...(room.forfeit ? { forfeit: { seat: room.forfeit.seat } } : {}),
            settings: this.defOf(room).settings?.forLobby ? this.defOf(room).settings.forLobby(room.settings) : room.settings,
            players: room.players.map((player, seat) => ({
                seat,
                id: player.id,
                name: player.name,
                isCPU: Boolean(player.isCPU),
                connected: Boolean(player.isCPU || player.connectionId),
                left: Boolean(player.left),
                ready: Boolean(player.ready),
                // 切断した時刻（サーバーの時計。つながっている・CPU・抜けた席には付かない）。端末はこれと disconnectGraceMs で、替えられる時刻を知る
                ...(!player.isCPU && !player.left && !player.connectionId && Number.isFinite(player.disconnectedAt) ? { disconnectedAt: player.disconnectedAt } : {})
            })),
            spectators: this.spectatorsOf(room).map(spectator => ({
                id: spectator.id,
                name: spectator.name,
                connected: Boolean(spectator.connectionId)
            }))
        };
    }

    // 部屋の状態が変わったときだけ、全員に送り直す
    lobbyKey(room) {
        return JSON.stringify(this.lobbyState(room));
    }

    // 部屋の状態（変わったときだけ）と、ほかのメッセージを並べる
    // ふだんは部屋の状態を先に送る。対戦が終わったときだけ、最後の操作を反映したビューを先に送る
    // （終わったことを知った端末が、勝者の決まる前のビューで「対戦後の画面」を描かないように）
    withLobby(room, before, outbox) {
        const lobby = this.lobbyMessagesIfChanged(room, before);
        const justEnded = room.status === 'ended' && JSON.parse(before).status !== 'ended';
        return justEnded ? [...outbox, ...lobby] : [...lobby, ...outbox];
    }

    lobbyMessagesIfChanged(room, before) {
        return this.lobbyKey(room) === before ? [] : this.lobbyMessages(room);
    }

    // since（このビューを作った mark。なければ null）と、since で切っている配列の名前（history）も載せる
    // 画面側（netplay-lobby.js）は、これを手がかりに、新しい分だけが届く logs・events を対戦の初めからの記録にためる
    stateMessage(room, game, seat, since, extra = {}) {
        const definition = this.defOf(room);
        const lobby = this.lobbyState(room);
        const view = definition.view(game, seat, { since, room: lobby });
        const history = this.historyOf(room, 'player', view, since, () => definition.view(game, seat, { since: null, room: lobby }));
        return {
            connectionId: room.players[seat].connectionId,
            message: { type: 'state', matchId: room.matchId, since: since ?? null, ...(history.length ? { history } : {}), view, ...this.stateFields(room), ...extra }
        };
    }

    // state に添える、進んだ回数と通信の形の番号
    stateFields(room) {
        return { ...(Number.isFinite(room.step) ? { step: room.step } : {}), ...protocolFields(this.defOf(room)) };
    }

    // ビューの logs・events のうち、since で切っているもの（since なしのビューと中身が違うもの）の名前
    // まだ決まっていない配列だけ、since が正で、since なしのビューに中身があるときに1回比べて覚える
    historyOf(room, kind, view, since, fullView) {
        const known = historyKinds.get(this.defOf(room))[kind];
        let full = null;
        for (const key of HISTORY_KEYS) {
            if (key in known || !Array.isArray(view?.[key]) || !(since > 0)) continue;
            full ??= fullView();
            if (!Array.isArray(full?.[key]) || full[key].length === 0) continue;
            known[key] = JSON.stringify(full[key]) !== JSON.stringify(view[key]);
        }
        return HISTORY_KEYS.filter(key => known[key] && Array.isArray(view?.[key]));
    }

    // 観戦者用のビュー（ゲームの定義の spectatorView。公開の情報だけ）
    spectatorStateMessage(room, game, spectator, since, extra = {}, view = null) {
        const definition = this.defOf(room);
        const lobby = this.lobbyState(room);
        const shown = view ?? definition.spectatorView(game, { since, room: lobby });
        const history = this.historyOf(room, 'spectator', shown, since, () => definition.spectatorView(game, { since: null, room: lobby }));
        return {
            connectionId: spectator.connectionId,
            message: { type: 'state', matchId: room.matchId, since: since ?? null, ...(history.length ? { history } : {}), view: shown, ...this.stateFields(room), ...extra }
        };
    }

    // 今のゲームの状態を、接続している人間それぞれのビューにして残す
    // 観戦者には、spectatorView があれば観戦者用のビューを送る（観戦者が何人いても、作るのは1回）
    snapshot(room, game, since, extra = {}) {
        const states = room.players
            .map((player, seat) => ({ player, seat }))
            .filter(({ player }) => player.connectionId)
            .map(({ seat }) => this.stateMessage(room, game, seat, since, extra));
        const watching = this.spectatorsOf(room).filter(spectator => spectator.connectionId);
        if (watching.length === 0 || !this.defOf(room).spectatorView) return states;
        const view = this.defOf(room).spectatorView(game, { since, room: this.lobbyState(room) });
        return [...states, ...watching.map(spectator => this.spectatorStateMessage(room, game, spectator, since, extra, view))];
    }

    // 接続している観戦者に同じメッセージを送る
    toSpectators(room, message) {
        return this.spectatorsOf(room)
            .filter(spectator => spectator.connectionId)
            .map(spectator => ({ connectionId: spectator.connectionId, message }));
    }

    toConnected(room, createMessage) {
        return room.players
            .map((player, seat) => ({ player, seat }))
            .filter(({ player }) => player.connectionId)
            .map(({ player, seat }) => ({ connectionId: player.connectionId, message: createMessage(player, seat) }));
    }

    // 端末が最後に受け取った版（ping の version）より部屋が新しければ、取りこぼしたものの代わりに今の lobby と state を送り直す
    // （送信が API Gateway に断られて届かなかったとき、どちらの端末も相手を待ったまま止まらないように。形は再接続と同じ）
    resyncMessages(room, seat, version) {
        if (!Number.isFinite(version) || room.version <= version) return [];
        const messages = [{ connectionId: room.players[seat].connectionId, message: { ...this.lobbyState(room), seat } }];
        if (room.status !== 'lobby' && room.game) {
            const game = this.restoreGame(room);
            messages.push(this.stateMessage(room, game, seat, this.defOf(room).joinMark ? this.defOf(room).joinMark(game) : null, { catchup: true }));
        }
        return messages;
    }

    // 観戦者の取りこぼしの立て直し（参加者の resyncMessages と同じ）
    spectatorResyncMessages(room, spectator, version) {
        if (!Number.isFinite(version) || room.version <= version) return [];
        const messages = [this.spectatorLobbyMessage(room, spectator)];
        if (room.status !== 'lobby' && room.game && this.defOf(room).spectatorView) {
            const game = this.restoreGame(room);
            messages.push(this.spectatorStateMessage(room, game, spectator, this.defOf(room).joinMark ? this.defOf(room).joinMark(game) : null, { catchup: true }));
        }
        return messages;
    }

    pong(connectionId, { clientTime }) {
        return { connectionId, message: { type: 'pong', clientTime: Number.isFinite(clientTime) ? clientTime : null } };
    }

    // ===== 補助 =====

    // 接続から部屋と席を求める。席は接続の記録に持たず、部屋の players から connectionId で探す（席が詰まってもずれない）
    // 観戦者なら seat: null と spectator（部屋の spectators の要素）を返す
    // 接続→部屋番号の対応はメモリに置き、部屋は毎回読む（中継のたびの読み込みを1回にするため）
    async loadMember(connectionId, { quiet = false, gameName = null } = {}) {
        const member = (room) => {
            if (!room) return null;
            const seat = this.seatOf(room, connectionId);
            if (seat >= 0) return { room, seat, spectator: null };
            const spectator = this.spectatorOf(room, connectionId);
            return spectator ? { room, seat: null, spectator } : null;
        };
        const cachedCode = this.connectionCache.get(connectionId);
        if (cachedCode) {
            const found = member(await this.loadRoom(cachedCode, gameName));
            if (found) return found;
            this.connectionCache.delete(connectionId);
        }
        const connection = await this.store.getConnection(connectionId);
        const found = member(connection ? await this.loadRoom(connection.roomCode, gameName) : null);
        if (!found) {
            if (quiet) return { room: null, seat: -1, spectator: null };
            throw new GameError('部屋に入っていません', 'not_member');
        }
        this.rememberConnection(connectionId, found.room.code);
        return found;
    }

    rememberConnection(connectionId, roomCode) {
        this.connectionCache.delete(connectionId);
        this.connectionCache.set(connectionId, roomCode);
        if (this.connectionCache.size > CONNECTION_CACHE_SIZE) {
            this.connectionCache.delete(this.connectionCache.keys().next().value);
        }
    }

    // 部屋を読む。期限（expiresAt）を過ぎた部屋はないものとして扱う
    // （DynamoDB の TTL は、期限を過ぎてもすぐには消さないため。部屋番号が4桁で数が少ないので、番号をふさがないようにする）
    // 今のキー（部屋番号だけ）になければ、移行前のキー（ゲームの名前付き）を gameName で探す。見つけた部屋は gameName を補い、
    // 次の保存で今のキーへ移る（legacyRooms）。移行前の部屋は TTL（2日）で自然に消えるので、この探し方は移行期間だけのもの
    // 読めたら、その部屋のゲームの定義を解決して覚える（定義が読み込めない部屋はないものとして扱う）
    async loadRoom(code, gameName = null) {
        let room = await this.store.getRoom(code);
        let legacy = false;
        if (!room && gameName && this.store.getLegacyRoom) {
            room = await this.store.getLegacyRoom(gameName, code);
            legacy = Boolean(room);
        }
        if (!room || (room.expiresAt && room.expiresAt <= Math.floor(this.now() / 1000))) return null;
        // gameName のない部屋（移行前のキーで読んだもの・項目ができる前に作られたもの）は、探しに来たゲームのものとして補う
        if (!room.gameName && gameName) room.gameName = gameName;
        const definition = await this.definitionOf(room.gameName ?? gameName);
        if (!definition) return null;
        this.roomDefs.set(room, definition);
        if (legacy) this.legacyRooms.add(room);
        return room;
    }

    seatOf(room, connectionId) {
        return room.players.findIndex(player => player.connectionId === connectionId);
    }

    // 観戦者の一覧（観戦を入れる前に作られた部屋には spectators がない）
    spectatorsOf(room) {
        return room.spectators ?? [];
    }

    spectatorOf(room, connectionId) {
        return this.spectatorsOf(room).find(spectator => spectator.connectionId === connectionId) ?? null;
    }

    // 部屋を作った人の役：退出していない最初の人間（接続中の人を優先）。席0が抜けても次の人が引き継ぐ
    hostSeat(room) {
        const candidates = room.players
            .map((player, seat) => ({ player, seat }))
            .filter(({ player }) => !player.isCPU && !player.left);
        return (candidates.find(({ player }) => player.connectionId) ?? candidates[0])?.seat ?? -1;
    }

    assertHost(room, seat) {
        if (seat !== this.hostSeat(room)) throw new GameError('部屋を作った人だけが操作できます', 'not_host');
    }

    // 対戦中に抜けた（退出・CPU に替えた）席の扱い。定義の leaveEffect が正：'cpu'（CPU が引き継ぐ）/ 'forfeit'（抜けた人の負け）/ 'stop'（引き継がずに抜ける）
    // / 'resign'（自分で出たら負け。切断した席を替えたときは CPU が引き継ぐ）
    // / 'lose'（'resign' と同じ扱いを、ゲームに知らせず部屋の側で行う。出た人の負けで対戦を終える。1.34.0）。部屋の設定で変わるゲームは、(settings) => 扱い の関数で書く
    // 宣言がなければ、onPlayerGone のある定義は 'cpu'、ない定義は 'stop'
    leaveEffectOf(definition, room) {
        const effect = typeof definition.leaveEffect === 'function' ? definition.leaveEffect(room.settings) : definition.leaveEffect;
        return effect ?? (definition.onPlayerGone ? 'cpu' : 'stop');
    }

    // この部屋に入れる人数（定義の maxPlayersFor。省略すると maxPlayers）
    maxPlayersOf(definition, room) {
        return definition.maxPlayersFor?.(room.settings) ?? definition.maxPlayers;
    }

    // 開始に必要な人間の数（定義の minHumans。省略すると 2。1人しか入れないゲームは 1）
    minHumansOf(definition) {
        return definition.minHumans ?? Math.min(2, definition.maxPlayers);
    }

    activePlayers(room) {
        return room.players.filter(player => !player.left);
    }

    removeLeftPlayers(room) {
        room.players = room.players.filter(player => !player.left);
    }

    restoreGame(room) {
        const definition = this.defOf(room);
        return definition.restore ? definition.restore(room.game, room) : room.game;
    }

    async putConnection(connectionId, room) {
        await this.store.putConnection({ connectionId, roomCode: room.code, expiresAt: this.expiresAt(room) });
        this.rememberConnection(connectionId, room.code);
    }

    newPlayer(room, name, connectionId) {
        const trimmed = cleanPlayerName(name, this.defOf(room).maxNameLength);
        return { id: this.createPlayerId(), name: trimmed || 'プレイヤー', isCPU: false, token: this.createToken(), connectionId };
    }

    newSpectator(room, name, connectionId) {
        const trimmed = cleanPlayerName(name, this.defOf(room).maxNameLength);
        return { id: this.createPlayerId(), name: trimmed || '観戦者', token: this.createToken(), connectionId };
    }

    // 参加者を見分ける番号（token と違って、ほかの人に見せてよい）
    createPlayerId() {
        return Math.floor(this.random() * 2 ** 32).toString(36);
    }

    createRoomCode() {
        return Array.from({ length: ROOM_CODE_LENGTH },
            () => CODE_ALPHABET[Math.floor(this.random() * CODE_ALPHABET.length)]).join('');
    }

    // 部屋の期限。誰も残っていない部屋は、すぐ番号を使い回せるよう短くする
    // 人間の席がすべて退出済み（つながっている観戦者もいない）→ 1分／ロビーで全員が切断中 → 10分／それ以外 → roomTtlSeconds
    expiresAt(room) {
        const full = this.defOf(room).roomTtlSeconds;
        const humans = room.players.filter(player => !player.isCPU && !player.left);
        const watching = this.spectatorsOf(room).some(spectator => spectator.connectionId);
        let ttl = full;
        if (!watching) {
            if (humans.length === 0) ttl = ABANDONED_ROOM_TTL_SECONDS;
            else if (room.status === 'lobby' && !humans.some(player => player.connectionId)) ttl = DISCONNECTED_LOBBY_TTL_SECONDS;
        }
        return Math.floor(this.now() / 1000) + Math.min(full, ttl);
    }
}

// ゲームの定義の actions・onPlayerGone・onJoin・onDeadline に渡す道具
class GameContext {
    constructor(service, room, seat, message) {
        this.service = service;
        this.room = room;
        this.seat = seat;
        this.message = message;
        this.outbox = [];
        this.ignored = false;
        this.touched = false;        // game を読んだ・変えた（フックでは、読んだら変わったものとして扱う）
        this.stateSuppressed = false;
        this.liveGame = undefined;
        // ({ game, reject, now }) => ... のように取り出しても使えるようにする
        ['now', 'random', 'isConnected', 'opponents', 'reply', 'toSeat', 'toSpectators', 'broadcast', 'reject', 'ignore', 'noState', 'endMatch']
            .forEach(name => { this[name] = this[name].bind(this); });
    }

    // 動く形のゲーム（restore したもの）。最初に読んだときに作る
    get game() {
        if (this.liveGame === undefined) this.liveGame = this.service.restoreGame(this.room);
        this.touched = true;
        return this.liveGame;
    }

    set game(game) {
        this.setGame(game);
    }

    setGame(game) {
        this.liveGame = game;
        this.touched = true;
    }

    get players() { return this.room.players; }
    get settings() { return this.room.settings; }
    get matchId() { return this.room.matchId; }
    get status() { return this.room.status; }
    now() { return this.service.now(); }
    random() { return this.service.random(); }

    isConnected(seat) {
        const player = this.room.players[seat];
        return Boolean(player && !player.left && (player.isCPU || player.connectionId));
    }

    // 自分以外の、退出していない参加者の席（2人対戦なら相手）
    opponents(seat = this.seat) {
        return this.room.players.map((player, index) => index)
            .filter(index => index !== seat && !this.room.players[index].left);
    }

    reply(message) { this.toSeat(this.seat, message); }

    toSeat(seat, message) {
        const connectionId = this.room.players[seat]?.connectionId;
        if (connectionId) this.outbox.push({ connectionId, message });
    }

    // 観戦者にも届けるなら { spectators: true }
    broadcast(message, { except = null, spectators = false } = {}) {
        this.room.players.forEach((player, seat) => {
            if (seat !== except) this.toSeat(seat, message);
        });
        if (spectators) this.toSpectators(message);
    }

    // つながっている観戦者に、ゲーム独自のメッセージを送る（中継型で、フィールドの様子を観戦者にも見せるときなど）
    toSpectators(message) {
        this.outbox.push(...this.service.toSpectators(this.room, message));
    }

    // 操作を断る：理由（画面に出す）と一緒に、今の状態を本人に返す
    reject(message = '今はその操作はできません') {
        throw new RejectError(message);
    }

    // 古い操作・届く順のずれた操作などを黙って捨てる（保存も、状態の送信もしない）
    ignore() { this.ignored = true; }

    // 保存はするが、各人のビュー（state）は送らない
    noState() { this.stateSuppressed = true; }

    // 対戦を終える（isOver を使わないゲーム用）
    endMatch() {
        this.touched = true;
        if (this.room.status === 'playing') this.room.status = 'ended';
    }
}

function withSave(outbox) {
    outbox.save = true;
    return outbox;
}

function withoutSave(outbox) {
    outbox.save = false;
    return outbox;
}
