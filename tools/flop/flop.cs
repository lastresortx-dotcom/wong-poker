// คำนวณ GTO ของ flop ตัวต่อตัว: discounted CFR ทุกคู่ไพ่พร้อมกัน แต่ละรอบสุ่มไพ่ turn กับ river บางใบ เวียนจนครบทุกใบ (วิธีเดียวกับ js/river.js และ js/turn.js)
// ไพ่เป็นเลข 0-51 = แต้ม*4+ดอก (ดอกเรียง shdc) เหมือนใน js/  หน่วยเงินเป็น BB
using System; using System.Collections.Generic; using System.Numerics; using System.Runtime.InteropServices; using System.Linq;

public class Hand { public int a, b; public double w; }

public class Rules {
  public double pot, stack; public double[] flop = { 1 / 3.0, .75 }, later = { .75 }; // ขนาด bet เทียบกับ pot
  public int useT, useR; public bool lead = false; // คนพูดก่อน bet นำที่ flop ได้ไหม (คนที่แค่ call มาก่อน flop แทบไม่ทำ ตัดออกแล้วเร็วขึ้นมาก)
}

public class Node {
  public int who = -1, street, winner, id; public bool fold; public float[] c = new float[2]; public Node[] kids; public string[] acts; public double[] to; public Node next;
  public long off; public long size, bas; public int slots; public int[] seen; // ราก: size = ที่เก็บต่อหนึ่งชุดไพ่
}

public unsafe class Solver : IDisposable {
  const float SLIP = .002f, EPS = 1e-9f;
  public Node root; public int[] N = new int[4], M = new int[4]; // M = N ปัดขึ้นให้หาร 4 ลงตัว
  public byte*[] A = new byte*[4], B = new byte*[4]; public float*[] W = new float*[4]; short*[] same = new short*[4]; float*[] mask = new float*[4];
  // river: มือที่ยังเป็นไปได้ เรียงตามแต้ม ต่อหนึ่งกระดาน
  short*[] rIdx = new short*[4], rRank = new short*[4], rSame = new short*[4]; byte*[] rA = new byte*[4], rB = new byte*[4]; int*[] rN = new int*[4];
  int[] bid = new int[52 * 52]; int[] deck = new int[49], back = new int[52]; int[] board;
  float* store; long storeLen; float* arena; long top; const long ARENA = 1 << 22; List<IntPtr> mem = new List<IntPtr>(); float* card;
  public double pot; Random rnd; List<Node> roots = new List<Node>(); float up, old; bool train; int turns, rivers; int[] order; int next; int[][] rOrder = new int[52][]; int[] rNext = new int[52];
  public long bytes;

  void* Get(long n) { var p = Marshal.AllocHGlobal(new IntPtr(n + 64)); mem.Add(p); byte* q = (byte*)p; for (long i = 0; i < n + 64; i++) q[i] = 0; return q; }
  public void Dispose() { foreach (var p in mem) Marshal.FreeHGlobal(p); mem.Clear(); if (own && store != null) Marshal.FreeHGlobal((IntPtr)store); store = null; }
  bool own = true;

  static double Tidy(double n) { return n >= 10 ? Math.Round(n * 2) / 2 : Math.Round(n * 10) / 10; }

  // ---------- ต้นไม้ ----------
  Node Street(int street, double paid, double stack, Rules q, bool lead) {
    if (paid >= stack - 1e-6) { var e = End(street, paid, paid); if (street < 2) e.next = Street(street + 1, paid, stack, q, true); return e; }
    var r = Make(street, 0, paid, paid, paid, 0, stack, q, lead); r.slots = street == 0 ? 1 : street == 1 ? 49 : 49 * 49; r.seen = new int[r.slots]; roots.Add(r);
    long off = 0; Place(r, ref off); r.size = off; return r;
  }
  void Place(Node d, ref long off) { if (d.who < 0 || d.kids == null) return; d.off = off; off += 2L * d.kids.Length * M[d.who]; foreach (var k in d.kids) Place(k, ref off); }
  Node End(int street, double x, double y) { var e = new Node { street = street }; e.c[0] = (float)x; e.c[1] = (float)y; return e; }
  Node Make(int street, int who, double p0, double p1, double start, int raises, double stack, Rules q, bool lead) {
    var d = new Node { street = street, who = who }; d.c[0] = (float)p0; d.c[1] = (float)p1; double me = who == 0 ? p0 : p1, ot = who == 0 ? p1 : p0, now = q.pot + 2 * start;
    var acts = new List<string>(); var to = new List<double>(); var kids = new List<Node>();
    Func<double, int, Node> bet = (x, r) => Make(street, 1 - who, who == 0 ? x : p0, who == 0 ? p1 : x, start, r, stack, q, true);
    Func<double, Node> shut = x => { var e = End(street, x, x); if (street < 2) e.next = Street(street + 1, x, stack, q, who == 0 || raises == 0); return e; }; // คนพูดก่อนเป็นฝ่ายลงเงินล่าสุด หรือไม่มีใครลง = รอบหน้า bet นำได้
    if (me == ot) {
      acts.Add("check"); to.Add(me); kids.Add(who == 0 ? Make(street, 1, p0, p1, start, 0, stack, q, true) : shut(me));
      if (who == 1 || lead) foreach (var f in street == 0 ? q.flop : q.later) {
        double x = start + (f * now >= (stack - start) * .75 ? stack - start : Tidy(f * now)); if (to.Contains(x)) continue;
        acts.Add("bet"); to.Add(x); kids.Add(bet(x, 1)); if (x >= stack) break;
      }
    } else {
      var f = End(street, p0, p1); f.fold = true; f.winner = 1 - who; acts.Add("fold"); to.Add(me); kids.Add(f);
      acts.Add("call"); to.Add(ot); kids.Add(Shut2(street, who, ot, stack, q));
      if (ot < stack - 1e-6 && raises < 2) { double want = (ot - start) * 3, x = start + (want >= (stack - start) * .65 ? stack - start : Tidy(want)); acts.Add("raise"); to.Add(x); kids.Add(bet(x, raises + 1)); }
    }
    d.acts = acts.ToArray(); d.to = to.ToArray(); d.kids = kids.ToArray(); return d;
  }
  Node Shut2(int street, int caller, double x, double stack, Rules q) { var e = End(street, x, x); if (street < 2) e.next = Street(street + 1, x, stack, q, caller == 1); return e; } // คน call ไม่ bet นำรอบหน้า

  // ---------- เตรียมไพ่ ----------
  // hands[0], hands[1] = มือที่ใช้คำนวณ, hands[2], hands[3] = มือที่อยากรู้คำตอบ (ไม่ต้องอยู่ในช่วงมือก็ได้)
  public Solver(int[] board, List<Hand>[] hands, Rules q, int seed) {
    this.board = board; pot = q.pot; rnd = new Random(seed); int k = 0; for (int c = 0; c < 52; c++) if (Array.IndexOf(board, c) < 0) { back[c] = k; deck[k++] = c; }
    for (int i = 0; i < 4; i++) {
      int n = N[i] = hands[i].Count, m = M[i] = (n + 3) / 4 * 4; A[i] = (byte*)Get(m); B[i] = (byte*)Get(m); W[i] = (float*)Get(4 * m); mask[i] = (float*)Get(52L * m * 4);
      for (int j = 0; j < n; j++) { var h = hands[i][j]; A[i][j] = (byte)h.a; B[i][j] = (byte)h.b; W[i][j] = (float)h.w; for (int c = 0; c < 52; c++) mask[i][c * m + j] = h.a == c || h.b == c ? 0 : 1; }
    }
    var at = new int[4][]; for (int i = 0; i < 4; i++) { at[i] = Enumerable.Repeat(-1, 52 * 52).ToArray(); for (int j = 0; j < N[i]; j++) at[i][A[i][j] * 52 + B[i][j]] = j; }
    for (int i = 0; i < 4; i++) { same[i] = (short*)Get(2 * M[i]); var o = at[1 - (i & 1)]; for (int j = 0; j < N[i]; j++) same[i][j] = (short)o[A[i][j] * 52 + B[i][j]]; }
    int nb = 0; for (int x = 0; x < 49; x++) for (int y = x + 1; y < 49; y++) bid[deck[x] * 52 + deck[y]] = bid[deck[y] * 52 + deck[x]] = nb++;
    for (int i = 0; i < 4; i++) { long l = (long)nb * M[i]; rIdx[i] = (short*)Get(2 * l); rRank[i] = (short*)Get(2 * l); rSame[i] = (short*)Get(2 * l); rA[i] = (byte*)Get(l); rB[i] = (byte*)Get(l); rN[i] = (int*)Get(4 * nb); }
    var all = new List<int>(); int keysMax = N.Sum(); var key = new long[keysMax]; var pos = new int[2][]; for (int i = 0; i < 2; i++) pos[i] = new int[Math.Max(1, N[i])]; var seven = new int[7]; for (int i = 0; i < 3; i++) seven[i] = board[i];
    for (int x = 0; x < 49; x++) for (int y = x + 1; y < 49; y++) {
      int c = deck[x], d = deck[y], b = bid[c * 52 + d], n = 0; seven[3] = c; seven[4] = d;
      for (int i = 0; i < 4; i++) for (int j = 0; j < N[i]; j++) { int a1 = A[i][j], b1 = B[i][j]; if (a1 == c || a1 == d || b1 == c || b1 == d) continue; seven[5] = a1; seven[6] = b1; key[n++] = ((long)Score.Of(seven) << 20) | (uint)(i << 16) | (uint)j; }
      Array.Sort(key, 0, n); int rank = 0; long last = -1; var cnt = new int[4]; for (int i = 0; i < 2; i++) for (int j = 0; j < N[i]; j++) pos[i][j] = -1;
      for (int z = 0; z < n; z++) { long s = key[z] >> 20; if (s != last) { rank++; last = s; } int i = (int)(key[z] >> 16 & 3), j = (int)(key[z] & 0xffff), p = cnt[i]++; long o = (long)b * M[i] + p; rIdx[i][o] = (short)j; rRank[i][o] = (short)rank; rA[i][o] = A[i][j]; rB[i][o] = B[i][j]; if (i < 2) pos[i][j] = p; }
      for (int i = 0; i < 4; i++) { rN[i][b] = cnt[i]; for (int p = 0; p < cnt[i]; p++) { long o = (long)b * M[i] + p; int s = same[i][rIdx[i][o]]; rSame[i][o] = (short)(s < 0 ? -1 : pos[1 - (i & 1)][s]); } }
    }
    arena = (float*)Get(ARENA * 4); card = (float*)Get(52 * 4);
    root = Street(0, 0, q.stack, q, q.lead); long len = 0; foreach (var r in roots) { r.bas = len; len += r.size * r.slots; }
    storeLen = len; bytes = len * 4; store = (float*)Marshal.AllocHGlobal(new IntPtr(len * 4 + 64)); for (long i = 0; i < len; i++) store[i] = 0;
    order = (int[])deck.Clone(); foreach (var c in deck) rOrder[c] = deck.Where(x => x != c).ToArray();
    if (q.useT > 0) { order = Spread(deck, q.useT); foreach (var c in deck) rOrder[c] = Spread(rOrder[c], q.useR); } look = rOrder[deck[0]].Length;
  }

  // หยิบไพ่กระจายทั่วทุกแต้มและทุกดอก
  int[] Spread(int[] l, int k) { double at = rnd.NextDouble(), each = l.Length / (double)k; var s = l.OrderBy(c => c >> 2).ThenBy(c => rnd.Next()).ToArray(); return Enumerable.Range(0, k).Select(i => s[Math.Min(l.Length - 1, (int)((i + at) * each))]).ToArray(); }

  // ---------- ปลายทาง ----------
  // s = ชุดมือของเรา, o = ของเขา  น้ำหนักรวมของมือเขาที่อยู่ร่วมกับมือเราแต่ละมือได้ คูณ gain
  void Versus(byte* a, byte* b, short* sm, int n, byte* oa, byte* ob, int m, float* r, float gain, float* v) {
    float* k = card; for (int i = 0; i < 52; i++) k[i] = 0; float all = 0;
    for (int j = 0; j < m; j++) { float x = r[j]; all += x; k[oa[j]] += x; k[ob[j]] += x; }
    for (int i = 0; i < n; i++) { float x = all - k[a[i]] - k[b[i]]; int s = sm[i]; if (s >= 0) x += r[s]; v[i] = x * gain; }
  }
  void Show(int s, int b, float* r, float c, float* v) {
    int o = 1 - (s & 1), n = rN[s][b], m = rN[o][b]; long p = (long)b * M[s], q = (long)b * M[o]; byte* a1 = rA[s] + p, b1 = rB[s] + p, a2 = rA[o] + q, b2 = rB[o] + q; short* k1 = rRank[s] + p, k2 = rRank[o] + q; float half = (float)(pot / 2), swing = half + c; float* k = card;
    Versus(a1, b1, rSame[s] + p, n, a2, b2, m, r, half, v);
    for (int i = 0; i < 52; i++) k[i] = 0; float all = 0; int j = 0;
    for (int i = 0; i < n; i++) { short x = k1[i]; for (; j < m && k2[j] < x; j++) { float y = r[j]; all += y; k[a2[j]] += y; k[b2[j]] += y; } v[i] += swing * (all - k[a1[i]] - k[b1[i]]); }
    for (int i = 0; i < 52; i++) k[i] = 0; all = 0; j = m - 1;
    for (int i = n - 1; i >= 0; i--) { short x = k1[i]; for (; j >= 0 && k2[j] > x; j--) { float y = r[j]; all += y; k[a2[j]] += y; k[b2[j]] += y; } v[i] -= swing * (all - k[a1[i]] - k[b1[i]]); }
  }

  // ---------- เดินต้นไม้ ----------
  static void Zero(float* p, int n) { for (int i = 0; i < n; i += 4) *(Vector4*)(p + i) = Vector4.Zero; }
  float* data; // ชุดข้อมูลของไพ่ชุดปัจจุบัน
  int cardT, cardR, B5;
  bool best;

  // แผนจาก regret (ตอนฝึก) หรือแผนเฉลี่ย (ตอนอ่านคำตอบ)
  void Plan(float* src, int acts, int m, float* now) {
    var e = new Vector4(EPS);
    if (acts == 2) for (int i = 0; i < m; i += 4) { var x = Vector4.Max(*(Vector4*)(src + i), Vector4.Zero) + e; var y = Vector4.Max(*(Vector4*)(src + m + i), Vector4.Zero) + e; var t = x + y; *(Vector4*)(now + i) = x / t; *(Vector4*)(now + m + i) = y / t; }
    else for (int i = 0; i < m; i += 4) { var t = Vector4.Zero; for (int k = 0; k < acts; k++) { var x = Vector4.Max(*(Vector4*)(src + k * m + i), Vector4.Zero) + e; *(Vector4*)(now + k * m + i) = x; t += x; } for (int k = 0; k < acts; k++) *(Vector4*)(now + k * m + i) /= t; }
  }

  void Walk(Node d, int me, float* mine, float* theirs, float* v) {
    int st = d.street, o = 1 - (me & 1), n = M[me], m = M[o];
    if (d.who < 0) {
      if (st == 2) {
        if (d.fold) { long p = (long)B5 * M[me], q = (long)B5 * M[o]; Versus(rA[me] + p, rB[me] + p, rSame[me] + p, rN[me][B5], rA[o] + q, rB[o] + q, rN[o][B5], theirs, Gain(d, me & 1), v); }
        else Show(me, B5, theirs, d.c[0], v);
      } else if (d.fold) Versus(A[me], B[me], same[me], N[me], A[o], B[o], N[o], theirs, Gain(d, me & 1), v);
      else if (st == 0) DealTurn(d.next, me, mine, theirs, v); else DealRiver(d.next, me, mine, theirs, v);
      return;
    }
    long mark = top; int w = d.who, K = d.kids.Length, mw = M[w]; bool ours = w == (me & 1); float* reg = data + d.off, sum = reg + K * mw;
    if (ours && !train) { // เราเลือกทางที่ดีที่สุดทุกมือ หรือเล่นตามแผนเฉลี่ย
      float* u = arena + top; top += n; float* now = null; if (!best) { now = arena + top; top += K * mw; Plan(sum, K, mw, now); }
      for (int k = 0; k < K; k++) { Walk(d.kids[k], me, null, theirs, u);
        if (best) { if (k == 0) for (int i = 0; i < n; i += 4) *(Vector4*)(v + i) = *(Vector4*)(u + i); else for (int i = 0; i < n; i += 4) *(Vector4*)(v + i) = Vector4.Max(*(Vector4*)(v + i), *(Vector4*)(u + i)); }
        else { if (k == 0) Zero(v, n); for (int i = 0; i < n; i += 4) *(Vector4*)(v + i) += *(Vector4*)(u + i) * *(Vector4*)(now + k * mw + i); } }
      top = mark; return;
    }
    float* plan = arena + top; top += K * mw; Plan(train ? reg : sum, K, mw, plan); float* reach = arena + top; top += mw;
    if (!ours) {
      float* u = arena + top; top += n; Zero(v, n); var slip = new Vector4(train ? SLIP : 0);
      for (int k = 0; k < K; k++) { float* pk = plan + k * mw; for (int i = 0; i < mw; i += 4) *(Vector4*)(reach + i) = *(Vector4*)(theirs + i) * (*(Vector4*)(pk + i) + slip);
        Walk(d.kids[k], me, mine, reach, u); for (int i = 0; i < n; i += 4) *(Vector4*)(v + i) += *(Vector4*)(u + i); }
      top = mark; return;
    }
    float* us = arena + top; top += K * n; Zero(v, n);
    for (int k = 0; k < K; k++) { float* pk = plan + k * mw, u = us + k * n; for (int i = 0; i < mw; i += 4) *(Vector4*)(reach + i) = *(Vector4*)(mine + i) * *(Vector4*)(pk + i);
      Walk(d.kids[k], me, reach, theirs, u); for (int i = 0; i < n; i += 4) *(Vector4*)(v + i) += *(Vector4*)(u + i) * *(Vector4*)(pk + i); }
    var vu = new Vector4(up); var vo = new Vector4(old); var hf = new Vector4(.5f);
    for (int k = 0; k < K; k++) { float* pk = plan + k * mw, u = us + k * n, rg = reg + k * mw, sm = sum + k * mw;
      for (int i = 0; i < n; i += 4) { var r = *(Vector4*)(rg + i) + *(Vector4*)(u + i) - *(Vector4*)(v + i); *(Vector4*)(rg + i) = Vector4.Max(r, Vector4.Zero) * vu + Vector4.Min(r, Vector4.Zero) * hf; *(Vector4*)(sm + i) = *(Vector4*)(sm + i) * vo + *(Vector4*)(mine + i) * *(Vector4*)(pk + i); } }
    top = mark;
  }
  float Gain(Node d, int me) { return d.winner == me ? (float)pot + d.c[1 - me] : -d.c[me]; }

  void Pace(Node r, int slot, int me) { if (!train) return; if (me == 0 || r.seen[slot] == 0) r.seen[slot]++; double x = r.seen[slot], y = x * Math.Sqrt(x); up = (float)(y / (y + 1)); old = (float)((x / (x + 1)) * (x / (x + 1))); }

  void DealTurn(Node r, int me, float* mine, float* theirs, float* v) {
    int o = 1 - (me & 1), n = M[me], m = M[o], K = train ? turns : order.Length; long mark = top; float* th = arena + top; top += m; float* mi = arena + top; top += M[me]; float* u = arena + top; top += n; Zero(v, n);
    float* keep = data; float su = up, so = old; var part = new Vector4((float)(49.0 / K / 45)); if (tNow == null) tNow = new int[49];
    for (int z = 0; z < K; z++) { int c = train ? tNow[z] : order[z]; cardT = c; float* mo = mask[o] + c * m, mm = mask[me] + c * n;
      for (int i = 0; i < m; i += 4) *(Vector4*)(th + i) = *(Vector4*)(theirs + i) * *(Vector4*)(mo + i);
      if (train) for (int i = 0; i < n; i += 4) *(Vector4*)(mi + i) = *(Vector4*)(mine + i) * *(Vector4*)(mm + i);
      if (r.who >= 0) { data = store + r.bas + r.size * back[c]; Pace(r, back[c], me); }
      Walk(r, me, mi, th, u); for (int i = 0; i < n; i += 4) *(Vector4*)(v + i) += *(Vector4*)(u + i) * *(Vector4*)(mm + i) * part; }
    data = keep; up = su; old = so; top = mark;
  }
  int[] tNow; int[][] rNow = new int[52][];
  public int look = 48; // ตอนอ่านคำตอบ ใช้ไพ่ river กี่ใบต่อ turn
  void DealRiver(Node r, int me, float* mine, float* theirs, float* v) {
    int o = 1 - (me & 1), n = M[me], t0 = cardT, K = train ? rivers : look; long mark = top; float* th = arena + top; top += M[o]; float* mi = arena + top; top += n; float* u = arena + top; top += n; Zero(v, n);
    float* keep = data; float su = up, so = old; float part = (float)(48.0 / K / 44); int[] l = train ? rNow[t0] : rOrder[t0];
    for (int z = 0; z < K; z++) { int c = l[z], b = bid[t0 * 52 + c]; cardR = c; B5 = b; short* io = rIdx[o] + (long)b * M[o], im = rIdx[me] + (long)b * n; int no = rN[o][b], nm = rN[me][b];
      for (int i = no; i < M[o] && i < no + 4; i++) th[i] = 0; for (int i = 0; i < no; i++) th[i] = theirs[io[i]];
      if (train) { for (int i = nm; i < n; i++) mi[i] = 0; for (int i = 0; i < nm; i++) mi[i] = mine[im[i]]; }
      if (r.who >= 0) { int slot = back[t0] * 49 + back[c]; data = store + r.bas + r.size * slot; Pace(r, slot, me); }
      Walk(r, me, mi, th, u); for (int i = 0; i < nm; i++) v[im[i]] += u[i] * part; }
    data = keep; up = su; old = so; top = mark; cardT = t0;
  }

  void Mix(int[] l) { for (int i = l.Length - 1; i > 0; i--) { int j = rnd.Next(i + 1), x = l[i]; l[i] = l[j]; l[j] = x; } }
  public void Run(int rounds, int turns, int rivers) {
    this.turns = turns; this.rivers = rivers; if (tNow == null) tNow = new int[49]; float* v = arena; train = true;
    for (int z = 0; z < rounds; z++) {
      for (int i = 0; i < turns; i++) { if (next == 0) Mix(order); int c = tNow[i] = order[next]; next = (next + 1) % order.Length; if (rNow[c] == null) rNow[c] = new int[48]; for (int j = 0; j < rivers; j++) { if (rNext[c] == 0) Mix(rOrder[c]); rNow[c][j] = rOrder[c][rNext[c]]; rNext[c] = (rNext[c] + 1) % rOrder[c].Length; } }
      // ใบที่ถูกหยิบซ้ำในรอบเดียวไม่มีผลเสีย แค่ฝึกสองครั้ง
      for (int me = 0; me < 2; me++) { top = M[me]; data = store + root.bas; Pace(root, 0, me); Walk(root, me, W[me], W[1 - me], v); }
    }
    train = false;
  }
  // น้ำหนักรวมของคู่มือที่อยู่ร่วมกันได้
  double Norm() { float* v = arena; Versus(A[0], B[0], same[0], N[0], A[1], B[1], N[1], W[1], 1, v); double t = 0; for (int i = 0; i < N[0]; i++) t += W[0][i] * v[i]; return t; }
  public double Value(int me, bool br) { best = br; train = false; top = M[me]; data = store + root.bas; Walk(root, me, null, W[1 - me], arena); double t = 0; for (int i = 0; i < N[me]; i++) t += W[me][i] * arena[i]; best = true; return t / Norm(); }
  // ยังโดนเอาเปรียบได้กี่ส่วนของ pot
  public double Leak() { return (Value(0, true) + Value(1, true) - pot) / 2 / pot; }

  // EV ของแต่ละทาง (BB ต่อมือ) ของทุกมือในชุด set ที่จุด d ซึ่งมาถึงด้วย path  และ how = สัดส่วนที่ GTO เลือก (เฉพาะมือที่อยู่ในช่วงคำนวณ)
  public float[][] Look(int set, int[] path, bool br, out Node at) {
    best = br; train = false; int o = 1 - (set & 1); top = 0; float* th = arena; top += M[o]; for (int i = 0; i < M[o]; i++) th[i] = W[o][i]; Node d = root; data = store + root.bas;
    foreach (int a in path) { if (d.who == o) { int K = d.kids.Length; float* now = arena + top; Plan(data + d.off + K * M[o], K, M[o], now); for (int i = 0; i < M[o]; i++) th[i] *= now[a * M[o] + i]; } d = d.kids[a]; }
    var all = new float[M[set]]; fixed (float* p = all) Versus(A[set], B[set], same[set], N[set], A[o], B[o], N[o], th, 1, p); var res = new float[d.kids.Length][]; float* v = arena + top; top += M[set];
    for (int k = 0; k < res.Length; k++) { Walk(d.kids[k], set, null, th, v); res[k] = new float[N[set]]; for (int i = 0; i < N[set]; i++) res[k][i] = all[i] > 1e-9 ? v[i] / all[i] : float.NaN; }
    best = true; at = d; return res;
  }
  public float[][] How(int me, Node d) { int K = d.kids.Length; top = 0; Plan(store + root.bas + d.off + K * M[me], K, M[me], arena); var r = new float[K][]; for (int k = 0; k < K; k++) { r[k] = new float[N[me]]; for (int i = 0; i < N[me]; i++) r[k][i] = arena[k * M[me] + i]; } return r; }
}

// แต้มของไพ่ 5-7 ใบ มากกว่า = ดีกว่า
public static class Score {
  static int[] str = new int[8192], five = new int[8192];
  static Score() { for (int m = 0; m < 8192; m++) { int s = 0; for (int h = 12; h >= 4 && s == 0; h--) if ((m >> (h - 4) & 31) == 31) s = h + 1; if (s == 0 && (m & 0x100f) == 0x100f) s = 4; str[m] = s; int k = 0, n = 0; for (int r = 12; r >= 0 && n < 5; r--) if ((m >> r & 1) != 0) { k = k * 16 + r; n++; } while (n++ < 5) k *= 16; five[m] = k; } }
  public static unsafe int Of(int[] c) {
    int* n = stackalloc int[13]; int* s = stackalloc int[4]; int* sn = stackalloc int[4]; for (int i = 0; i < 13; i++) n[i] = 0; for (int i = 0; i < 4; i++) s[i] = sn[i] = 0; int m = 0;
    for (int i = 0; i < c.Length; i++) { int r = c[i] >> 2, u = c[i] & 3; n[r]++; s[u] |= 1 << r; sn[u]++; m |= 1 << r; }
    int fl = -1; for (int i = 0; i < 4; i++) if (sn[i] >= 5) fl = s[i];
    if (fl >= 0 && str[fl] > 0) return 8 << 20 | str[fl];
    int q = -1, t = -1, p = -1, p2 = -1, t2 = -1; for (int r = 12; r >= 0; r--) { if (n[r] == 4) q = r; else if (n[r] == 3) { if (t < 0) t = r; else t2 = r; } else if (n[r] == 2) { if (p < 0) p = r; else if (p2 < 0) p2 = r; } }
    if (q >= 0) return 7 << 20 | q << 4 | Hi(m & ~(1 << q)); 
    if (t >= 0 && (t2 >= 0 || p >= 0)) return 6 << 20 | t << 4 | Math.Max(t2, p);
    if (fl >= 0) return 5 << 20 | five[fl];
    if (str[m] > 0) return 4 << 20 | str[m];
    if (t >= 0) { int x = m & ~(1 << t), a = Hi(x), b = Hi(x & ~(1 << a)); return 3 << 20 | t << 8 | a << 4 | b; }
    if (p2 >= 0) return 2 << 20 | p << 8 | p2 << 4 | Hi(m & ~(1 << p) & ~(1 << p2));
    if (p >= 0) { int x = m & ~(1 << p), a = Hi(x); x &= ~(1 << a); int b = Hi(x); x &= ~(1 << b); return 1 << 20 | p << 12 | a << 8 | b << 4 | Hi(x); }
    return five[m];
  }
  static int Hi(int m) { for (int r = 12; r >= 0; r--) if ((m >> r & 1) != 0) return r; return 0; }
}
