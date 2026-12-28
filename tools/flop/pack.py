# รวมผลดิบจาก make.exe เป็นไฟล์เล็กใน flop/ ให้หน้าเว็บโหลดเฉพาะ flop ที่เจอ: python tools/flop/pack.py โฟลเดอร์ผลดิบ [โฟลเดอร์ปลายทาง]
# หนึ่งไฟล์ = แต้มสามใบเดียวกันทุกแบบดอก เรียง: ดอก แล้วแบบการเล่น (CASES) แล้วคนพูดก่อนกับคนพูดหลัง แล้วมือ (ตัวแทนของมือที่สลับดอกแล้วเหมือนกัน) อ่านด้วย js/flop.js
import itertools, os, sys
CASES = [('btn_2.5', 0), ('btn_7.5', 0), ('early_2.5', 0), ('early_7.5', 0), ('cold_2.5', 1), ('cold_7.5', 1), ('sb_2.5', 1), ('sb_7.5', 1), ('bb3_1', 1), ('bb3_3', 1), ('ip3_1', 0), ('ip3_3', 0)]
EDGES = [-.2, -.12, -.08, -.06, -.04, .04, .06, .08, .12, .2]  # ขอบของแต่ละระดับ เป็นส่วนของ pot (js/flop.js ต้องตรงกัน)
RANKS, PERM = '23456789TJQKA', list(itertools.permutations(range(4)))
swap = lambda c, p: (c & ~3) + p[c & 3]

def flops():
    for a in range(51, 1, -1):
        for b in range(a - 1, 0, -1):
            for c in range(b - 1, -1, -1):
                if all(sorted((swap(x, p) for x in (a, b, c)), reverse=True) >= [a, b, c] for p in PERM): yield a, b, c

def groups(board):
    """มือ 1,176 คู่ จัดกลุ่มที่สลับดอกแล้วเหมือนกัน ตัวแทน = ตัวแรกที่เจอ"""
    same = [p for p in PERM if {swap(c, p) for c in board} == set(board)]
    out, i = {}, 0
    for a in range(1, 52):
        for b in range(a):
            if a in board or b in board: continue
            key = min(tuple(sorted((swap(a, p), swap(b, p)), reverse=True)) for p in same)
            out.setdefault(key, []).append(i); i += 1
    return [out[k] for k in sorted(out)]

def level(x): return sum(x > e for e in EDGES)

def squeeze(l):
    """ค่าซ้ำติดกัน: ค่า+128 แล้วตามด้วยจำนวนครั้ง"""
    out = bytearray()
    for v, g in itertools.groupby(l):
        n = len(list(g))
        while n > 2: k = min(n, 255); out += bytes((v + 128, k)); n -= k
        out += bytes([v] * n)
    return bytes(out)

if __name__ == '__main__':
    raw, dest = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'flop'
    os.makedirs(dest, exist_ok=True)
    files, missing, count = {}, 0, [0] * 11
    for i, board in enumerate(flops()):
        name = ''.join(RANKS[c >> 2] for c in board); files.setdefault(name, bytearray()); gs = groups(board)
        for case, lead in CASES:
            path = f'{raw}/{case}/{i}.bin'
            if not os.path.exists(path): missing += 1; data = None
            else: data = [x - 256 if x > 127 else x for x in open(path, 'rb').read()]; assert len(data) == 1176 * 2 * (1 + lead), path
            for side in range(1 + lead):
                syms = []
                for g in gs:
                    if data is None: syms.append(60); continue
                    v = []
                    for model in (0, 1):
                        x = [data[(model * (1 + lead) + side) * 1176 + j] for j in g]; x = [y for y in x if y != -128]
                        v.append(sum(x) / len(x) / 400 if x else 0)
                    lo, hi = level(min(v)), level(max(v)); syms.append(lo * 11 + hi); count[lo] += 1
                files[name] += squeeze(syms)
    if missing and '--partial' not in sys.argv: sys.exit(f'ผลดิบยังไม่ครบ ขาด {missing} ไฟล์')
    print(len(files), 'files', sum(map(len, files.values())) // 1024, 'KB, missing', missing, 'lo levels', count)
    for n, b in files.items(): open(f'{dest}/{n}.bin', 'wb').write(b)
