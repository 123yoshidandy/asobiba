/** 戦場を Canvas に描く（世界の座標は横 0〜1000、高さは上が正） */
import { COL, WIDTH, heightAt, cosDeg, sinDeg } from './ballistics.js';

export const COLORS = ['#ff6b5e', '#4aa8ff', '#ffd23f', '#6fdc8c'];
const VIEW_HEIGHT = 640;

export function makeLayout(w, h) {
    const scale = Math.min(w / WIDTH, h / VIEW_HEIGHT);
    const left = (w - WIDTH * scale) / 2;
    const bottom = h - Math.max(0, (h - VIEW_HEIGHT * scale) / 2);
    return {
        w, h, scale,
        x: (x) => left + x * scale,
        y: (y) => bottom - y * scale,
        world: (px, py) => ({ x: (px - left) / scale, y: (bottom - py) / scale })
    };
}

/** scene: { heights, tanks, active, aim: { angle, power } | null, shell, trail, blast: { x, y, r } | null, names } */
export function drawScene(ctx, L, scene) {
    ctx.clearRect(0, 0, L.w, L.h);
    const x0 = L.x(0);
    const x1 = L.x(WIDTH);
    const sky = ctx.createLinearGradient(0, L.y(VIEW_HEIGHT), 0, L.y(0));
    sky.addColorStop(0, '#1d3b66');
    sky.addColorStop(1, '#9bc7e8');
    ctx.fillStyle = sky;
    ctx.fillRect(x0, L.y(VIEW_HEIGHT), x1 - x0, L.y(0) - L.y(VIEW_HEIGHT));

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, L.y(VIEW_HEIGHT), x1 - x0, L.y(0) - L.y(VIEW_HEIGHT));
    ctx.clip();

    ctx.beginPath();
    ctx.moveTo(x0, L.y(0));
    scene.heights.forEach((h, i) => ctx.lineTo(L.x(i * COL), L.y(h)));
    ctx.lineTo(x1, L.y(0));
    ctx.closePath();
    ctx.fillStyle = '#7a5b34';
    ctx.fill();
    ctx.beginPath();
    scene.heights.forEach((h, i) => (i ? ctx.lineTo(L.x(i * COL), L.y(h)) : ctx.moveTo(x0, L.y(h))));
    ctx.strokeStyle = '#69b34c';
    ctx.lineWidth = Math.max(2, 8 * L.scale);
    ctx.stroke();

    const unit = Math.max(L.scale, 0.5);
    scene.tanks.forEach((t, seat) => {
        const x = L.x(t.x);
        const y = L.y(t.y);
        const aim = seat === scene.active && scene.aim ? scene.aim : null;
        const angle = aim ? aim.angle : t.x < WIDTH / 2 ? 45 : 135;
        ctx.globalAlpha = t.hp > 0 ? 1 : 0.35;
        ctx.strokeStyle = '#22262e';
        ctx.lineWidth = 6 * unit;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y - 10 * unit);
        ctx.lineTo(x + cosDeg(angle) * 26 * unit, y - (10 + sinDeg(angle) * 26) * unit);
        ctx.stroke();
        ctx.fillStyle = COLORS[seat];
        ctx.strokeStyle = '#1b1f27';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y - 6 * unit, 15 * unit, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillRect(x - 18 * unit, y - 6 * unit, 36 * unit, 7 * unit);
        ctx.strokeRect(x - 18 * unit, y - 6 * unit, 36 * unit, 7 * unit);
        // 体力の棒
        const top = y - 6 * unit - 26 * unit - 8;
        ctx.fillStyle = 'rgba(0,0,0,.6)';
        ctx.fillRect(x - 17, top, 34, 5);
        ctx.fillStyle = COLORS[seat];
        ctx.fillRect(x - 17, top, 34 * t.hp / 100, 5);
        if (seat === scene.active) {
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.moveTo(x, top - 3);
            ctx.lineTo(x - 6, top - 12);
            ctx.lineTo(x + 6, top - 12);
            ctx.closePath();
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    });

    // ねらいの向きと力（飛ぶ道は出さない）
    if (scene.aim && scene.tanks[scene.active]) {
        const t = scene.tanks[scene.active];
        const reach = 30 + scene.aim.power * 1.3;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(L.x(t.x), L.y(t.y + 10));
        ctx.lineTo(L.x(t.x + cosDeg(scene.aim.angle) * reach), L.y(t.y + 10 + sinDeg(scene.aim.angle) * reach));
        ctx.stroke();
        ctx.setLineDash([]);
    }

    if (scene.trail?.length) {
        ctx.strokeStyle = 'rgba(255,255,255,.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        scene.trail.forEach(([px, py], i) => (i ? ctx.lineTo(L.x(px), L.y(py)) : ctx.moveTo(L.x(px), L.y(py))));
        ctx.stroke();
    }
    if (scene.shell) {
        const [px, py] = scene.shell;
        const above = py > VIEW_HEIGHT - 6;
        ctx.fillStyle = above ? '#fff' : '#16181d';
        ctx.beginPath();
        ctx.arc(L.x(px), above ? L.y(VIEW_HEIGHT - 8) : L.y(py), Math.max(3, 6 * L.scale), 0, Math.PI * 2);
        ctx.fill();
    }
    if (scene.blast) {
        ctx.fillStyle = 'rgba(255,170,60,.75)';
        ctx.beginPath();
        ctx.arc(L.x(scene.blast.x), L.y(scene.blast.y), Math.max(0, scene.blast.r * L.scale), 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}

/** 砲台の今の高さ（描くときに地形に合わせる） */
export const seatedTanks = (heights, tanks) => tanks.map(t => ({ ...t, y: Math.round(heightAt(heights, t.x)) }));
