# Rubik's Cube solver

My entry for make.fun's `rubiks-cube-solver-01` bounty (6 December 2026):
a from-scratch implementation of Herbert Kociemba's two-phase algorithm in
JavaScript, solving 10 scrambled 3x3 cubes in one run.

## How it works

- `main.ts` — entry point: reads `/input/<id>/cube.txt`, writes
  `/output/<id>/solution.txt` for every instance.
- `solver.mjs` — the solver. Phase 1 reduces the cube to the subgroup G1
  (corners and edges oriented, E-slice edges in the E slice) with an
  iterative-deepening search over the (twist, flip, slice) coordinates,
  guided by exact BFS pruning tables for (slice, twist) and (slice, flip).
  Phase 2 solves inside G1 over the (corner, UD-edge, E-edge) coordinates,
  guided by exact BFS pruning tables for (corner, E-edge) and (UD-edge,
  E-edge). All tables are built from the six face turns at start-up.
- The search counts nodes, never the wall clock, so two runs produce
  identical output. Budgets: 3,000,000 nodes per cube, 8,000 nodes per
  phase-2 attempt, phase-1 depth at most 12.

## Practice-set score

663,744 / 1,000,000 (solutions of 18–21 moves; house baseline two-phase
1.0.0 scores 585,405 on the same set), graded with the kit's
`grade-local --driver process`. Each execution takes ~11 s of the 60 s
budget.

## Licence

MIT — see `LICENSE`.
