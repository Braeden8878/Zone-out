// What a player would see: looks only at drawn positions, frame by frame.
const q = (l, k) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * k))] : 0; }; const r = (v, d = 1) => +v.toFixed(d);
function track(rec, id) { return rec.frames.map(f => { const c = f[2].find(c => c[0] === id), me = f[2].find(c => c[0] === rec.me); return c && (!me || (Math.abs(c[1] - me[1]) < 1000 && Math.abs(c[2] - me[2]) < 650)) && [f[0], f[1], c[1], c[2], f[3], f[4]]; }); }
function smooth(rec, id) { // against the server's own path for that character
  const T = rec.truth[id] || [], fr = track(rec, id); let n = 0, frozen = 0, jumps = 0, back = 0, freezeRun = 0, freezes = 0, longest = 0, biggest = 0, jerk = []; let k = 0, pv = null;
  const v = T.map((p, i) => i ? Math.hypot(p[1] - T[i - 1][1], p[2] - T[i - 1][2]) / Math.max(.001, p[0] - T[i - 1][0]) : 0);
  for (let i = 1; i < fr.length; i++) { const a = fr[i - 1], b = fr[i]; if (!a || !b) continue; const dt = b[4] ?? (b[0] - a[0]) / 1000; if (dt <= 0 || dt > .1) continue;
    while (k < T.length && T[k][0] < b[1] - .8) k++; let lo = 1e9, hi = 0, dx = 0, dy = 0, m = 0; for (let j = Math.max(1, k); j < T.length && T[j][0] <= b[1] + .3; j++) { lo = Math.min(lo, v[j]); hi = Math.max(hi, v[j]); const ux = T[j][1] - T[j - 1][1], uy = T[j][2] - T[j - 1][2]; const h = Math.hypot(ux, uy) || 1; dx += ux / h; dy += uy / h; m++; }
    if (m < 5 || hi < 60) { pv = null; continue; } const mx = b[2] - a[2], my = b[3] - a[3], d = Math.hypot(mx, my), sp = d / dt; n++;
    const straight = Math.hypot(dx, dy) / m > .97;
    if (lo > 60 && sp < lo * .2) { frozen++; freezeRun += dt * 1000; } else { if (freezeRun > 60) freezes++; longest = Math.max(longest, freezeRun); freezeRun = 0; }
    if (d > hi * dt * 1.8 + 3) { jumps++; biggest = Math.max(biggest, d); }
    if (straight && (mx * dx + my * dy) / Math.hypot(dx, dy) < -1) back++;
    if (straight && lo > 60 && pv !== null) jerk.push(Math.abs(sp - pv) / hi); pv = sp; }
  return { n, frozen, freezes, longest, jumps, back, biggest, jerk };
}
export function judge(rec) {
  const all = { others: [], friend: [] }; const res = {};
  rec.forEach((R, i) => { const friend = rec[1 - i].me; for (const id of Object.keys(R.truth).map(Number)) { if (id === R.me) continue; (id === friend ? all.friend : all.others).push(smooth(R, id)); } });
  for (const [k, l] of Object.entries(all)) { const s = f => l.reduce((a, x) => a + x[f], 0), n = s('n') || 1, min = n / 3600; res[k] = { minutes: r(min), 'frozen%': r(100 * s('frozen') / n, 2), 'freezes/min': r(s('freezes') / min), longestFreezeMs: r(Math.max(0, ...l.map(x => x.longest)), 0), 'jumps/min': r(s('jumps') / min), biggestJumpPx: r(Math.max(0, ...l.map(x => x.biggest)), 0), 'backward/min': r(s('back') / min), unevenness: r(q(l.flatMap(x => x.jerk), .5), 3) + ' / ' + r(q(l.flatMap(x => x.jerk), .95), 2) }; }
  res.players = rec.map((R, i) => { const O = rec[1 - i]; const gaps = R.arr.slice(1).map((a, j) => a[0] - R.arr[j][0]); const T = R.truth[R.me] || []; const secs = (R.arr.at(-1)[0] - R.arr[0][0]) / 1000; const ft = R.frames.slice(1).map((f, j) => f[0] - R.frames[j][0]);
    // How old the friend looks: the time shift that best lines up "me on my screen" with "me on yours".
    const mine = track(O, O.me).filter(Boolean), seen = track(R, O.me).filter(Boolean); let best = [1e9, 0]; for (let s = 0; s < 900; s += 10) { let e = 0, n = 0, j = 0; for (let k = 0; k < seen.length; k += 4) { const t = seen[k][0] - s; while (j < mine.length - 1 && mine[j][0] < t) j++; if (Math.abs(mine[j][0] - t) > 40) continue; e += Math.min(200, Math.hypot(mine[j][2] - seen[k][2], mine[j][3] - seen[k][3])); n++; } if (n > 100 && e / n < best[0]) best = [e / n, s]; }
    const fixes = R.fix.map(f => f[1]);
    const sv = R.sv || []; const av = k => r(sv.reduce((a, x) => a + x[k], 0) / (sv.length || 1), 2);
    return { server: sv.length ? `rate ${av('rate')} tick ${av('tick')} ms worst ${Math.max(...sv.map(x => x.worst))} speed ${av('speed')}` : 'not reported', ping: `${r(q(R.ping, .5), 0)} (${r(q(R.ping, .05), 0)}-${r(q(R.ping, .95), 0)})`, fps: r(R.frames.length / secs, 0), slowestFrame: r(Math.max(...ft), 0), 'updates/s': r(R.arr.length / secs), gapMs: `mid ${r(q(gaps, .5), 0)} p95 ${r(q(gaps, .95), 0)} max ${r(Math.max(...gaps), 0)}`, 'KB/s': r(R.arr.reduce((a, x) => a + x[1], 0) / secs / 1000, 0), 'server speed': (() => { let a = 1e9, z = 0; for (const t of Object.values(R.truth)) { a = Math.min(a, t[0][0]); z = Math.max(z, t.at(-1)[0]); } return r((z - a) / secs, 2); })(), 'corrections/min over 3px': r(fixes.filter(f => f > 3).length / secs * 60), 'over 12px': r(fixes.filter(f => f > 12).length / secs * 60), biggestPull: r(Math.max(0, ...fixes), 0), friendLooksOldMs: best[1], self: (({ jumps, back, biggest }) => ({ jumps, back, biggest: r(biggest, 0) }))(smooth(R, R.me)), alive: R.alive }; });
  return res;
}
