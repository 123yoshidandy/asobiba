// lose の場面（scripts/play-shots.mjs）の、時計の早回しと入力の決まり。CPU に打たせて終局まで進められないゲームの、負けた結果の画面を撮る
// ゲームのコードには手を入れない。ページの時計を仮のものにして先へ進め、何もしないか、決まった所を押し続けて、実際の動きで終わらせる
// テストは scripts/play-shots.test.mjs

export const LOSE_LIMIT_MS = 30000;   // 1本の早回しに使う実時間の上限
export const LOSE_CHUNK_MS = 2000;    // 結果が出たかを見るまでに進める、仮の時間

// 何もしないと終わらないゲームの押し方。target の中の at（左上が 0、右下が 1）を hold ミリ秒押して離し、gap ミリ秒待つ。
// ここにないゲームは、何もせずに待つ
export const LOSE_INPUTS = {
    pinball: { target: '#table', at: [0.5, 0.4], hold: 1000, gap: 5000 },          // 長押しで打ち出して、あとは落ちるのを待つ
    'brick-breaker': { target: '#board', at: [0.5, 0.8], hold: 50, gap: 4000 },    // タップで発射。パドルは動かさない
    'bubble-shot': { target: '#board', at: [0.5, 0.4], hold: 100, gap: 1500 },     // 同じ向きに撃ち続けて、天井が下がるのを待つ
    'daruma-knock': { target: '#knock', at: [0.5, 0.5], hold: 1500, gap: 2500 },   // 調子を見ずにたたく
    'goldfish-scoop': { target: '#board', at: [0.5, 0.5], hold: 8000, gap: 1500 }, // 紙を水につけたままにする
    'light-order': { target: '#field button', at: [0.5, 0.5], hold: 50, gap: 2500 } // 同じ1枚を押し続けて、まちがえる
};

export const loseInput = (game) => LOSE_INPUTS[game] ?? null;

// 押す位置。rect は { left, top, width, height }
export const pointIn = ({ left, top, width, height }, [x, y]) => ({ x: left + width * x, y: top + height * y });

// ページを読み込む前に入れる（toString して送る。外の変数は使えない）。
// performance.now・Date.now・requestAnimationFrame・setTimeout・setInterval を仮の時計にする。
// ふだんは実時間に合わせて進み、target.__clock.advance(ms) で、その分をすぐに進める
export function fakeClock(target) {
    const STEP = 16;
    const realNow = target.performance.now.bind(target.performance);
    const realInterval = target.setInterval.bind(target);
    target.__realSetTimeout = target.setTimeout.bind(target);
    const base = target.Date.now();
    let now = 0;
    let ids = 1;
    const timers = new Map();   // id → { at, every, run }
    let frames = new Map();     // id → fn

    // コールバックの例外は、時計を止めずに、ページの例外として知らせる
    const safely = (run) => {
        try {
            run();
        } catch (error) {
            target.__realSetTimeout(() => { throw error; }, 0);
        }
    };
    const add = (fn, ms, args, repeat) => {
        const id = ids++;
        const wait = Math.max(repeat ? 1 : 0, Number(ms) || 0);
        if (typeof fn === 'function') timers.set(id, { at: now + wait, every: repeat ? wait : null, run: () => fn(...args) });
        return id;
    };

    target.performance.now = () => now;
    target.Date.now = () => base + Math.floor(now);
    target.setTimeout = (fn, ms, ...args) => add(fn, ms, args, false);
    target.setInterval = (fn, ms, ...args) => add(fn, ms, args, true);
    target.clearTimeout = target.clearInterval = (id) => { timers.delete(id); };
    target.requestAnimationFrame = (fn) => {
        const id = ids++;
        frames.set(id, fn);
        return id;
    };
    target.cancelAnimationFrame = (id) => { frames.delete(id); };

    // 1コマ分ずつ進める。時間が来たタイマーを早い順に呼び、最後に描画の予約を呼ぶ
    const advance = (ms) => {
        const end = now + ms;
        while (now < end) {
            const next = Math.min(end, now + STEP);
            for (;;) {
                let id = null;
                for (const [key, timer] of timers) if (timer.at <= next && (id === null || timer.at < timers.get(id).at)) id = key;
                if (id === null) break;
                const timer = timers.get(id);
                now = Math.max(now, timer.at);
                if (timer.every === null) timers.delete(id);
                else timer.at += timer.every;
                safely(timer.run);
            }
            now = next;
            const ready = frames;
            frames = new Map();
            for (const fn of ready.values()) safely(() => fn(now));
        }
        return now;
    };
    let last = realNow();
    realInterval(() => {
        const real = realNow();
        advance(Math.min(100, real - last));
        last = real;
    }, STEP);
    target.__clock = { advance };
}
