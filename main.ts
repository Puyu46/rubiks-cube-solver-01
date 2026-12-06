// Entry point: solve every cube in /input/<id>/cube.txt and write
// /output/<id>/solution.txt. Deterministic: the search counts nodes, never
// the wall clock, and instances are processed in sorted order.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { initTables, solveOne, moveName } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
// Search nodes per cube, and the nodes one phase-2 attempt may spend before
// the search moves on to the next phase-1 solution. The whole set shares one
// 60 s wall budget; the tables take about a second to build and each cube
// gets the same node allowance, so the run stays well inside the budget on
// any machine. (Tuned on the practice set: 3M nodes reaches the same score
// as 10M, and phase-1 depth beyond 12 costs ~9 s per cube for one move.)
const NODES_PER_CUBE = 3000000;
const NODES_PER_PHASE2 = 8000;
const MAX_PHASE1_DEPTH = 12;

initTables();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const res = solveOne(facelets, NODES_PER_CUBE, NODES_PER_PHASE2, MAX_PHASE1_DEPTH);
  const moves = res ? res.moves : [];
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
