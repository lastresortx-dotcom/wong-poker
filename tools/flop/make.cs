// รันทุก flop (1,755 แบบ) ของทุกแบบการเล่นก่อน flop แล้วเก็บผลดิบ หยุดกลางทางแล้วรันใหม่จะทำต่อจากเดิม
// make.exe ranges.txt โฟลเดอร์ผล จำนวนเธรด [แบบ,แบบ] [ทำกี่ flop]
using System; using System.Collections.Generic; using System.Globalization; using System.IO; using System.Linq; using System.Runtime.InteropServices; using System.Threading;
public class Case { public string name; public double pot, spr; public bool lead; public int rounds; public string Dir { get { return name + "_" + spr.ToString(CultureInfo.InvariantCulture); } } }
static class Make {
  const int MOST = 160;
  [DllImport("kernel32.dll")] static extern uint SetThreadExecutionState(uint f);
  // lead = คนพูดก่อนเป็นคน raise ก่อน flop จึง bet นำได้  spr = ชิปที่เหลือเป็นกี่เท่าของ pot
  static readonly Case[] CASES = {
    new Case { name = "btn", pot = 5.9, spr = 2.5, rounds = 120 }, new Case { name = "btn", pot = 5.9, spr = 7.5, rounds = 160 },
    new Case { name = "early", pot = 5.9, spr = 2.5, rounds = 120 }, new Case { name = "early", pot = 5.9, spr = 7.5, rounds = 160 },
    new Case { name = "cold", pot = 6.9, spr = 2.5, rounds = 120, lead = true }, new Case { name = "cold", pot = 6.9, spr = 7.5, rounds = 160, lead = true },
    new Case { name = "sb", pot = 7, spr = 2.5, rounds = 120, lead = true }, new Case { name = "sb", pot = 7, spr = 7.5, rounds = 160, lead = true },
    new Case { name = "bb3", pot = 19.5, spr = 1, rounds = 120, lead = true }, new Case { name = "bb3", pot = 19.5, spr = 3, rounds = 120, lead = true },
    new Case { name = "ip3", pot = 16.5, spr = 1, rounds = 120 }, new Case { name = "ip3", pot = 16.5, spr = 3, rounds = 120 },
  };
  static int Kind(int a, int b) { int hi = 12 - (a >> 2), lo = 12 - (b >> 2); return (a & 3) == (b & 3) ? hi * 13 + lo : lo * 13 + hi; }
  public static List<Hand> All(double[] r, int[] bd, double min) { var l = new List<Hand>(); for (int a = 1; a < 52; a++) for (int b = 0; b < a; b++) if (Array.IndexOf(bd, a) < 0 && Array.IndexOf(bd, b) < 0) { double w = r == null ? 1 : r[Kind(a, b)]; if (w > min) l.Add(new Hand { a = a, b = b, w = w }); } return l; }
  static List<Hand> Thin(List<Hand> l, int most, int[] bd, Random rnd) { if (l.Count <= most) return l; double each = l.Sum(x => x.w) / most, at = rnd.NextDouble(); var o = new List<Hand>(); foreach (var x in l.OrderBy(h => Score.Of(new[] { h.a, h.b, bd[0], bd[1], bd[2] })).ThenBy(h => rnd.Next())) { if (x.w >= each) { o.Add(x); continue; } at += x.w / each; if (at >= 1) { at--; o.Add(new Hand { a = x.a, b = x.b, w = each }); } } return o; }
  // flop ที่ต่างกันจริง: แต้มมากไปน้อย ดอกสลับกันได้ เอาตัวแทนที่เลขน้อยสุด
  static readonly int[][] PERM = (from a in Enumerable.Range(0, 4) from b in Enumerable.Range(0, 4) from c in Enumerable.Range(0, 4) from d in Enumerable.Range(0, 4) where new[] { a, b, c, d }.Distinct().Count() == 4 select new[] { a, b, c, d }).ToArray();
  static int Code(int[] f, int[] p) { var x = f.Select(c => (c & ~3) + p[c & 3]).OrderByDescending(c => c).ToArray(); return x[0] * 2704 + x[1] * 52 + x[2]; }
  public static List<int[]> Flops() { var l = new List<int[]>(); for (int a = 51; a > 1; a--) for (int b = a - 1; b > 0; b--) for (int c = b - 1; c >= 0; c--) { var f = new[] { a, b, c }; int me = a * 2704 + b * 52 + c; if (PERM.All(p => Code(f, p) >= me)) l.Add(f); } return l; }
  static sbyte Pack(double x) { return double.IsNaN(x) ? (sbyte)-128 : (sbyte)Math.Max(-127, Math.Min(127, Math.Round(x * 400))); } // หน่วยละ 0.25% ของ pot
  static byte[] Solve(Case q, int[] bd, double[][][] ranges) {
    var o = new MemoryStream(); var all = All(null, bd, 0); // ผลเรียงตาม: แน่น/หลวม แล้วเป็นคนพูดก่อน (ถ้า bet นำได้) แล้วคนพูดหลังเมื่ออีกคน check  ค่า = EV bet ที่ดีสุด ลบ EV check
    for (int m = 0; m < 2; m++) {
      var rnd = new Random(bd[0] * 2704 + bd[1] * 52 + bd[2] + m); var r = ranges[m]; var none = new List<Hand>();
      using (var s = new Solver(bd, new[] { Thin(All(r[0], bd, .02), MOST, bd, rnd), Thin(All(r[1], bd, .02), MOST, bd, rnd), q.lead ? all : none, all }, new Rules { pot = q.pot, stack = q.pot * q.spr, lead = q.lead, useT = 49, useR = 6 }, rnd.Next())) {
        s.Run(q.rounds, 12, 6);
        for (int side = q.lead ? 0 : 1; side < 2; side++) { Node at; var ev = s.Look(2 + side, side == 0 ? new int[0] : new[] { 0 }, true, out at); for (int i = 0; i < all.Count; i++) o.WriteByte((byte)Pack((ev.Skip(1).Max(x => x[i]) - ev[0][i]) / q.pot)); }
      }
    }
    return o.ToArray();
  }
  static void Main(string[] a) {
    var table = File.ReadAllLines(a[0]).Where(l => l.Length > 0).Select(l => l.Split(' ')).GroupBy(l => l[0]).ToDictionary(g => g.Key, g => g.OrderBy(l => l[1]).Select(l => l.Skip(2).Select(x => x.Split(',').Select(y => double.Parse(y, CultureInfo.InvariantCulture)).ToArray()).ToArray()).ToArray());
    var flops = Flops(); if (flops.Count != 1755) throw new Exception("flop " + flops.Count); var pick = a.Length > 3 ? a[3].Split(',') : null; int most = a.Length > 4 ? int.Parse(a[4]) : 1755; var mix = new Random(3); var order = Enumerable.Range(0, 1755).OrderBy(x => mix.Next()).Take(most).ToArray(); // สุ่มลำดับ เวลาที่เหลือจะประเมินได้ตรง
    var jobs = new Queue<Tuple<Case, int>>(); foreach (var q in CASES) if (pick == null || pick.Contains(q.name) || pick.Contains(q.Dir)) { Directory.CreateDirectory(Path.Combine(a[1], q.Dir)); foreach (int i in order) if (!File.Exists(Path.Combine(a[1], q.Dir, i + ".bin"))) jobs.Enqueue(Tuple.Create(q, i)); }
    int total = jobs.Count, done = 0; var clock = System.Diagnostics.Stopwatch.StartNew(); SetThreadExecutionState(0x80000001); // กันเครื่อง sleep เฉพาะตอนโปรแกรมนี้ทำงาน
    System.Diagnostics.Process.GetCurrentProcess().PriorityClass = System.Diagnostics.ProcessPriorityClass.BelowNormal; // ให้งานอื่นในเครื่องได้ใช้ก่อน
    var ts = Enumerable.Range(0, int.Parse(a[2])).Select(_ => new Thread(() => {
      for (;;) {
        Tuple<Case, int> j; lock (jobs) { if (jobs.Count == 0) return; j = jobs.Dequeue(); }
        var clk = System.Diagnostics.Stopwatch.StartNew(); var res = Solve(j.Item1, flops[j.Item2], table[j.Item1.name]); var path = Path.Combine(a[1], j.Item1.Dir, j.Item2 + ".bin"); File.WriteAllBytes(path + ".tmp", res); File.Move(path + ".tmp", path);
        lock (jobs) { done++; if (total < 100 || done % 50 == 0 || done == total) { Console.WriteLine("{0:HH:mm:ss} {1} {2}/{3} {4:F1}s left {5:F1}h", DateTime.Now, j.Item1.Dir, done, total, clk.Elapsed.TotalSeconds, clock.Elapsed.TotalHours / done * (total - done)); Console.Out.Flush(); } }
      }
    }, 1 << 24)).ToList();
    ts.ForEach(t => t.Start()); ts.ForEach(t => t.Join()); Console.WriteLine("done");
  }
}
