// คำนวณ equity ของไพ่ 169 แบบ สองคนและสามคน เก็บเป็นไฟล์ให้ตัวแก้ Nash ใช้
using System; using System.IO; using System.Threading; using System.Threading.Tasks; using System.Diagnostics;
static class Eq {
  public static readonly int[] RK={0,1,5,22,98,453,2031,8698,22854,83661,262349,636345,1479181}, SK={0,1,29,237};
  static short[] rankT=new short[7825760], flushT=new short[8192]; static sbyte[] suitT=new sbyte[237*7+1];
  static int Straight(int m){ for(int t=12;t>=4;t--) if(((m>>(t-4))&31)==31) return t; return (m&0x100f)==0x100f?3:-1; }
  static int Tops(int m,int n){ int v=0; for(int r=12;r>=0&&n>0;r--) if((m>>r&1)!=0){ v=v*13+r; n--; } while(n-->0) v*=13; return v; }
  // คะแนนเต็มแบบไม่คิด flush (cat*13^5 + kickers) แล้วค่อยย่อเป็นลำดับ
  static int Slow(int[] c){ int mask=0,four=-1,three=-1,p1=-1,p2=-1; for(int r=12;r>=0;r--){ if(c[r]>0) mask|=1<<r; if(c[r]==4){ if(four<0) four=r; } else if(c[r]==3&&three<0) three=r; else if(c[r]>=2){ if(p1<0) p1=r; else if(p2<0) p2=r; } }
    const int B=371293; if(four>=0) return 7*B+four*13+Tops(mask&~(1<<four),1); if(three>=0&&p1>=0) return 6*B+three*13+p1; int s=Straight(mask); if(s>=0) return 4*B+s; if(three>=0) return 3*B+three*169+Tops(mask&~(1<<three),2);
    if(p2>=0) return 2*B+(p1*13+p2)*13+Tops(mask&~(1<<p1|1<<p2),1); if(p1>=0) return B+p1*2197+Tops(mask&~(1<<p1),3); return Tops(mask,5); }
  public static void Build(){ var keys=new System.Collections.Generic.List<int>(); var vals=new System.Collections.Generic.List<int>(); var c=new int[13]; var seen=new System.Collections.Generic.HashSet<int>();
    Action<int,int,int> go=null; go=(r,left,key)=>{ if(r==13){ if(left==0){ if(!seen.Add(key)) throw new Exception("key ซ้ำ"); keys.Add(key); vals.Add(Slow(c)); } return; } for(int n=0;n<=4&&n<=left;n++){ c[r]=n; go(r+1,left-n,key+n*RK[r]); } c[r]=0; }; go(0,7,0);
    const int B=371293; var all=new System.Collections.Generic.SortedSet<int>(vals); var fl=new int[8192]; for(int m=0;m<8192;m++){ int k=0; for(int r=0;r<13;r++) k+=m>>r&1; if(k<5) {fl[m]=-1;continue;} int s=Straight(m); fl[m]=s>=0?8*B+s:5*B+Tops(m,5); all.Add(fl[m]); }
    var id=new System.Collections.Generic.Dictionary<int,short>(); short q=0; foreach(int v in all) id[v]=q++; for(int i=0;i<keys.Count;i++) rankT[keys[i]]=id[vals[i]]; for(int m=0;m<8192;m++) flushT[m]=fl[m]<0?(short)-1:id[fl[m]];
    for(int i=0;i<suitT.Length;i++) suitT[i]=-1; for(int a=0;a<=7;a++) for(int b=0;a+b<=7;b++) for(int d=0;a+b+d<=7;d++){ int e=7-a-b-d,k=a*SK[0]+b*SK[1]+d*SK[2]+e*SK[3]; sbyte f=a>4?(sbyte)0:b>4?(sbyte)1:d>4?(sbyte)2:e>4?(sbyte)3:(sbyte)-1; if(suitT[k]>=0&&suitT[k]!=f) throw new Exception("suit key ซ้ำ"); if(f>=0) suitT[k]=f; }
    Console.WriteLine("ลำดับมือไม่ซ้ำ "+q+" แบบ, multiset "+keys.Count); }
  // การ์ด = rank*4+suit
  public static int Ev(int br,int bs,int[] b,int x,int y){ int f=suitT[bs+SK[x&3]+SK[y&3]]; if(f<0) return rankT[br+RK[x>>2]+RK[y>>2]]; int m=0; for(int i=0;i<5;i++) if((b[i]&3)==f) m|=1<<(b[i]>>2); if((x&3)==f) m|=1<<(x>>2); if((y&3)==f) m|=1<<(y>>2); return flushT[m]; }
  public static int[][][] combos=new int[169][][];
  public static string Name(int k){ const string R="23456789TJQKA"; int a=12-k/13,b=12-k%13; return k/13==k%13?""+R[a]+R[a]:k/13<k%13?""+R[a]+R[b]+"s":""+R[b]+R[a]+"o"; }
  public static void Combos(){ for(int k=0;k<169;k++){ int i=12-k/13,j=12-k%13; var l=new System.Collections.Generic.List<int[]>(); for(int s=0;s<4;s++) for(int t=0;t<4;t++){ if(i==j){ if(s<t) l.Add(new[]{i*4+s,j*4+t}); } else if(i>j){ if(s==t) l.Add(new[]{i*4+s,j*4+t}); } else if(s!=t) l.Add(new[]{i*4+s,j*4+t}); } combos[k]=l.ToArray(); } }
  public class Rng{ ulong s; public Rng(ulong x){ s=x*0x9E3779B97F4A7C15UL+0x1234567; } public int Next(int n){ s^=s<<13; s^=s>>7; s^=s<<17; return (int)(((s>>32)*(ulong)n)>>32); } }
  static void Main(string[] a){ Console.OutputEncoding=System.Text.Encoding.UTF8; var sw=Stopwatch.StartNew(); string dir=a[0]; int boards=int.Parse(a[1]), tri=int.Parse(a[2]); Build(); Combos(); var po=new ParallelOptions{MaxDegreeOfParallelism=3};
    // สองคน: สุ่มกระดานร่วมกัน เทียบทุกคู่ combo
    var cls=new int[1326]; var c0=new int[1326]; var c1=new int[1326]; int n=0; for(int k=0;k<169;k++) foreach(var c in combos[k]){ cls[n]=k; c0[n]=c[0]; c1[n]=c[1]; n++; }
    var W=new double[169*169]; var N=new double[169*169]; int chunks=24; object lk=new object();
    Parallel.For(0,chunks,po,ch=>{ var rg=new Rng((ulong)ch+77); var w=new long[169*169]; var cn=new long[169*169]; var b=new int[5]; var ev=new int[1326]; var ix=new int[1326]; var mk=new ulong[1326]; for(int i=0;i<1326;i++) mk[i]=1UL<<c0[i]|1UL<<c1[i];
      for(int t=0;t<boards/chunks;t++){ ulong used=0; int br=0,bs=0; for(int i=0;i<5;i++){ int c; do c=rg.Next(52); while((used>>c&1)!=0); used|=1UL<<c; b[i]=c; br+=RK[c>>2]; bs+=SK[c&3]; } int m=0; for(int i=0;i<1326;i++) if((mk[i]&used)==0){ ix[m]=i; ev[m++]=Ev(br,bs,b,c0[i],c1[i]); }
        for(int i=0;i<m;i++){ int I=ix[i],ei=ev[i],row=cls[I]*169; ulong mi=mk[I]; for(int j=0;j<m;j++){ int J=ix[j]; if((mk[J]&mi)!=0) continue; int d=ei-ev[j],q=row+cls[J]; w[q]+=d>0?2:d==0?1:0; cn[q]++; } } }
      lock(lk) for(int i=0;i<w.Length;i++){ W[i]+=w[i]; N[i]+=cn[i]; } });
    var e2=new float[169*169]; for(int i=0;i<e2.Length;i++) e2[i]=(float)(W[i]/2/N[i]);
    using(var f=new BinaryWriter(File.Create(dir+"/eq2.bin"))) foreach(float x in e2) f.Write(x);
    Func<string,int> id=s=>{ for(int k=0;k<169;k++) if(Name(k)==s) return k; throw new Exception(s); };
    foreach(var p in new[]{"AA KK","AKs QQ","AKo QQ","AKo 22","AA 72o","JTs 22","A5s KK","AKo AQo","T9s AKo"}){ var z=p.Split(' '); Console.WriteLine(p+" "+(100*e2[id(z[0])*169+id(z[1])]).ToString("0.00")); }
    Console.WriteLine("สองคนเสร็จ "+sw.Elapsed.TotalSeconds.ToString("0.0")+" วิ");
    // สามคน: ทุกสามแบบ i<=j<=k สุ่มแยกกัน เก็บส่วนแบ่งของแต่ละคน
    var e3=new float[169*169*169]; long cnt=0; Parallel.For(0,169,po,x=>{ var rg=new Rng((ulong)x+991); var b=new int[5]; long local=0; for(int y=x;y<169;y++) for(int z=y;z<169;z++){ double sx=0,sy=0,sz=0; int ok=0,tryN=0; var X=combos[x]; var Y=combos[y]; var Z=combos[z];
        while(ok<tri&&tryN<tri*60){ tryN++; var p=X[rg.Next(X.Length)]; var q=Y[rg.Next(Y.Length)]; var r=Z[rg.Next(Z.Length)]; ulong u=1UL<<p[0]|1UL<<p[1], v=1UL<<q[0]|1UL<<q[1], w=1UL<<r[0]|1UL<<r[1]; if((u&v)!=0||(u&w)!=0||(v&w)!=0) continue; u|=v|w;
          int br=0,bs=0; for(int i=0;i<5;i++){ int c; do c=rg.Next(52); while((u>>c&1)!=0); u|=1UL<<c; b[i]=c; br+=RK[c>>2]; bs+=SK[c&3]; } int A=Ev(br,bs,b,p[0],p[1]),B=Ev(br,bs,b,q[0],q[1]),C=Ev(br,bs,b,r[0],r[1]),M=Math.Max(A,Math.Max(B,C)); int g=(A==M?1:0)+(B==M?1:0)+(C==M?1:0); if(A==M) sx+=1.0/g; if(B==M) sy+=1.0/g; if(C==M) sz+=1.0/g; ok++; }
        local+=ok; float fx=0,fy=0,fz=0; if(ok>0){ fx=(float)(sx/ok); fy=(float)(sy/ok); fz=(float)(sz/ok); } if(x==y&&ok>0){ fx=fy=(fx+fy)/2; } if(y==z&&ok>0){ if(x==y) fx=fy=fz=1f/3; else fy=fz=(fy+fz)/2; }
        e3[(x*169+y)*169+z]=e3[(x*169+z)*169+y]=fx; e3[(y*169+x)*169+z]=e3[(y*169+z)*169+x]=fy; e3[(z*169+x)*169+y]=e3[(z*169+y)*169+x]=fz; } Interlocked.Add(ref cnt,local); });
    using(var f=new BinaryWriter(new BufferedStream(File.Create(dir+"/eq3.bin"),1<<20))) foreach(float x in e3) f.Write(x);
    int aa=id("AA"),kk=id("KK"),qq=id("QQ"); Console.WriteLine("AA/KK/QQ "+e3[(aa*169+kk)*169+qq].ToString("0.000")+" "+e3[(kk*169+aa)*169+qq].ToString("0.000")+" "+e3[(qq*169+aa)*169+kk].ToString("0.000")); Console.WriteLine("สามคนเสร็จ "+cnt/1000000+"M รอบ "+sw.Elapsed.TotalSeconds.ToString("0.0")+" วิ"); }
}
