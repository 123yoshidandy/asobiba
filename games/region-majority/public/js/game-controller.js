/** 端末の中の対戦の組み立て（画面とテストで使う） */
import Game from './game.js';
import { createGameView } from './game-view.js';
import { runCpuStep, isCpuTurn, PROFILES, suggest, normalizeLevel } from './cpu-player.js';
import { createController } from './controller.js';

export const local = createController({
    Game, createGameView, runCpuStep, isCpuTurn, PROFILES, suggest, normalizeLevel,
    saveKey: 'region-majority.save', delay: 1100
});

export const { loadSavedGame, clearSavedGame } = local;
export default local.Controller;
