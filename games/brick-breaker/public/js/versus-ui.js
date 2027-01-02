/**
 * 2人で打ち合う画面（相手は同じ端末の人か、CPU）。ルールは versus.js
 * 画面の下半分に触れた指は下のパドル、上半分の指は上のパドル（CPU のときは、どこでも下）。盤の上下の帯からも動かせる
 * 画面を離れると自動で止まり、「再開」を押したあと、数えてから動き出す
 * 記録（最高得点・成績）には数えない
 */

import { BALL_R, BH, BW, FH, FP, FPS, FW, PAD_Y } from './game.js';
import { CPU_VERSUS, BOARD_TOP, TOP_PAD_Y, applyVersus, createVersus, stepVersus, versusPadWidth } from './versus.js';
import { COLORS, drawBall, drawBrick, drawPaddle, label } from './render.js';
import { toFieldX } from './gesture.js';
import { createSeed } from './random.js';
import { music } from './music.js';

const DT = 1 / FPS;
const TAP_DISTANCE = 12;
const RESUME_SECONDS = 2;      // 再開のあと、動き出すまでの数え（ひとり用と同じ）
const $ = (id) => document.getElementById(id);

export function setupVersus(ui) {
    const area = $('versus-area');
    const canvas = $('versus-board');
    const ctx = canvas.getContext('2d');
    const pointers = new Map(); // pointerId → { who, x0, y0, moved }
    let game = null;
    let raf = 0;
    let last = 0;
    let acc = 0;
    let lastCpu = null;
    let resumeLeft = 0;

    const open = () => !$('screen-versus').hidden;
    const paused = () => document.hidden || Boolean(document.querySelector('dialog[open]'));

    function start(cpu) {
        lastCpu = cpu;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        game = createVersus(createSeed(), { difficulty: ui.settings.difficulty, cpu });
        game.emit = (event) => {
            if (event.type === 'launch') music.play('launch');
            else if (event.type === 'paddle') music.play('paddle');
            else if (event.type === 'break') music.play('brick0');
            else if (event.type === 'miss') music.play('miss');
            else if (event.type === 'over') finish();
        };
        pointers.clear();
        resumeLeft = 0;
        $('screen-title').hidden = true;
        $('screen-versus').hidden = false;
        $('versus-mode').textContent = cpu ? `CPU ${CPU_VERSUS[cpu].label}` : 'ふたりで';
        resize();
        cancelAnimationFrame(raf);
        last = performance.now();
        acc = 0;
        raf = requestAnimationFrame(frame);
    }

    function leave() {
        cancelAnimationFrame(raf);
        game = null;
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        $('screen-versus').hidden = true;
        ui.showTitle();
    }

    function finish() {
        const won = game.winner === 0;
        music.play(!game.cpu || won ? 'win' : 'lose');
        $('versus-result-title').textContent = game.cpu ? (won ? 'あなたの勝ち' : 'CPU の勝ち') : `${won ? '下' : '上'}の人の勝ち`;
        $('versus-result-sub').textContent = `ブロックの点　下 ${game.score[0]}・上 ${game.score[1]}`;
        $('versus-result').showModal();
    }

    function frame(now) {
        if (!game || !open()) return;
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
        last = now;
        if (!paused() && resumeLeft > 0) {
            const before = Math.ceil(resumeLeft);
            resumeLeft = Math.max(0, resumeLeft - dt);
            if (resumeLeft > 0 && Math.ceil(resumeLeft) !== before) music.play('select');
        } else if (!paused()) {
            acc += dt;
            for (let n = 0; acc >= DT && n < 6; n++) {
                stepVersus(game);
                acc -= DT;
            }
        }
        render();
    }

    // 画面を離れた：止めて、戻ったら「再開」を待つ。球が自分で動き出すときは、再開のあとに数える
    function hold() {
        if (!game || !open() || game.phase === 'over') return;
        pointers.clear();
        acc = 0;
        if (game.phase === 'play' || (game.cpu && game.server === 1)) resumeLeft = RESUME_SECONDS;
        // ほかの窓（戻るかの確かめ）が出ているときは、その窓が止めている
        if (!document.querySelector('dialog[open]')) $('versus-paused').showModal();
    }

    function resize() {
        const rect = $('versus-field').getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const scale = Math.min(rect.width / FW, rect.height / FH);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.style.width = `${Math.floor(FW * scale)}px`;
        canvas.style.height = `${Math.floor(FH * scale)}px`;
        canvas.width = Math.floor(FW * scale * dpr);
        canvas.height = Math.floor(FH * scale * dpr);
    }

    function render() {
        if (!ctx || !game) return;
        const k = canvas.width / FW;
        ctx.setTransform(k, 0, 0, k, 0, 0);
        ctx.fillStyle = COLORS.bg;
        ctx.fillRect(0, 0, FW, FH);
        game.board.forEach((row, r) => row.forEach((brick, c) => {
            if (brick) drawBrick(ctx, c * BW, BOARD_TOP + r * BH, BW, BH, brick);
        }));
        const width = versusPadWidth(game);
        drawPaddle(ctx, game.paddles[0].x, PAD_Y, width);
        drawPaddle(ctx, game.paddles[1].x, TOP_PAD_Y, width, true);
        drawBall(ctx, game.ball.x / FP, game.ball.y / FP, BALL_R);
        const hearts = (seat) => `♥ ${game.lives[seat]}・${game.score[seat]}点`;
        label(ctx, hearts(0), FW / 2, FH - 76, COLORS.gold, 15);
        // 上の人の文字は、向かいから読めるように逆さにする（CPU のときは、そのまま）
        ctx.save();
        ctx.translate(FW / 2, 76);
        if (!game.cpu) ctx.rotate(Math.PI);
        label(ctx, hearts(1), 0, 0, COLORS.gold, 15);
        ctx.restore();
        if (game.phase === 'serve' && !(game.cpu && game.server === 1)) {
            label(ctx, game.cpu ? 'タップで発射' : `${game.server === 0 ? '下' : '上'}の人がタップで発射`, FW / 2, game.server === 0 ? 330 : 150, COLORS.text, 15);
        }
        if (resumeLeft > 0) {
            ctx.fillStyle = 'rgba(6, 10, 24, .55)';
            ctx.fillRect(0, FH * 0.42, FW, FH * 0.18);
            label(ctx, String(Math.ceil(resumeLeft)), FW / 2, FH * 0.51, COLORS.gold, 52);
        }
    }

    function fieldX(event) {
        return toFieldX(event.clientX, canvas.getBoundingClientRect(), FW);
    }

    area.addEventListener('pointerdown', (event) => {
        if (!game || paused()) return;
        const rect = area.getBoundingClientRect();
        const who = !game.cpu && event.clientY < rect.top + rect.height / 2 ? 1 : 0;
        pointers.set(event.pointerId, { who, x0: event.clientX, y0: event.clientY, moved: false });
        try { area.setPointerCapture(event.pointerId); } catch { /* 取れなくても遊べる */ }
        applyVersus(game, { type: 'aim', who, x: fieldX(event) });
        event.preventDefault();
    });
    area.addEventListener('pointermove', (event) => {
        const p = pointers.get(event.pointerId);
        if (!game || (!p && !(game.cpu && event.pointerType === 'mouse'))) return;
        if (p && Math.hypot(event.clientX - p.x0, event.clientY - p.y0) > TAP_DISTANCE) p.moved = true;
        applyVersus(game, { type: 'aim', who: p?.who ?? 0, x: fieldX(event) });
    });
    area.addEventListener('pointerup', (event) => {
        const p = pointers.get(event.pointerId);
        pointers.delete(event.pointerId);
        if (game && p && !p.moved && !paused()) applyVersus(game, { type: 'launch', who: p.who });
    });
    area.addEventListener('pointercancel', (event) => pointers.delete(event.pointerId));
    area.addEventListener('contextmenu', (event) => event.preventDefault());
    window.addEventListener('resize', () => { if (open()) resize(); });

    document.addEventListener('visibilitychange', () => { if (document.hidden) hold(); });
    window.addEventListener('blur', hold);
    window.addEventListener('pagehide', hold);
    $('versus-resume').addEventListener('click', () => {
        $('versus-paused').close();
        music.play('select');
    });

    $('versus-open').addEventListener('click', () => $('versus-dialog').showModal());
    document.querySelectorAll('.versus-choice').forEach(button => button.addEventListener('click', () => start(button.dataset.cpu || null)));
    $('versus-cancel').addEventListener('click', () => $('versus-dialog').close());
    $('versus-home').addEventListener('click', () => {
        if (game && game.phase !== 'over' && game.frame > 0 && (game.lives[0] < 3 || game.lives[1] < 3 || game.phase === 'play')) $('versus-leave').showModal();
        else leave();
    });
    $('versus-leave-yes').addEventListener('click', leave);
    $('versus-leave-no').addEventListener('click', () => $('versus-leave').close());
    $('versus-again').addEventListener('click', () => start(lastCpu));
    $('versus-quit').addEventListener('click', leave);

    return { start, leave };
}
