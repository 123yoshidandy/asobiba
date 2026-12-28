/**
 * 詰め戦術の画面：問題の一覧 → カードを選んで枠に並べる → 対戦を見る → 正解・負けた理由
 * 対戦の再生は main.js のものを使う。並べかけは、このページを開いている間だけ持つ
 */

import { PUZZLES, puzzleById, buildTactic, playPuzzle, loadSolved, markSolved, openCount } from './puzzles.js';
import { observe, summarize } from './report.js';
import { ARMS, ARM_TYPES } from './arms.js';
import { defaultArms } from './rules.js';
import { lineText, FORMATION_NAMES, ADVANCE_NAMES, CLASS_NAMES, armName } from './rules-text.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DOUBLE_TAP_MS = 450; // 結果が出た直後のタップは数えない

const cardText = (line) => `${lineText(line)}${line.wait ? `（休み${line.wait}秒）` : ''}`;

// 編成の中身は、兵種ごとの数で書く
function formationText(formation) {
    return ARM_TYPES.map((type) => [type, formation.filter((e) => e.type === type).length])
        .filter(([, n]) => n > 0).map(([type, n]) => `${ARMS[type].name}×${n}`).join('、');
}

const foeName = (cls) => (cls === 'antiAir' || cls === 'antiGround' ? `${CLASS_NAMES[cls]}敵` : cls === 'all' ? '敵' : cls === 'ground' || cls === 'air' ? `${CLASS_NAMES[cls]}の敵` : `敵の${armName(cls)}`);

// ふつうと違う兵器の動きだけを書く
function armsText(arms) {
    const base = defaultArms();
    return ARM_TYPES.filter((type) => arms[type] && JSON.stringify(arms[type]) !== JSON.stringify(base[type])).map((type) => {
        const card = arms[type];
        const parts = [`進む先は${ADVANCE_NAMES[card.advance]}`];
        if (card.keepFrom !== 'none') parts.push(`${foeName(card.keepFrom)}から${card.keepDist}離れる`);
        if (card.retreat.noTarget) parts.push('撃てる敵がいないと退却');
        if (card.retreat.lowLife) parts.push(`体力${card.retreat.lowLife}%以下で退却`);
        return `${ARMS[type].name}：${parts.join('・')}`;
    });
}

const notes = (formations, arms) => [
    ...formations.map((f, i) => `${FORMATION_NAMES[i]}：${formationText(f)}`),
    ...armsText(arms)
].map((t) => `<li>${esc(t)}</li>`).join('');

/** deps: { show(), play(options), sound(name) } */
export function createPuzzleScreen({ show, play, sound }) {
    const drafts = new Map(); // 問題ごとの並べかけ（カードの番号）
    let current = null;       // 開いている問題
    let attempt = null;       // { id, tactic, games, solved }
    let shownAt = 0;

    const numberOf = (puzzle) => PUZZLES.indexOf(puzzle) + 1;
    const picks = () => drafts.get(current.id) ?? [];

    function entry() {
        return `詰め戦術（${loadSolved().length}/${PUZZLES.length}）`;
    }

    function openList() {
        const done = loadSolved();
        const open = openCount(done);
        $('puzzle-list').innerHTML = PUZZLES.map((p, i) => `<li><button type="button" class="stage-card${done.includes(p.id) ? ' cleared' : ''}" data-puzzle="${p.id}"${i < open ? '' : ' disabled'}>
            <span class="no">${i + 1}</span><span class="info"><b>${esc(p.title)}</b></span><span class="stars">${done.includes(p.id) ? '✓' : ''}</span></button></li>`).join('');
        const dialog = $('puzzle-dialog');
        if (!dialog.open) dialog.showModal();
    }

    function render() {
        const chosen = picks();
        $('puzzle-slots').innerHTML = Array.from({ length: current.slots }, (_, k) => {
            const i = chosen[k];
            if (i === undefined) return `<li class="puzzle-slot empty"><span class="no">${k + 1}</span><span class="vacant">空き</span></li>`;
            const move = (dir, label, mark, off) => `<button type="button" class="puzzle-move" data-move="${dir}" data-at="${k}" aria-label="${k + 1}行目を${label}へ"${off ? ' disabled' : ''}>${mark}</button>`;
            return `<li class="puzzle-slot"><span class="no">${k + 1}</span><button type="button" class="puzzle-line" data-remove="${k}" aria-label="${esc(cardText(current.cards[i]))}を戻す">${esc(cardText(current.cards[i]))}</button>${move(-1, '上', '↑', k === 0)}${move(1, '下', '↓', k === chosen.length - 1)}</li>`;
        }).join('');
        $('puzzle-cards').innerHTML = current.cards.map((card, i) => `<li><button type="button" class="puzzle-card" data-card="${i}"${chosen.includes(i) || chosen.length >= current.slots ? ' disabled' : ''}>${esc(cardText(card))}</button></li>`).join('');
        $('puzzle-go').disabled = chosen.length === 0;
    }

    function open(id) {
        current = puzzleById(id);
        $('puzzle-title').textContent = `第${numberOf(current)}問　${current.title}`;
        $('puzzle-intro').textContent = current.intro;
        $('puzzle-rule').textContent = `${current.slots}行まで。${current.seeds.length}戦すべてに勝てば正解`;
        const foe = current.foe;
        $('puzzle-foe-name').textContent = `相手の戦術を見る（${foe.name}）`;
        $('puzzle-foe').innerHTML = foe.rules.map((line) => `<li>${esc(cardText(line))}</li>`).join('') + notes(foe.formations, foe.arms);
        $('puzzle-foe-box').open = false;
        const mine = notes(current.formations ?? [], current.arms ?? defaultArms());
        $('puzzle-mine-box').hidden = !mine;
        $('puzzle-mine').innerHTML = mine;
        render();
        show();
        $('puzzle-body').scrollTop = 0;
    }

    function watch(index) {
        const puzzle = puzzleById(attempt.id);
        play({
            tactics: [attempt.tactic, puzzle.foe], seed: attempt.games[index].seed, names: ['あなた', puzzle.foe.name],
            puzzle: { number: numberOf(puzzle), game: index + 1, games: attempt.games.length }
        });
    }

    // 決まったシードをまとめて計算し、負けた戦い（なければ1戦目）を見せる
    function challenge() {
        const tactic = buildTactic(current, picks());
        if (!tactic) return;
        attempt = { id: current.id, tactic, ...playPuzzle(current, tactic) };
        if (attempt.solved) markSolved(current.id); // 戦いを見ている途中でホームへ戻っても、解いた印を残す
        sound('select');
        watch(Math.max(0, attempt.games.findIndex((g) => !g.won)));
    }

    function reasons(puzzle) {
        const lost = attempt.games.filter((g) => !g.won).map((g) => observe({ seed: g.seed, tactics: [attempt.tactic, puzzle.foe] }));
        // 条件や行は直せないので、直し方を勧める言葉は落とす
        return summarize(lost, attempt.tactic).lines.map((t) => t.replace(/。(出す行を増やすか.*|もっとこまめに出そう)$/, ''));
    }

    function showResult() {
        if (!attempt) return;
        const puzzle = puzzleById(attempt.id);
        const next = PUZZLES[numberOf(puzzle)];
        $('puzzle-result-title').textContent = attempt.solved ? '正解！' : 'まだ';
        $('puzzle-result-title').classList.toggle('win', attempt.solved);
        const rows = attempt.games.map((g, i) => `<li><span class="${g.won ? 'won' : 'lost'}">第${i + 1}戦 ${g.won ? '勝利' : '勝てず'}</span>
            <button type="button" class="tertiary small" data-watch="${i}" aria-label="第${i + 1}戦を見る">見る</button></li>`).join('');
        const texts = attempt.solved ? [puzzle.why] : reasons(puzzle);
        $('puzzle-result-body').innerHTML = `<ul class="stage-games">${rows}</ul>${texts.map((t) => `<p class="lesson-reason">${esc(t)}</p>`).join('')}`;
        const button = (go, label, cls) => `<button type="button" class="${cls}" data-go="${go}">${label}</button>`;
        $('puzzle-result-buttons').innerHTML = !attempt.solved ? button('think', 'もう一度考える', 'primary')
            : (next ? button('next', '次の問題へ', 'primary') : '') + button('think', 'この問題に戻る', 'secondary');
        const dialog = $('puzzle-result-dialog');
        if (!dialog.open) dialog.showModal();
        shownAt = performance.now();
    }

    $('puzzle-list').addEventListener('click', (event) => {
        const card = event.target.closest('[data-puzzle]');
        if (!card) return;
        $('puzzle-dialog').close();
        sound('select');
        open(card.dataset.puzzle);
    });
    $('puzzle-close').addEventListener('click', () => { $('puzzle-dialog').close(); sound('cancel'); });
    $('puzzle-body').addEventListener('click', (event) => {
        if (!current) return;
        const card = event.target.closest('[data-card]');
        const remove = event.target.closest('[data-remove]');
        const move = event.target.closest('[data-move]');
        const list = picks().slice();
        if (card) {
            const i = Number(card.dataset.card);
            if (list.length >= current.slots || list.includes(i)) return;
            list.push(i);
            sound('place');
        } else if (remove) {
            list.splice(Number(remove.dataset.remove), 1);
            sound('cancel');
        } else if (move) {
            const at = Number(move.dataset.at);
            const to = at + Number(move.dataset.move);
            if (to < 0 || to >= list.length) return;
            [list[at], list[to]] = [list[to], list[at]];
            sound('select');
        } else return;
        drafts.set(current.id, list);
        render();
    });
    $('puzzle-go').addEventListener('click', challenge);
    $('puzzle-result-dialog').addEventListener('click', (event) => {
        if (!attempt || (event.detail > 0 && performance.now() - shownAt < DOUBLE_TAP_MS)) return;
        const index = event.target.closest('[data-watch]')?.dataset.watch;
        const go = event.target.closest('[data-go]')?.dataset.go ?? (event.target.closest('#puzzle-result-list') ? 'list' : null);
        if (index === undefined && !go) return;
        $('puzzle-result-dialog').close();
        if (index !== undefined) { watch(Number(index)); return; }
        sound('select');
        if (go === 'next') { open(PUZZLES[PUZZLES.findIndex((p) => p.id === attempt.id) + 1].id); return; }
        open(attempt.id);
        if (go === 'list') openList();
    });

    return { entry, openList, open, showResult };
}
