import { describeHint } from 'test-kit/hint.js';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';

describeHint({
    makeGame: (level) => new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }]),
    suggest,
    step: runCpuStep,
    seeds: ['easy', 'normal'],
    maxSteps: 200
});
