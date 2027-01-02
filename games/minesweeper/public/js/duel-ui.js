/**
 * 地雷取り（2人で交互に開ける。端末の中だけで、CPU か2人）の画面
 * 1人用の画面（ui.js）とは別の画面にする。途中の対局・記録も別に保存する
 *   minesweeper.duel          途中の対局（シード・盤・先手・開けたマスの列・相手）
 *   minesweeper.duelSettings  相手・CPU の強さ・盤
 *   minesweeper.duelStats     CPU との勝ち負け（盤と強さごと）
 */

import { createDuel, openCell, replayDuel, isDuelOver, normalizeBoard, duelView } from './duel.js';
import { cpuCell, chooseCell, normalizeDuelLevel, DUEL_LEVEL_NAMES } from './duel-cpu.js';
import { cellView, MINE_SVG } from './art.js';
import { load, save, saveResume } from './storage.js';
import { createRandom, createSeed } from './random.js';
import { music } from './music.js';
import { recordResult } from './netplay/user-stats.js';

const CPU_DELAY_MS = 700;
const MAX_CELL = 48;
const $ = (id) => document.getElementById(id);

export function setupDuel(ui) {
    const els = {
        title: $('screen-title'), screen: $('screen-duel'), setup: $('duel-setup'), field: $('duel-field'), grid: $('duel-grid'),
        label: $('duel-label'), score: $('duel-score'), hint: $('duel-hint'), result: $('duel-result'), resume: $('duel-resume'), record: $('duel-record'), levelRow: $('duel-level')
    };
    const raw = load('duelSettings') ?? {};
    const settings = { opponent: raw.opponent === 'two' ? 'two' : 'cpu', level: normalizeDuelLevel(raw.level), board: normalizeBoard(raw.board) };
    let match = null; // { duel, opponent, level }
    let cells = [];
    let hintCell = null;
    let timer = null;

    const names = () => (match.opponent === 'cpu' ? ['あなた', 'CPU'] : ['1P', '2P']);
    const cpuTurn = () => match && match.opponent === 'cpu' && !isDuelOver(match.duel) && match.duel.turn === 1;
    const recordKey = (board, level) => `${board}:${level}`;

    function renderSetup() {
        for (const [id, key] of [['duel-opponent', 'opponent'], ['duel-level', 'level'], ['duel-board', 'board']]) {
            $(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === settings[key])));
        }
        els.levelRow.hidden = settings.opponent !== 'cpu';
        const row = load('duelStats')?.[recordKey(settings.board, settings.level)];
        els.record.textContent = settings.opponent === 'cpu' && row ? `この盤の${DUEL_LEVEL_NAMES[settings.level]}に ${row.won}勝 ${row.lost}敗` : '';
        els.resume.hidden = !load('duel')?.commands?.length;
    }

    function persist() {
        if (!match) return;
        const { duel, opponent, level } = match;
        saveResume('duel', isDuelOver(duel) ? null : { seed: duel.seed, board: duel.board, first: duel.first, commands: duel.commands, opponent, level });
    }

    function buildGrid() {
        const { duel } = match;
        els.grid.textContent = '';
        els.grid.style.setProperty('--cols', String(duel.cols));
        cells = duel.opened.map((_, i) => {
            const el = document.createElement('div');
            el.dataset.i = String(i);
            return el;
        });
        els.grid.append(...cells);
    }

    function layout() {
        if (!match || els.screen.hidden || !els.field.clientWidth) return;
        const { cols, rows } = match.duel;
        const outer = Math.max(8, Math.min(MAX_CELL, Math.floor(Math.min((els.field.clientWidth - 12) / cols, (els.field.clientHeight - 12) / rows))));
        const gap = outer >= 26 ? 2 : 1;
        els.grid.style.setProperty('--cell', `${outer - gap}px`);
        els.grid.style.setProperty('--gap', `${gap}px`);
        els.grid.style.setProperty('--digit', `${Math.max(7, Math.round((outer - gap) * 0.62))}px`);
    }

    function paint() {
        const { duel } = match;
        const over = isDuelOver(duel);
        const [a, b] = names();
        cells.forEach((el, i) => {
            const seat = duel.owner[i];
            let cls;
            let html;
            if (seat !== null) [cls, html] = [`claimed p${seat}`, MINE_SVG];
            else ({ cls, html } = cellView({ open: duel.opened[i] === 1, n: duel.numbers[i], mark: 0, mine: duel.mines[i] === 1, lost: over }));
            const marks = `${duel.last?.cell === i ? ' duel-last' : ''}${hintCell === i ? ' recommended' : ''}`;
            el.className = `cell ${cls}${marks}`;
            el.innerHTML = html;
        });
        const rest = duel.mineCount - duel.scores[0] - duel.scores[1];
        els.score.innerHTML = `<b class="duel-p0">${a} ${duel.scores[0]}</b><span class="sep">・</span><b class="duel-p1">${b} ${duel.scores[1]}</b><span class="sep">・</span>残り ${rest}`;
        const who = names()[over ? duel.winner : duel.turn];
        els.label.textContent = `地雷取り・${over ? `${who}の勝ち` : `${who}の番`}`;
        els.hint.disabled = over || cpuTurn();
    }

    function schedule() {
        clearTimeout(timer);
        if (!cpuTurn() || els.screen.hidden) return;
        timer = setTimeout(() => {
            // 遊び方などを開いている間は待つ
            if (document.querySelector('dialog[open]')) return schedule();
            play(cpuCell(match.duel, match.level).cell);
        }, CPU_DELAY_MS);
    }

    function play(i) {
        const { duel } = match;
        const result = openCell(duel, i);
        if (!result) return;
        hintCell = null;
        music.play(result.mine ? 'gain' : 'select');
        persist();
        paint();
        if (isDuelOver(duel)) finish();
        else schedule();
    }

    function finish() {
        const { duel, opponent, level } = match;
        const [a, b] = names();
        if (opponent === 'cpu') {
            const won = duel.winner === 0;
            const stats = load('duelStats') ?? {};
            const row = stats[recordKey(duel.board, level)] ?? { won: 0, lost: 0 };
            row[won ? 'won' : 'lost']++;
            save('duelStats', { ...stats, [recordKey(duel.board, level)]: row });
            recordResult({ game: 'minesweeper', id: `minesweeper-duel-${duel.seed}`, outcome: won ? 'win' : 'loss' });
        }
        music.play(opponent === 'cpu' && duel.winner === 1 ? 'lose' : 'win');
        $('duel-result-title').textContent = `${names()[duel.winner]}の勝ち`;
        $('duel-result-sub').textContent = `${a} ${duel.scores[0]} − ${duel.scores[1]} ${b}`;
        els.result.showModal();
    }

    function show(next) {
        match = next;
        hintCell = null;
        els.setup.close();
        els.title.hidden = true;
        els.screen.hidden = false;
        buildGrid();
        layout();
        paint();
        persist();
        schedule();
    }

    function start() {
        save('duelSettings', settings);
        saveResume('duel', null);
        const seed = createSeed();
        // CPU 戦の先手は、シードで決める
        const first = settings.opponent === 'cpu' && createRandom(seed ^ 0x51ED)() < 0.5 ? 1 : 0;
        show({ duel: createDuel({ seed, board: settings.board, first }), opponent: settings.opponent, level: settings.level });
    }

    function resume() {
        const saved = load('duel');
        try {
            show({ duel: replayDuel(saved), opponent: saved.opponent === 'two' ? 'two' : 'cpu', level: normalizeDuelLevel(saved.level) });
        } catch {
            saveResume('duel', null);
            renderSetup();
            els.record.textContent = '続きのデータを読み込めませんでした。新しく始めてください';
        }
    }

    function leave() {
        clearTimeout(timer);
        els.result.close();
        els.screen.hidden = true;
        match = null;
        ui.showTitle();
    }

    $('duel-open').addEventListener('click', () => {
        renderSetup();
        els.setup.showModal();
    });
    for (const [id, key] of [['duel-opponent', 'opponent'], ['duel-level', 'level'], ['duel-board', 'board']]) {
        $(id).addEventListener('click', event => {
            const button = event.target.closest('button[data-value]');
            if (!button) return;
            settings[key] = button.dataset.value;
            save('duelSettings', settings);
            music.play('select');
            renderSetup();
        });
    }
    $('duel-start').addEventListener('click', start);
    els.resume.addEventListener('click', resume);
    $('duel-home').addEventListener('click', leave);
    $('duel-result-home').addEventListener('click', leave);
    $('duel-look').addEventListener('click', () => els.result.close());
    $('duel-again').addEventListener('click', () => {
        els.result.close();
        start();
    });
    $('duel-new').addEventListener('click', () => {
        // 途中の対局は残したまま、選び直す（新しく始めると消える）
        leave();
        $('duel-open').click();
    });
    $('duel-help').addEventListener('click', () => $('help').showModal());
    els.hint.addEventListener('click', () => {
        if (!match || isDuelOver(match.duel) || cpuTurn()) return;
        const { cell, chance } = chooseCell(duelView(match.duel), 'strong', createRandom(match.duel.seed + match.duel.commands.length));
        hintCell = cell;
        paint();
        ui.toast(chance >= 1 ? '数字から、ここは必ず地雷です' : `地雷の見込みが高いマスです（約${Math.round(chance * 100)}%）`);
    });
    els.grid.addEventListener('click', event => {
        const cell = event.target.closest('.cell');
        if (cell && match && !cpuTurn()) play(Number(cell.dataset.i));
    });
    els.grid.addEventListener('contextmenu', event => event.preventDefault());
    new ResizeObserver(layout).observe(els.field);
}
