// solver.mjs — a Rubik's Cube solver built from scratch for the
// make.fun rubiks-cube-solver-01 bounty.
//
// The method is Herbert Kociemba's two-phase algorithm, implemented here from
// the algorithm's published description: a cube is reduced to the subgroup G1
// (all corners and edges oriented, E-slice edges in the E slice) and then
// solved inside G1. All coordinates, move tables and pruning tables are built
// from the six face turns at start-up; the searches are iterative-deepening
// depth-first searches that count nodes, never the wall clock, so two runs of
// the program produce identical output.
//
// Half-turn metric: U, U2 and U' each count as one move. Move numbers are
// face * 3 + power, faces in the order U R F D L B, power 0 = quarter turn
// clockwise, 1 = half turn, 2 = counter-clockwise quarter turn.

const FACES = 'URFDLB';

// Corners URF UFL ULB UBR DFR DLF DBL DRB; edges UR UF UL UB DR DF DL DB
// FR FL BL BR. A cubie cube is (cp, co, ep, eo): cp[i] is the cubie at
// position i, co[i] its twist, ep/eo likewise for edges.
const [URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB] = [0, 1, 2, 3, 4, 5, 6, 7];
const [UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

// The six quarter-turn face moves, as cubie permutations and orientation
// deltas: after the move, position `to` holds the cubie that was at
// cp[to], twisted by co[to] (corners) / flipped by eo[to] (edges).
// These six turns are the definition of the puzzle's moves.
const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// The 18 moves: face * 3 + power, built by repeating the face turn.
const MOVES = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) {
    const cp = [0, 1, 2, 3, 4, 5, 6, 7], co = [0, 0, 0, 0, 0, 0, 0, 0];
    const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k <= p; k++) {
      const b = BASIC[f];
      const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
      for (let i = 0; i < 8; i++) { ncp[i] = cp[b.cp[i]]; nco[i] = (co[b.cp[i]] + b.co[i]) % 3; }
      for (let i = 0; i < 12; i++) { nep[i] = ep[b.ep[i]]; neo[i] = (eo[b.ep[i]] + b.eo[i]) % 2; }
      for (let i = 0; i < 8; i++) { cp[i] = ncp[i]; co[i] = nco[i]; }
      for (let i = 0; i < 12; i++) { ep[i] = nep[i]; eo[i] = neo[i]; }
    }
    MOVES.push({ cp, co, ep, eo });
  }
}

// Phase 2 moves: U, D in any power, R, L, F, B half turns only.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) { s *= (n - i); s /= (i + 1); }
  return s;
}

// ---------------------------------------------------------------- facelets
// Kociemba facelet order: faces U, R, F, D, L, B, nine facelets each.
function fl(face, n) { return 9 * FACES.indexOf(face) + n - 1; }
const CORNER_FACELET = [
  [fl('U', 9), fl('R', 1), fl('F', 3)], [fl('U', 7), fl('F', 1), fl('L', 3)],
  [fl('U', 1), fl('L', 1), fl('B', 3)], [fl('U', 3), fl('B', 1), fl('R', 3)],
  [fl('D', 3), fl('F', 9), fl('R', 7)], [fl('D', 1), fl('L', 9), fl('F', 7)],
  [fl('D', 7), fl('B', 9), fl('L', 7)], [fl('D', 9), fl('R', 9), fl('B', 7)],
];
const EDGE_FACELET = [
  [fl('U', 6), fl('R', 2)], [fl('U', 8), fl('F', 2)], [fl('U', 4), fl('L', 2)], [fl('U', 2), fl('B', 2)],
  [fl('D', 6), fl('R', 8)], [fl('D', 2), fl('F', 8)], [fl('D', 4), fl('L', 8)], [fl('D', 8), fl('B', 8)],
  [fl('F', 6), fl('R', 4)], [fl('F', 4), fl('L', 6)], [fl('B', 6), fl('L', 4)], [fl('B', 4), fl('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
const CORNER_BY_COLORS = new Map();
for (let c = 0; c < 8; c++) CORNER_BY_COLORS.set([...CORNER_COLOR[c]].sort().join(''), c);
const EDGE_BY_COLORS = new Map();
for (let e = 0; e < 12; e++) EDGE_BY_COLORS.set([...EDGE_COLOR[e]].sort().join(''), e);

/** Parse a 54-letter facelet string into a cubie cube. Returns null if invalid. */
export function parseFacelets(s) {
  s = s.trim();
  if (s.length !== 54) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const c0 = s[CORNER_FACELET[i][0]], c1 = s[CORNER_FACELET[i][1]], c2 = s[CORNER_FACELET[i][2]];
    const cubie = CORNER_BY_COLORS.get([c0, c1, c2].sort().join(''));
    if (cubie === undefined) return null;
    cp[i] = cubie;
    // The cubie's U/D colour sits on the facelet numbered co[i].
    co[i] = (c0 === 'U' || c0 === 'D') ? 0 : (c1 === 'U' || c1 === 'D') ? 1 : 2;
  }
  for (let i = 0; i < 12; i++) {
    const c0 = s[EDGE_FACELET[i][0]], c1 = s[EDGE_FACELET[i][1]];
    const cubie = EDGE_BY_COLORS.get([c0, c1].sort().join(''));
    if (cubie === undefined) return null;
    ep[i] = cubie;
    // The cubie's first colour sits on the facelet numbered eo[i].
    eo[i] = c0 === EDGE_COLOR[cubie][0] ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

/** Apply move m (0..17) to a cubie cube in place. */
export function applyMove(cube, m) {
  const mv = MOVES[m];
  const { cp, co, ep, eo } = cube;
  const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
  for (let i = 0; i < 8; i++) { ncp[i] = cp[mv.cp[i]]; nco[i] = (co[mv.cp[i]] + mv.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { nep[i] = ep[mv.ep[i]]; neo[i] = (eo[mv.ep[i]] + mv.eo[i]) % 2; }
  cube.cp = ncp; cube.co = nco; cube.ep = nep; cube.eo = neo;
  return cube;
}

export function isSolved(cube) {
  for (let i = 0; i < 8; i++) if (cube.cp[i] !== i || cube.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (cube.ep[i] !== i || cube.eo[i] !== 0) return false;
  return true;
}

export function moveName(m) {
  return FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
}

// ---------------------------------------------------------------- coordinates
function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function twistTo(t, co) {
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; sum += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
}
function flipOf(eo) {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
function flipTo(f, eo) {
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = f % 2; sum += eo[i]; f >>= 1; }
  eo[11] = sum % 2;
}
// Slice coordinate: which 4 of the 12 edge positions hold E-slice edges
// (ep values 8..11). Encoded as a colex rank over the positions counted
// from the far end, so the solved state (E edges at positions 8..11) is 0:
// with the E-edge positions p0 < p1 < p2 < p3, let q_i = 11 - p_{3-i}
// (so q0 < q1 < q2 < q3); the rank is C(q0,1) + C(q1,2) + C(q2,3) + C(q3,4).
function sliceOf(ep) {
  const p = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) p.push(i);
  const q0 = 11 - p[3], q1 = 11 - p[2], q2 = 11 - p[1], q3 = 11 - p[0];
  return cnk(q0, 1) + cnk(q1, 2) + cnk(q2, 3) + cnk(q3, 4);
}
function sliceToMask(s) {
  let q3 = 0;
  while (cnk(q3 + 1, 4) <= s) q3++;
  s -= cnk(q3, 4);
  let q2 = 0;
  while (cnk(q2 + 1, 3) <= s) q2++;
  s -= cnk(q2, 3);
  let q1 = 0;
  while (cnk(q1 + 1, 2) <= s) q1++;
  s -= cnk(q1, 2);
  const q0 = s;
  let mask = 0;
  for (const q of [q0, q1, q2, q3]) mask |= (1 << (11 - q));
  return mask;
}

function permOf8(a) {
  let idx = 0;
  for (let i = 0; i < 8; i++) {
    let c = 0;
    for (let j = i + 1; j < 8; j++) if (a[j] < a[i]) c++;
    idx += c * FACT[7 - i];
  }
  return idx;
}
function permTo8(idx, a) {
  const rest = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 8; i++) {
    const f = FACT[7 - i];
    const d = (idx / f) | 0;
    idx %= f;
    a[i] = rest[d];
    rest.splice(d, 1);
  }
}
function permOf4(a) {
  let idx = 0;
  for (let i = 0; i < 4; i++) {
    let c = 0;
    for (let j = i + 1; j < 4; j++) if (a[j] < a[i]) c++;
    idx += c * FACT[3 - i];
  }
  return idx;
}
function permTo4(idx, a) {
  const rest = [0, 1, 2, 3];
  for (let i = 0; i < 4; i++) {
    const f = FACT[3 - i];
    const d = (idx / f) | 0;
    idx %= f;
    a[i] = rest[d];
    rest.splice(d, 1);
  }
}

// ---------------------------------------------------------------- tables
let twistMove, flipMove, sliceMove, cornerMove, edgeMove, eEdgeMove;
let sliceTwistPrune, sliceFlipPrune, cornerDepth, edgeDepth, eEdgeDepth;
let cornerEPrune, edgeEPrune;
let tablesReady = false;

function buildMoveTables() {
  twistMove = new Uint16Array(2187 * 18);
  flipMove = new Uint16Array(2048 * 18);
  sliceMove = new Uint16Array(495 * 18);
  cornerMove = new Uint16Array(40320 * 18);
  edgeMove = new Uint16Array(40320 * 18);
  eEdgeMove = new Uint16Array(24 * 18);

  const co = new Array(8), nco = new Array(8);
  const eo = new Array(12), neo = new Array(12);
  const ep = new Array(12), nep = new Array(12);
  const cp = new Array(8), ncp = new Array(8);

  for (let t = 0; t < 2187; t++) {
    twistTo(t, co);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      for (let i = 0; i < 8; i++) nco[i] = (co[mv.cp[i]] + mv.co[i]) % 3;
      twistMove[t * 18 + m] = twistOf(nco);
    }
  }
  for (let f = 0; f < 2048; f++) {
    flipTo(f, eo);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      for (let i = 0; i < 12; i++) neo[i] = (eo[mv.ep[i]] + mv.eo[i]) % 2;
      flipMove[f * 18 + m] = flipOf(neo);
    }
  }
  for (let s = 0; s < 495; s++) {
    const mask = sliceToMask(s);
    for (let i = 0; i < 12; i++) ep[i] = (mask & (1 << i)) ? 8 : 0;
    // Give the E edges distinct values and the U/D edges distinct values so
    // the permutation is tracked exactly; only the positions matter.
    let e = 8, u = 0;
    for (let i = 0; i < 12; i++) { if (mask & (1 << i)) ep[i] = e++; else ep[i] = u++; }
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      for (let i = 0; i < 12; i++) nep[i] = ep[mv.ep[i]];
      sliceMove[s * 18 + m] = sliceOf(nep);
    }
  }
  for (let c = 0; c < 40320; c++) {
    permTo8(c, cp);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m];
      for (let i = 0; i < 8; i++) ncp[i] = cp[mv.cp[i]];
      cornerMove[c * 18 + m] = permOf8(ncp);
    }
  }
  // UD-edge and E-edge tables are only meaningful for phase-2 moves, which
  // keep each set inside its own slice; other entries stay 0, unused.
  for (let e = 0; e < 40320; e++) {
    permTo8(e, ep);
    for (const m of P2_MOVES) {
      const mv = MOVES[m];
      for (let i = 0; i < 8; i++) nep[i] = ep[mv.ep[i]];
      edgeMove[e * 18 + m] = permOf8(nep);
    }
  }
  for (let e = 0; e < 24; e++) {
    permTo4(e, ep);
    for (const m of P2_MOVES) {
      const mv = MOVES[m];
      for (let i = 0; i < 4; i++) nep[i] = ep[mv.ep[8 + i] - 8];
      eEdgeMove[e * 18 + m] = permOf4(nep);
    }
  }
}

// Breadth-first depths from the solved state. `moves` is the move list,
// `next` maps (state, move) -> state, `size` the number of states.
function bfsDepths(size, moves, next) {
  const depth = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  depth[0] = 0;
  queue[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const s = queue[head++];
    const d = depth[s];
    for (let k = 0; k < moves.length; k++) {
      const ns = next(s, moves[k]);
      if (depth[ns] === 255) { depth[ns] = d + 1; queue[tail++] = ns; }
    }
  }
  return depth;
}

function buildPruningTables() {
  // Phase 1: distance to G1 for (slice, twist) and (slice, flip) pairs.
  sliceTwistPrune = new Uint8Array(495 * 2187).fill(255);
  sliceFlipPrune = new Uint8Array(495 * 2048).fill(255);
  {
    const q = new Int32Array(495 * 2187);
    sliceTwistPrune[0] = 0; q[0] = 0;
    let head = 0, tail = 1;
    while (head < tail) {
      const s = q[head++];
      const d = sliceTwistPrune[s];
      const sl = (s / 2187) | 0, tw = s % 2187;
      const sBase = sl * 18, tBase = tw * 18;
      for (let m = 0; m < 18; m++) {
        const ns = sliceMove[sBase + m] * 2187 + twistMove[tBase + m];
        if (sliceTwistPrune[ns] === 255) { sliceTwistPrune[ns] = d + 1; q[tail++] = ns; }
      }
    }
  }
  {
    const q = new Int32Array(495 * 2048);
    sliceFlipPrune[0] = 0; q[0] = 0;
    let head = 0, tail = 1;
    while (head < tail) {
      const s = q[head++];
      const d = sliceFlipPrune[s];
      const sl = (s / 2048) | 0, fl = s % 2048;
      const sBase = sl * 18, fBase = fl * 18;
      for (let m = 0; m < 18; m++) {
        const ns = sliceMove[sBase + m] * 2048 + flipMove[fBase + m];
        if (sliceFlipPrune[ns] === 255) { sliceFlipPrune[ns] = d + 1; q[tail++] = ns; }
      }
    }
  }
  // Phase 2: corner, UD-edge and E-edge permutation depths (phase-2 moves).
  cornerDepth = bfsDepths(40320, P2_MOVES, (s, m) => cornerMove[s * 18 + m]);
  edgeDepth = bfsDepths(40320, P2_MOVES, (s, m) => edgeMove[s * 18 + m]);
  eEdgeDepth = bfsDepths(24, P2_MOVES, (s, m) => eEdgeMove[s * 18 + m]);
  // Phase 2, joint depths: (corner permutation, E-edge permutation) and
  // (UD-edge permutation, E-edge permutation). Each dominates the single
  // depths it combines, so the phase-2 heuristic gets noticeably tighter.
  cornerEPrune = bfsDepths(40320 * 24, P2_MOVES, (s, m) => {
    const c = (s / 24) | 0, ee = s % 24;
    return cornerMove[c * 18 + m] * 24 + eEdgeMove[ee * 18 + m];
  });
  edgeEPrune = bfsDepths(40320 * 24, P2_MOVES, (s, m) => {
    const e = (s / 24) | 0, ee = s % 24;
    return edgeMove[e * 18 + m] * 24 + eEdgeMove[ee * 18 + m];
  });
}

export function initTables() {
  if (tablesReady) return;
  buildMoveTables();
  buildPruningTables();
  tablesReady = true;
}

// ---------------------------------------------------------------- search
// Per-solve mutable state, kept in module scope so the recursive searches
// stay allocation-free.
const S = {
  nodes: 0, limit: 0, callLimit: Infinity,
  bestLen: 99, best: null,
  path1: new Int8Array(16), path2: new Int8Array(24),
  startCube: null,
  work: null,
};

export const DEBUG = { h0: 0, p1sols: 0, p2calls: 0, p2nodes: 0 };

function phase2Coords(cube) {
  const cp = new Array(8), epU = new Array(8), epE = new Array(4);
  for (let i = 0; i < 8; i++) { cp[i] = cube.cp[i]; epU[i] = cube.ep[i]; }
  for (let i = 0; i < 4; i++) epE[i] = cube.ep[8 + i] - 8;
  return [permOf8(cp), permOf8(epU), permOf4(epE)];
}

// Phase-2 iterative-deepening DFS. Returns 0 = keep going, 1 = solution
// found at this depth (stop this phase-2 call), 2 = node budget exhausted.
function dfs2(c, e, ee, depth, limit, prevFace) {
  if (++S.nodes > S.limit) return 2;
  if (S.nodes > S.callLimit) return 3; // per-call cap: abandon this phase-1 path
  if (c === 0 && e === 0 && ee === 0) return 1;
  if (depth === limit) return 0;
  const rem = limit - depth;
  const cBase = c * 18, eBase = e * 18, eeBase = ee * 18;
  for (let k = 0; k < P2_MOVES.length; k++) {
    const m = P2_MOVES[k];
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    const nc = cornerMove[cBase + m];
    const ne = edgeMove[eBase + m];
    const nee = eEdgeMove[eeBase + m];
    let h = cornerEPrune[nc * 24 + nee];
    const h2 = edgeEPrune[ne * 24 + nee];
    if (h2 > h) h = h2;
    if (h > rem - 1) continue;
    S.path2[depth] = m;
    const r = dfs2(nc, ne, nee, depth + 1, limit, f);
    if (r !== 0) return r;
  }
  return 0;
}

// Try to finish a phase-1 solution (path1[0..d1)) with a phase-2 search.
// Returns 2 when the node budget is exhausted, else 0.
function tryPhase2(d1) {
  DEBUG.p2calls++;
  const startNodes = S.nodes;
  const w = S.work;
  w.cp = S.startCube.cp.slice(); w.co = S.startCube.co.slice();
  w.ep = S.startCube.ep.slice(); w.eo = S.startCube.eo.slice();
  for (let i = 0; i < d1; i++) applyMove(w, S.path1[i]);
  const [c, e, ee] = phase2Coords(w);
  let h = cornerEPrune[c * 24 + ee];
  const h2 = edgeEPrune[e * 24 + ee];
  if (h2 > h) h = h2;
  const limit2 = S.bestLen - 1 - d1;
  if (h > limit2) { DEBUG.p2nodes += S.nodes - startNodes; return 0; }
  // One bad phase-1 path must not eat the whole budget: cap the nodes this
  // phase-2 attempt may spend, then move on to the next phase-1 solution.
  const savedCallLimit = S.callLimit;
  S.callLimit = Math.min(S.limit, S.nodes + S.perCall);
  for (let d2 = h; d2 <= limit2; d2++) {
    const r = dfs2(c, e, ee, 0, d2, -1);
    if (r === 2) { S.callLimit = savedCallLimit; DEBUG.p2nodes += S.nodes - startNodes; return 2; }
    if (r === 3) { S.callLimit = savedCallLimit; DEBUG.p2nodes += S.nodes - startNodes; return 0; }
    if (r === 1) {
      const total = d1 + d2;
      if (total < S.bestLen) {
        S.bestLen = total;
        const moves = [];
        for (let i = 0; i < d1; i++) moves.push(S.path1[i]);
        for (let i = 0; i < d2; i++) moves.push(S.path2[i]);
        S.best = moves;
      }
      S.callLimit = savedCallLimit;
      DEBUG.p2nodes += S.nodes - startNodes;
      return 0;
    }
  }
  S.callLimit = savedCallLimit;
  DEBUG.p2nodes += S.nodes - startNodes;
  return 0;
}

// Phase-1 iterative-deepening DFS. Returns 2 when the node budget is
// exhausted, else 0.
function dfs1(tw, fl, sl, depth, limit, prevFace) {
  if (++S.nodes > S.limit) return 2;
  if (tw === 0 && fl === 0 && sl === 0) {
    DEBUG.p1sols++;
    if (tryPhase2(depth) === 2) return 2;
  }
  if (depth === limit) return 0;
  const rem = limit - depth;
  const tBase = tw * 18, fBase = fl * 18, sBase = sl * 18;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    const ntw = twistMove[tBase + m];
    const nfl = flipMove[fBase + m];
    const nsl = sliceMove[sBase + m];
    let h = sliceTwistPrune[nsl * 2187 + ntw];
    const h2 = sliceFlipPrune[nsl * 2048 + nfl];
    if (h2 > h) h = h2;
    if (h > rem - 1) continue;
    S.path1[depth] = m;
    if (dfs1(ntw, nfl, nsl, depth + 1, limit, f) === 2) return 2;
  }
  return 0;
}

/**
 * Solve one cube. `facelets` is the 54-letter string; `nodeLimit` caps the
 * search nodes (deterministic); `perCall` caps the nodes one phase-2 attempt
 * may spend before the search moves on to the next phase-1 solution.
 * Returns { moves: number[], nodes } or null.
 */
export function solveOne(facelets, nodeLimit, perCall, maxD1) {
  initTables();
  const cube = parseFacelets(facelets);
  if (!cube) return null;
  if (isSolved(cube)) return { moves: [], nodes: 0 };
  S.startCube = cube;
  S.work = { cp: [], co: [], ep: [], eo: [] };
  S.nodes = 0;
  S.limit = nodeLimit;
  S.perCall = perCall ?? Math.max(20000, (nodeLimit / 10) | 0);
  S.bestLen = 23; // accept at most 22 moves at first; improve while budget lasts
  S.best = null;
  DEBUG.h0 = 0; DEBUG.p1sols = 0; DEBUG.p2calls = 0; DEBUG.p2nodes = 0;
  const tw0 = twistOf(cube.co), fl0 = flipOf(cube.eo), sl0 = sliceOf(cube.ep);
  let h0 = sliceTwistPrune[sl0 * 2187 + tw0];
  const h02 = sliceFlipPrune[sl0 * 2048 + fl0];
  if (h02 > h0) h0 = h02;
  DEBUG.h0 = h0;
  for (let d1 = h0; d1 <= (maxD1 ?? 12); d1++) {
    if (S.nodes > S.limit) break;
    if (d1 >= S.bestLen) break; // a longer phase 1 cannot beat the best total
    if (dfs1(tw0, fl0, sl0, 0, d1, -1) === 2) break;
  }
  if (!S.best) return null;
  return { moves: S.best, nodes: S.nodes };
}
