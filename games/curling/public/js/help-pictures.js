/**
 * 遊び方の図：画面と同じ部品（art.js の石・シート）と同じ物理（physics.js）で、小さな場面を描く
 * 曲がり方・スイープ・テイクアウトの図は、実際に物理を計算して軌道を描く。得点の例は scoreEnd で数える
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：sheet（シート）/ aim（向きと強さ）/ curl（カール）/ sweep（スイープ）/ takeout（はじき出し）/ score（得点）/ out（除外）/ order（順番）
 */

import { sheetSvg, stoneIcon } from './art.js';
import {
    createSim, stepSim, isMoving, settle, sweepAt, resting, runThrow, scoreEnd, MAX_STEPS,
    START_X, START_Y, TEE_X, TEE_Y, HOG_Y, BACK_Y, SHEET_W, STONES_PER_TEAM
} from './physics.js';

const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const labeled = (svg, note) => `<div class="pic-labeled">${svg}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;

// 1投の軌道（石の中心の通った点）と、止まった位置を、実際の物理で計算する
function trace(shot, stones = [], seat = 0) {
    const sim = createSim(stones, shot, seat, 99);
    const points = [[sim.thrown.x, sim.thrown.y]];
    const cursor = { i: 0 };
    while (sim.step < MAX_STEPS && isMoving(sim)) {
        stepSim(sim, sweepAt(shot.sweeps, sim.step, cursor));
        if (sim.step % 8 === 0) points.push([sim.thrown.x, sim.thrown.y]);
    }
    settle(sim);
    points.push([sim.thrown.x, sim.thrown.y]);
    return { points, end: { x: sim.thrown.x, y: sim.thrown.y }, after: resting(sim) };
}

const view = { x0: 0, x1: SHEET_W, y0: START_Y - 0.8, y1: BACK_Y + 0.5 };

const SCENES = {
    // シート：投げる位置・ホッグライン・ハウス・バックライン
    sheet: () => `<div class="pic">${panel(labeled(sheetSvg({
        ...view, px: 78,
        stones: [{ seat: 0, x: START_X, y: START_Y }],
        labels: [{ x: 0.1, y: HOG_Y + 0.25, text: 'ホッグ', color: '#9a2a27' }, { x: 0.1, y: BACK_Y - 0.25, text: 'バック' }, { x: 0.1, y: START_Y + 0.45, text: '投げる位置' }]
    })))}${caption([
        '手前から奥の<b>ハウス</b>（円）へ、石をすべらせる',
        '円の中心（ボタン）に近い石が得点になる',
        '手前の赤い線が<b>ホッグライン</b>'
    ])}</div>`,

    // 向きと強さ：画面をドラッグ。引いた向きと反対へ飛ぶ
    aim: () => `<div class="pic">${panel(labeled(sheetSvg({
        ...view, px: 78,
        stones: [{ seat: 0, x: START_X, y: START_Y }],
        paths: [
            { points: [[START_X, START_Y], [START_X - 1.4, TEE_Y]], dashed: true, arrow: true },
            { points: [[START_X, START_Y], [START_X, TEE_Y]], dashed: true, arrow: true },
            { points: [[START_X, START_Y], [START_X + 1.4, TEE_Y]], dashed: true, arrow: true }
        ]
    }), '向き'))}${caption([
        '画面を<b>ドラッグ</b>して決める（スリングショットのように、引いた向きと反対へ飛ぶ）',
        '<b>横</b>にずらすと向き、<b>長く</b>引くほど強い',
        '「投げる」で石が出る'
    ])}</div>`,

    // カール：インターンは右へ、アウトターンは左へ曲がる（物理を計算した軌道）
    curl: () => {
        const draw = (curl) => {
            const t = trace({ aim: 0, power: 0.5, curl, sweeps: [] });
            return sheetSvg({ ...view, px: 70, stones: [{ seat: 0, x: t.end.x, y: t.end.y }], paths: [{ points: t.points, dashed: true }] });
        };
        return `<div class="pic">${panel(labeled(draw('in'), 'インターン（右へ）') + labeled(draw('out'), 'アウトターン（左へ）'))}${caption([
            '石は、まっすぐではなく<b>横に曲がり</b>ながら進む',
            '「インターン」は右へ、「アウトターン」は左へ曲がる',
            '同じ向きでも、曲がる先が変わる'
        ])}</div>`;
    },

    // スイープ：投げたあとに掃くと、氷の摩擦が減って遠くへ行き、曲がりも小さくなる
    sweep: () => {
        const plain = trace({ aim: 0, power: 0.46, curl: 'in', sweeps: [] });
        const swept = trace({ aim: 0, power: 0.46, curl: 'in', sweeps: [[100, 360]] });
        const draw = (t, color) => sheetSvg({ ...view, px: 70, stones: [{ seat: 0, x: t.end.x, y: t.end.y }], paths: [{ points: t.points, dashed: true, color }] });
        return `<div class="pic">${panel(labeled(draw(plain, '#28507a'), '掃かない') + labeled(draw(swept, '#2a8a5a'), '掃く'))}${caption([
            '石が動いている間、<b>「スイープ」を押し続ける</b>',
            '摩擦が減って<b>遠くまで</b>すべり、<b>曲がりも小さく</b>なる',
            '掃けるのは、1投でおよそ3秒ぶんまで'
        ])}</div>`;
    },

    // はじき出し（テイクアウト）：当てた石が動く（物理を計算した結果）
    takeout: () => {
        // 通り道の上に、相手の石を置く
        const path = trace({ aim: 0, power: 0.72, curl: 'in', sweeps: [] });
        const hit = path.points.find(([, y]) => y >= TEE_Y - 0.6) ?? path.points.at(-1);
        const rival = { id: 1, seat: 1, x: hit[0], y: TEE_Y - 0.3 };
        const after = runThrow([rival], { aim: 0, power: 0.72, curl: 'in', sweeps: [] }, 0, 2).stones;
        return `<div class="pic">${panel(
            labeled(sheetSvg({ ...view, px: 66, stones: [{ seat: 1, x: rival.x, y: rival.y }, { seat: 0, x: START_X, y: START_Y }], paths: [{ points: path.points.slice(0, 12), dashed: true, arrow: true }] }), '投げる前')
            + labeled(sheetSvg({ ...view, px: 66, stones: after.map(s => ({ seat: s.seat, x: s.x, y: s.y })) }), '当たったあと'))}${caption([
            '強く投げて相手の石に当てると、<b>はじき出せる</b>',
            '石どうしは、ぶつかると押し合って動く',
            '当てた石は、勢いが残れば前へ進む'
        ])}</div>`;
    },

    // 得点：ボタンに近い石が、相手のいちばん近い石より近い数だけ
    score: () => {
        const stones = [
            { id: 1, seat: 0, x: TEE_X + 0.2, y: TEE_Y + 0.1 }, { id: 2, seat: 0, x: TEE_X - 0.9, y: TEE_Y - 0.6 },
            { id: 3, seat: 1, x: TEE_X + 0.8, y: TEE_Y + 0.7 }, { id: 4, seat: 0, x: TEE_X - 1.3, y: TEE_Y + 1.1 },
            { id: 5, seat: 1, x: TEE_X + 1.5, y: TEE_Y - 0.5 }
        ];
        const sc = scoreEnd(stones);
        return `<div class="pic">${panel(labeled(sheetSvg({
            x0: 0.2, x1: SHEET_W - 0.2, y0: TEE_Y - 2.3, y1: TEE_Y + 2.3, px: 120,
            stones: stones.map(s => ({ seat: s.seat, x: s.x, y: s.y, ring: sc.ids.includes(s.id) }))
        }), `金の輪：得点の石（${sc.points}個）`))}${caption([
            '<b>ボタンにいちばん近い石</b>のチームが得点',
            '点は、<b>相手のいちばん近い石より近い</b>自分の石の数',
            `この例は、${sc.seat === 0 ? '赤' : '黄'}が<b>${sc.points}点</b>`,
            'ハウスの外の石は数えない'
        ])}</div>`;
    },

    // 除外：ホッグラインに届かない・バックラインを越える・サイドラインに触れる
    out: () => {
        const small = (stones, extra = {}) => sheetSvg({ x0: 0, x1: SHEET_W, y0: HOG_Y - 1.2, y1: BACK_Y + 1.2, px: 54, stones, ...extra });
        return `<div class="pic">${panel(
            labeled(small([{ seat: 0, x: TEE_X, y: HOG_Y - 0.45, dashed: true }]), '✕ 届かない')
            + labeled(small([{ seat: 0, x: TEE_X, y: BACK_Y + 0.7, dashed: true }]), '✕ 奥へ出る')
            + labeled(small([{ seat: 0, x: 0.1, y: TEE_Y - 3, dashed: true }]), '✕ 横へ出る'))}${caption([
            '<b>ホッグライン</b>を全部越えられない石は除外',
            '<b>バックライン</b>を全部越えた石も除外',
            '<b>サイドライン</b>に触れた石も除外'
        ])}</div>`;
    },

    // 順番：先攻と後攻が交互に1個ずつ。後攻の最後の1投がハンマー
    order: () => {
        const row = (first) => Array.from({ length: STONES_PER_TEAM * 2 }, (_, i) => {
            const seat = i % 2 === 0 ? first : 1 - first;
            return `<span class="order-cell">${stoneIcon(seat, 22)}<b>${i + 1}</b></span>`;
        }).join('');
        return `<div class="pic">${panel(`<div class="order-row">${row(0)}</div>`)}${caption([
            `1チーム${STONES_PER_TEAM}個を、交互に1個ずつ投げる（8投で1エンド）`,
            '最後の1投（<b>ハンマー</b>）は、後攻の特権',
            '次のエンドは、<b>得点した側が先に</b>投げる（得点なしなら同じ順）'
        ])}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}

export { SCENES };
