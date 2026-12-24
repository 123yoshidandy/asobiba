/**
 * 遊び方の図：画面と同じ部品（art.js の盤）と同じ物理（physics.js）で、小さな場面を描く
 * index.html の [data-pic] の中に描く。場面：board（点）/ flick（弾き方）/ hit（当てる）/ foul（反則）/ count（数え方）
 */
import { boardSvg } from './art.js';
import { createSim, stepSim, isMoving, judge, startPoint, aimAt, tally, MAX_STEPS } from './physics.js';

const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const pic = (svg, rows) => `<div class="pic"><div class="pic-panel">${svg}</div>${caption(rows)}</div>`;

// 席0の1打の軌道と、裁き
function trace(shot, discs = []) {
    const sim = createSim(discs, shot, 0, 99);
    const points = [[sim.shooter.x, sim.shooter.y]];
    while (sim.step < MAX_STEPS && isMoving(sim)) {
        stepSim(sim);
        if (sim.step % 4 === 0 && !sim.shooter.gone) points.push([sim.shooter.x, sim.shooter.y]);
    }
    return { points, result: judge(sim) };
}

const SCENES = {
    board: () => pic(boardSvg({ width: 190, label: '盤の点' }), ['中心の<b>穴は20点</b>', '内側から <b>15・10・5点</b>', '15点の輪の上には<b>8本の杭</b>がある']),

    flick: () => {
        const shot = { pos: 0.3, aim: 0, power: 0.4 };
        const t = trace(shot);
        const p = startPoint(0, shot.pos);
        return pic(boardSvg({ width: 190, discs: [{ seat: 0, ...p }, ...t.result.discs], paths: [{ points: t.points }], label: '弾き方' }),
            ['自分の側の<b>外の線の上</b>に円盤を置く', '指で<b>引っ張って</b>離すと、反対の向きへ飛ぶ', '長く引くほど強い']);
    },

    hit: () => {
        const discs = [{ id: 1, seat: 1, x: 90, y: -120 }];
        const shot = { pos: -0.3, aim: aimAt(0, -0.3, 90, -120), power: 0.55 };
        const t = trace(shot, discs);
        return pic(boardSvg({ width: 190, discs: [{ seat: 0, ...startPoint(0, shot.pos) }, ...discs], paths: [{ points: t.points }], marks: [discs[0]], label: '相手の円盤に当てる' }),
            ['相手の円盤が盤にあるときは、<b>必ず当てる</b>', '自分の円盤に当ててから、それが相手に当たってもよい']);
    },

    foul: () => {
        const discs = [{ id: 1, seat: 1, x: 420, y: -200 }];
        const t = trace({ pos: 0, aim: -0.25, power: 0.42 }, discs);
        return pic(boardSvg({ width: 190, discs: [{ seat: 0, ...startPoint(0, 0) }, ...discs], paths: [{ points: t.points, color: '#555' }], label: '反則の打ち方' }),
            ['当たらなければ<b>反則</b>。弾いた円盤と、動いて当たった自分の円盤は取り除く', '相手の円盤が<b>ない</b>ときは、15点の線にかかる所まで入れる']);
    },

    count: () => {
        const discs = [{ seat: 0, x: 0, y: -170 }, { seat: 0, x: 330, y: 300 }, { seat: 1, x: -308, y: 0 }];
        const [a, b] = tally(discs, [1, 0]);
        return pic(boardSvg({ width: 190, discs, label: '点の数え方' }),
            [`黒は穴の20点＋15点＋10点で<b>${a}点</b>、白は<b>${b}点</b>`, '線にかかった円盤は、<b>低いほう</b>の点', `差の<b>${a - b}点</b>だけが黒に入る`]);
    }
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}

export { SCENES };
