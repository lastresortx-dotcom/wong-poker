# final.bin -> js/jam.js (เฉพาะขนาดชิปที่ใช้)
import struct,sys
P=sys.argv[1]; use=[int(x) for x in sys.argv[2].split(',')]; allS=use; H=169; f=memoryview(open(P+'/final.bin','rb').read()).cast('f'); p=0; D={}
for A in (0,1):
    for S in allS:
        for k in range(1,9):
            ev=list(f[p:p+H]); p+=2*H; rows=[ev]
            for i in range(k): rows.append(list(f[p:p+H])); p+=2*H
            D[A,S,k]=rows
assert p==len(f)
def ch(d): c=35+d; return chr(c+(c>=92))
def enc(v): q=max(0,min(8099,round(v*200)+4050)); return ch(q//90)+ch(q%90)
out=[]; lim=0
for A in (0,1):
    for S in use:
        for k in range(1,9):
            for r in D[A,S,k]: lim=max(lim,max(abs(x) for x in r)); out.append(''.join(enc(v) for v in r))
t=''.join(out); assert '"' not in t and '\\' not in t
open('js/jam.js','w',encoding='utf8',newline='\n').write('// ตาราง all-in หรือ fold คำนวณไว้ล่วงหน้า (Nash แก้ค่าด้วยการแจกจริง) หนึ่งค่า = สองตัวอักษร อ่านด้วย jamTable ใน train.js\nexport default "'+t+'";\n')
print('ตัวอักษร',len(t),'ค่าสูงสุด',round(lim,2))
