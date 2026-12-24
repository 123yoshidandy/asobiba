import { describe, it, expect, vi } from 'vitest';
import {
    COLS, COUNTDOWN_FRAMES, FOODS_PER_LEVEL, FOOD_POINTS, GOLD_FRAMES, MAX_QUEUE, MAX_ROCKS, MIN_LENGTH, ROCKS_PER_LEVEL, ROWS, SHRINK_AMOUNT,
    SPEEDS, START_ROCKS, TOP_SPEED_LEVEL, restartLoses, applyCommand, createGame, currentInterval, foodAt, levelOf, normalizeMode, normalizeSpeed, rockAt, snakeAt, step, stepInterval, summary
} from '../public/js/game.js';
import { line, planDirection, quickGame, walk } from './helpers.js';

const run = (game, frames) => { for (let i = 0; i < frames; i++) step(game); };
const head = (game) => game.snake[0];

describe('はじめの状態', () => {
    it('ヘビは長さ 3 で右向き。エサがちょうど 1 つあり、ヘビの上にはない', () => {
        const game = createGame(1, 'classic', 'normal');
        expect(game.snake).toHaveLength(3);
        expect(game.dir).toBe('right');
        expect(game.foods).toHaveLength(1);
        expect(game.foods[0].kind).toBe('apple');
        expect(snakeAt(game, game.foods[0].x, game.foods[0].y)).toBe(false);
        expect(game.phase).toBe('countdown');
        expect(game.countdown).toBe(COUNTDOWN_FRAMES);
    });

    it('はじめの待ちのあいだは進まず、待ちが終わると遊びが始まる', () => {
        const game = createGame(1, 'classic', 'normal');
        const before = JSON.stringify(game.snake);
        run(game, COUNTDOWN_FRAMES - 1);
        expect(game.phase).toBe('countdown');
        expect(JSON.stringify(game.snake)).toBe(before);
        step(game);
        expect(game.phase).toBe('play');
        expect(game.t).toBe(0);
    });

    it('モード・速さの名前は、知らない値なら既定に直る', () => {
        expect(normalizeMode('x')).toBe('classic');
        expect(normalizeMode('warp')).toBe('warp');
        expect(normalizeSpeed('x')).toBe('normal');
        expect(normalizeSpeed('hard')).toBe('hard');
    });
});

describe('進み方と速さ', () => {
    it('決まった間隔（フレーム）ごとに 1 マスずつ進む', () => {
        const game = quickGame('classic', 'normal', { snake: line(5, 10, 3), food: { x: 0, y: 0 } });
        const interval = currentInterval(game);
        expect(interval).toBe(SPEEDS.normal.start);
        run(game, interval - 1);
        expect(head(game).x).toBe(5);
        step(game);
        expect(head(game).x).toBe(6);
        expect(game.snake).toHaveLength(3);
        run(game, interval);
        expect(head(game).x).toBe(7);
    });

    it('レベルが上がるごとに一段ずつ速くなり、レベル 9 で速さごとの下限に着いて止まる。むずかしいほど速い', () => {
        for (const speed of ['easy', 'normal', 'hard']) {
            let previous = Infinity;
            for (let eaten = 0; eaten < 60; eaten++) {
                const interval = stepInterval(speed, eaten);
                expect(interval).toBeLessThanOrEqual(previous);
                previous = interval;
            }
            expect(stepInterval(speed, 0)).toBe(SPEEDS[speed].start);
            expect(stepInterval(speed, 1000)).toBe(SPEEDS[speed].min);
            expect(stepInterval(speed, FOODS_PER_LEVEL - 1)).toBe(SPEEDS[speed].start);
            expect(stepInterval(speed, FOODS_PER_LEVEL)).toBeLessThan(SPEEDS[speed].start);
            const top = FOODS_PER_LEVEL * (TOP_SPEED_LEVEL - 1);
            expect(stepInterval(speed, top - 1)).toBeGreaterThan(SPEEDS[speed].min);
            expect(stepInterval(speed, top)).toBe(SPEEDS[speed].min);
        }
        expect(stepInterval('easy', 0)).toBeGreaterThan(stepInterval('normal', 0));
        expect(stepInterval('normal', 0)).toBeGreaterThan(stepInterval('hard', 0));
        expect(stepInterval('easy', 1000)).toBeGreaterThan(stepInterval('hard', 1000));
    });

    it('レベルは、エサを FOODS_PER_LEVEL 個食べるごとに 1 上がる', () => {
        expect(levelOf(0)).toBe(1);
        expect(levelOf(FOODS_PER_LEVEL - 1)).toBe(1);
        expect(levelOf(FOODS_PER_LEVEL)).toBe(2);
        expect(levelOf(FOODS_PER_LEVEL * 3)).toBe(4);
    });
});

describe('向きの変更（入力キュー）', () => {
    it('向きは、次に進むときに反映される', () => {
        const game = quickGame('classic', 'normal', { snake: line(5, 10, 3), food: { x: 0, y: 0 } });
        expect(applyCommand(game, { type: 'turn', dir: 'up' })).toBe(true);
        expect(game.dir).toBe('right');
        walk(game, 1);
        expect(game.dir).toBe('up');
        expect(head(game)).toEqual({ x: 5, y: 9 });
    });

    it('すぐ引き返す向き（逆向き）と、同じ向きは受け付けない', () => {
        const game = quickGame('classic', 'normal', { snake: line(5, 10, 3), food: { x: 0, y: 0 } });
        expect(applyCommand(game, { type: 'turn', dir: 'left' })).toBe(false);
        expect(applyCommand(game, { type: 'turn', dir: 'right' })).toBe(false);
        expect(game.queue).toEqual([]);
        walk(game, 3);
        expect(game.phase).toBe('play');
        expect(head(game).x).toBe(8);
    });

    it('1 マス進むあいだに 2 回向きを変えても、順に 1 つずつ反映される（上 → 左 の 2 回で引き返さない）', () => {
        const game = quickGame('classic', 'normal', { snake: line(8, 10, 5), food: { x: 0, y: 0 } });
        expect(applyCommand(game, { type: 'turn', dir: 'up' })).toBe(true);
        expect(applyCommand(game, { type: 'turn', dir: 'left' })).toBe(true);   // 上の次なので、受け付ける
        expect(game.queue).toEqual(['up', 'left']);
        walk(game, 1);
        expect(game.dir).toBe('up');
        expect(head(game)).toEqual({ x: 8, y: 9 });
        walk(game, 1);
        expect(game.dir).toBe('left');
        expect(head(game)).toEqual({ x: 7, y: 9 });
        expect(game.phase).toBe('play');
    });

    it('キューの最後の向きに対して、逆向きは受け付けない（上のあとの下）', () => {
        const game = quickGame('classic', 'normal', { snake: line(8, 10, 3), food: { x: 0, y: 0 } });
        expect(applyCommand(game, { type: 'turn', dir: 'up' })).toBe(true);
        expect(applyCommand(game, { type: 'turn', dir: 'down' })).toBe(false);
        expect(applyCommand(game, { type: 'turn', dir: 'up' })).toBe(false);
        expect(game.queue).toEqual(['up']);
    });

    it(`先に入れておけるのは ${MAX_QUEUE} つまで`, () => {
        const game = quickGame('classic', 'normal', { snake: line(8, 10, 3), food: { x: 0, y: 0 } });
        const dirs = ['up', 'left', 'down', 'right', 'up'];
        const results = dirs.map(dir => applyCommand(game, { type: 'turn', dir }));
        expect(results).toEqual([true, true, true, false, false]);
        expect(game.queue).toHaveLength(MAX_QUEUE);
    });

    it('知らない向きは受け付けない。待ちのあいだ・終わったあとは記録しない', () => {
        const game = createGame(1, 'classic', 'normal');
        expect(applyCommand(game, { type: 'turn', dir: 'up' })).toBe(false);
        expect(game.log).toHaveLength(0);
        const play = quickGame('classic', 'normal', { snake: line(8, 10, 3), food: { x: 0, y: 0 } });
        expect(applyCommand(play, { type: 'turn', dir: 'diagonal' })).toBe(false);
        expect(applyCommand(play, { type: 'jump' })).toBe(false);
    });
});

describe('エサ・成長・得点', () => {
    it('ふつうのエサを食べると、体が 1 つ伸びて 10 点。次のエサが別の場所に出る', () => {
        const game = quickGame('classic', 'normal', { snake: line(5, 10, 3), food: { x: 7, y: 10 } });
        walk(game, 2);
        expect(head(game)).toEqual({ x: 7, y: 10 });
        expect(game.snake).toHaveLength(4);
        expect(game.score).toBe(FOOD_POINTS.apple);
        expect(game.eaten).toBe(1);
        expect(game.apples).toBe(1);
        const apples = game.foods.filter(f => f.kind === 'apple');
        expect(apples).toHaveLength(1);
        expect(snakeAt(game, apples[0].x, apples[0].y)).toBe(false);
        expect(`${apples[0].x},${apples[0].y}`).not.toBe('7,10');
        // しっぽは、伸びたぶんだけ残った
        expect(game.snake[3]).toEqual({ x: 4, y: 10 });
    });

    it('食べずに進むときは、長さが変わらない', () => {
        const game = quickGame('classic', 'normal', { snake: line(5, 10, 4), food: { x: 0, y: 0 } });
        walk(game, 5);
        expect(game.snake).toHaveLength(4);
        expect(game.score).toBe(0);
    });

    it('点にはレベルをかける', () => {
        const game = quickGame('classic', 'normal', { snake: line(5, 10, 3), food: { x: 6, y: 10 } });
        game.eaten = FOODS_PER_LEVEL;   // レベル 2 の状態にする
        game.level = levelOf(game.eaten);
        walk(game, 1);
        expect(game.score).toBe(FOOD_POINTS.apple * 2);
    });

    it('エサを食べた数でレベルが上がる（できごとが出る）', () => {
        const game = quickGame('classic', 'normal', { snake: line(5, 10, 3), food: { x: 6, y: 10 } });
        const levels = [];
        game.emit = (event) => { if (event.type === 'level') levels.push(event.level); };
        game.eaten = FOODS_PER_LEVEL - 1;
        walk(game, 1);
        expect(game.level).toBe(2);
        expect(levels).toEqual([2]);
    });

    it('金のエサ：高い点で、体が 2 つ伸びる。時間が来ると消える', () => {
        const game = quickGame('warp', 'easy', { snake: line(5, 10, 3), food: { x: 0, y: 0 } });
        game.foods.push({ kind: 'gold', x: 6, y: 10, ttl: GOLD_FRAMES });
        walk(game, 1);
        expect(game.score).toBe(FOOD_POINTS.gold);
        expect(game.golds).toBe(1);
        expect(game.snake).toHaveLength(3 + 1);   // 食べた 1 歩で、伸び 2 のうち 1 つぶん
        walk(game, 1);
        expect(game.snake).toHaveLength(3 + 2);
        walk(game, 1);
        expect(game.snake).toHaveLength(3 + 2);

        const expire = quickGame('warp', 'easy', { snake: line(5, 10, 3), food: { x: 0, y: 0 } });
        const events = [];
        expire.emit = (event) => { if (event.type === 'expire') events.push(event.kind); };
        expire.foods.push({ kind: 'gold', x: 12, y: 3, ttl: GOLD_FRAMES });
        run(expire, GOLD_FRAMES - 1);
        expect(expire.foods.some(f => f.kind === 'gold')).toBe(true);
        step(expire);
        expect(expire.foods.some(f => f.kind === 'gold')).toBe(false);
        expect(events).toEqual(['gold']);
    });

    it(`短くなる実：体が ${SHRINK_AMOUNT} つ減り、${MIN_LENGTH} より短くならない`, () => {
        const game = quickGame('warp', 'normal', { snake: line(10, 10, 9), food: { x: 0, y: 0 } });
        game.foods.push({ kind: 'shrink', x: 11, y: 10, ttl: 400 });
        walk(game, 1);
        expect(game.snake).toHaveLength(9 - SHRINK_AMOUNT);
        expect(game.score).toBe(FOOD_POINTS.shrink);
        expect(game.shrinks).toBe(1);

        const small = quickGame('warp', 'normal', { snake: line(10, 10, 4), food: { x: 0, y: 0 } });
        small.foods.push({ kind: 'shrink', x: 11, y: 10, ttl: 400 });
        walk(small, 1);
        expect(small.snake).toHaveLength(MIN_LENGTH);
    });

    it('特別なエサは、同時に 1 つだけ。ふつうのエサは、いつも 1 つある（ボットで長く遊んで確かめる）', () => {
        let sawGold = false;
        let sawShrink = false;
        for (const seed of [1, 2, 3, 4]) {
            const game = createGame(seed, 'warp', 'easy', { countdown: 0 });
            game.emit = (event) => { if (event.type === 'special') { if (event.kind === 'gold') sawGold = true; else sawShrink = true; } };
            for (let i = 0; i < 60 * 600 && game.phase === 'play'; i++) {
                if (!game.queue.length) {
                    const dir = planDirection(game);
                    if (dir && dir !== game.dir) applyCommand(game, { type: 'turn', dir });
                }
                step(game);
                if (game.phase !== 'play') break;
                expect(game.foods.filter(f => f.kind === 'apple')).toHaveLength(1);
                expect(game.foods.filter(f => f.kind !== 'apple').length).toBeLessThanOrEqual(1);
            }
        }
        expect(sawGold).toBe(true);
        expect(sawShrink).toBe(true);
    });
});

describe('ぶつかる・ワープ', () => {
    it('クラシック：壁にぶつかると終わる', () => {
        const game = quickGame('classic', 'normal', { snake: line(COLS - 2, 10, 3), food: { x: 0, y: 0 } });
        walk(game, 5);
        expect(game.phase).toBe('over');
        expect(game.reason).toBe('wall');
        expect(head(game).x).toBe(COLS - 1);   // 壁の手前で止まる
        expect(game.crash).toEqual({ x: COLS, y: 10 });
        expect(applyCommand(game, { type: 'turn', dir: 'up' })).toBe(false);
    });

    it('ワープ：右の端を出ると左の端から出てくる（上下も）', () => {
        const game = quickGame('warp', 'normal', { snake: line(COLS - 1, 10, 3), food: { x: 5, y: 5 } });
        walk(game, 1);
        expect(head(game)).toEqual({ x: 0, y: 10 });
        expect(game.snake[1]).toEqual({ x: COLS - 1, y: 10 });
        expect(game.phase).toBe('play');

        const up = quickGame('warp', 'normal', { snake: [{ x: 3, y: 0 }, { x: 3, y: 1 }, { x: 3, y: 2 }], dir: 'up', food: { x: 9, y: 9 } });
        walk(up, 1);
        expect(head(up)).toEqual({ x: 3, y: ROWS - 1 });
        const left = quickGame('warp', 'normal', { snake: [{ x: 0, y: 4 }, { x: 1, y: 4 }, { x: 2, y: 4 }], dir: 'left', food: { x: 9, y: 9 } });
        walk(left, 1);
        expect(head(left)).toEqual({ x: COLS - 1, y: 4 });
        const down = quickGame('warp', 'normal', { snake: [{ x: 3, y: ROWS - 1 }, { x: 3, y: ROWS - 2 }, { x: 3, y: ROWS - 3 }], dir: 'down', food: { x: 9, y: 9 } });
        walk(down, 1);
        expect(head(down)).toEqual({ x: 3, y: 0 });
    });

    it('ワープでも、自分の体にはぶつかる', () => {
        // 頭が右へ出て、反対側の端にある自分のしっぽ以外の体にぶつかる
        const snake = [{ x: COLS - 1, y: 5 }, { x: COLS - 1, y: 6 }, { x: 0, y: 6 }, { x: 0, y: 5 }, { x: 1, y: 5 }];
        const game = quickGame('warp', 'normal', { snake, dir: 'right', food: { x: 9, y: 9 } });
        walk(game, 1);
        expect(game.phase).toBe('over');
        expect(game.reason).toBe('self');
    });

    it('自分の体にぶつかると終わる', () => {
        // 長さ 5 で、右 → 下 → 左 → 上 と曲がると、自分の体にぶつかる
        const game = quickGame('classic', 'normal', { snake: line(6, 10, 5), food: { x: 0, y: 0 } });
        applyCommand(game, { type: 'turn', dir: 'down' });
        applyCommand(game, { type: 'turn', dir: 'left' });
        applyCommand(game, { type: 'turn', dir: 'up' });
        walk(game, 4);
        expect(game.phase).toBe('over');
        expect(game.reason).toBe('self');
    });

    it('しっぽの場所へは、伸びないときなら進める（しっぽが先に空くため）', () => {
        // 4 マスで四角く囲んだ形：頭が、しっぽの場所へ入る
        const snake = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 6, y: 6 }, { x: 6, y: 5 }];
        const game = quickGame('classic', 'normal', { snake, dir: 'up', food: { x: 0, y: 0 } });
        applyCommand(game, { type: 'turn', dir: 'right' });
        walk(game, 1);
        expect(game.phase).toBe('play');
        expect(head(game)).toEqual({ x: 6, y: 5 });
    });

    it('伸びるときは、しっぽの場所へは進めない（しっぽが空かないため）', () => {
        const snake = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 6, y: 6 }, { x: 6, y: 5 }];
        const game = quickGame('classic', 'normal', { snake, dir: 'up', food: { x: 0, y: 0 } });
        game.grow = 1;
        applyCommand(game, { type: 'turn', dir: 'right' });
        walk(game, 1);
        expect(game.phase).toBe('over');
        expect(game.reason).toBe('self');
    });

    it('盤がヘビでいっぱいになると、終わる（done）', () => {
        // 蛇行して並べ、最後の 1 マスにエサを置く
        const cells = [];
        for (let y = 0; y < ROWS; y++) {
            const xs = [...Array(COLS).keys()];
            if (y % 2) xs.reverse();
            for (const x of xs) cells.push({ x, y });
        }
        const snake = cells.slice(0, cells.length - 1).reverse();   // 頭が最後から 2 番目
        const apple = cells[cells.length - 1];
        const game = quickGame('classic', 'normal', { snake, dir: 'left', food: apple });
        walk(game, 1);
        expect(game.phase).toBe('done');
        expect(game.reason).toBe('full');
        expect(game.snake).toHaveLength(COLS * ROWS);
        expect(summary(game).full).toBe(true);
    });
});

describe('障害物モード', () => {
    it('はじめに岩がある。岩は、ヘビ・エサの上にない', () => {
        const game = createGame(3, 'rocks', 'normal');
        expect(game.rocks).toHaveLength(START_ROCKS);
        for (const rock of game.rocks) {
            expect(snakeAt(game, rock.x, rock.y)).toBe(false);
            expect(foodAt(game, rock.x, rock.y)).toBeNull();
        }
        expect(createGame(3, 'classic', 'normal').rocks).toHaveLength(0);
        expect(createGame(3, 'warp', 'normal').rocks).toHaveLength(0);
    });

    it('岩は、ヘビのすぐ近くと進む先の一直線には置かれない（どのシードでも）', () => {
        for (let seed = 1; seed <= 40; seed++) {
            const game = createGame(seed, 'rocks', 'normal');
            const h = head(game);
            for (const rock of game.rocks) {
                expect(Math.abs(rock.x - h.x) + Math.abs(rock.y - h.y)).toBeGreaterThanOrEqual(5);
                expect(rock.y === h.y && rock.x > h.x && rock.x - h.x <= 8).toBe(false);
            }
        }
    });

    it('岩は、おたがいに隣り合わない（斜めも）', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = createGame(seed, 'rocks', 'normal');
            for (const a of game.rocks) for (const b of game.rocks) if (a !== b) expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThan(1);
        }
    });

    it(`レベルが上がるごとに、岩が ${ROCKS_PER_LEVEL} つ増える`, () => {
        const game = quickGame('rocks', 'normal', { seed: 5, snake: line(2, 10, 3), food: { x: 3, y: 10 } });
        const before = game.rocks.length;
        expect(before).toBe(START_ROCKS);
        const added = [];
        game.emit = (event) => { if (event.type === 'rocks') added.push(event.added); };
        game.eaten = FOODS_PER_LEVEL - 1;
        walk(game, 1);
        expect(game.level).toBe(2);
        expect(game.rocks).toHaveLength(before + ROCKS_PER_LEVEL);
        expect(added).toEqual([ROCKS_PER_LEVEL]);
        for (const rock of game.rocks) {
            expect(snakeAt(game, rock.x, rock.y)).toBe(false);
            expect(foodAt(game, rock.x, rock.y)).toBeNull();
        }
    });

    it('クラシックとワープでは、レベルが上がっても岩は出ない', () => {
        const game = quickGame('warp', 'normal', { snake: line(2, 10, 3), food: { x: 3, y: 10 } });
        game.eaten = FOODS_PER_LEVEL - 1;
        walk(game, 1);
        expect(game.level).toBe(2);
        expect(game.rocks).toHaveLength(0);
    });

    it(`岩は ${MAX_ROCKS} より増えない`, () => {
        const rocks = [];
        for (const y of [0, 3, 6, 15, 18]) for (let x = 0; x < COLS; x += 3) rocks.push({ x, y });
        const game = quickGame('rocks', 'normal', { seed: 2, snake: line(2, 10, 3), food: { x: 3, y: 10 }, rocks: rocks.slice(0, MAX_ROCKS - 1) });
        game.eaten = FOODS_PER_LEVEL - 1;
        walk(game, 1);
        expect(game.level).toBe(2);
        expect(game.rocks).toHaveLength(MAX_ROCKS);   // 2 つ増えるところが、上限で 1 つだけ
        game.eaten = FOODS_PER_LEVEL * 2 - 1;
        game.foods = [{ kind: 'apple', x: head(game).x + 1, y: head(game).y, ttl: null }];
        walk(game, 1);
        expect(game.level).toBe(3);
        expect(game.rocks).toHaveLength(MAX_ROCKS);
    });

    it('岩にぶつかると終わる。岩の上にはエサが出ない', () => {
        const game = quickGame('rocks', 'normal', { snake: line(4, 10, 3), rocks: [{ x: 7, y: 10 }], food: { x: 0, y: 0 } });
        walk(game, 5);
        expect(game.phase).toBe('over');
        expect(game.reason).toBe('rock');
        expect(game.crash).toEqual({ x: 7, y: 10 });
        expect(head(game).x).toBe(6);
        expect(rockAt(game, 7, 10)).toBe(true);
    });

    it('岩を置いても、エサは岩の上に出ない（長く遊んだボットで確かめる）', () => {
        const game = quickGame('rocks', 'easy', { seed: 21 });
        for (let i = 0; i < 20000 && game.phase === 'play'; i++) {
            for (const food of game.foods) expect(rockAt(game, food.x, food.y)).toBe(false);
            step(game);
        }
    });
});

describe('乱数は、シード付きの 1 本だけ', () => {
    it('Math.random を使わない（エサ・岩の場所は、シードから決まる）', () => {
        const spy = vi.spyOn(Math, 'random');
        try {
            const game = createGame(12, 'rocks', 'hard', { countdown: 0 });
            game.foods.push({ kind: 'gold', x: 12, y: 3, ttl: 100 });
            run(game, 3000);
            expect(spy).not.toHaveBeenCalled();
        } finally {
            spy.mockRestore();
        }
    });

    it('同じシードなら同じエサ・岩、違うシードなら違う', () => {
        const place = (seed) => { const g = createGame(seed, 'rocks', 'normal'); return JSON.stringify([g.foods, g.rocks]); };
        expect(place(4)).toBe(place(4));
        expect(place(4)).not.toBe(place(5));
    });
});

describe('結果', () => {
    it('summary は、得点・長さ・食べた数・時間・理由を返す', () => {
        const game = quickGame('classic', 'hard', { snake: line(5, 10, 3), food: { x: 6, y: 10 } });
        walk(game, 1);
        game.foods = [{ kind: 'apple', x: 0, y: 0, ttl: null }];   // 次のエサは、進む先に出ないようにする
        walk(game, 20);
        const result = summary(game);
        expect(result.mode).toBe('classic');
        expect(result.speed).toBe('hard');
        expect(result.score).toBe(FOOD_POINTS.apple);
        expect(result.eaten).toBe(1);
        expect(result.maxLength).toBe(4);
        expect(result.reason).toBe('wall');
        expect(result.frames).toBe(game.t);
    });
});

describe('最初からの確かめ', () => {
    it('始まって終わっていないゲームだけ、確かめる', () => {
        expect(restartLoses(null)).toBe(false);
        expect(restartLoses({ phase: 'countdown' })).toBe(false);
        expect(restartLoses({ phase: 'play' })).toBe(true);
        expect(restartLoses({ phase: 'over' })).toBe(false);
    });
});
