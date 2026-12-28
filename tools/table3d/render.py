# ปั้นและเรนเดอร์โต๊ะสามมิติด้วย Blender (ไม่ต้องเปิดโปรแกรม): python render.py leather|marble โฟลเดอร์ผลลัพธ์
# ติดตั้งก่อน: pip install bpy==5.2.6 pillow (ใช้ Python 3.13) แล้วรัน pack.py ต่อเพื่อทำไฟล์ใน table/
# โต๊ะเป็นสี่เหลี่ยมมุมมน แสงขนานเท่ากันทุกจุด ช่วงตรงจึงซ้ำหรือยืดได้พอดีเมื่อ themes.css ตัดภาพเป็น 9 ช่อง
import bpy, math, os, sys
from mathutils import Vector
name=sys.argv[1]; OUT=os.path.abspath(sys.argv[2]); pct=100; spp=40
S=bpy.data; bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene; sc.render.engine='CYCLES'; c=sc.cycles
c.samples=spp; c.use_denoising=True; c.max_bounces=6; c.use_adaptive_sampling=True; c.adaptive_threshold=.03
sc.render.threads_mode='FIXED'; sc.render.threads=os.cpu_count() or 4
sc.render.resolution_x=1170; sc.render.resolution_y=2100; sc.render.resolution_percentage=pct
sc.view_settings.view_transform='AgX'; sc.view_settings.look='AgX - Medium High Contrast'
def hx(h):
  h=h.lstrip('#'); v=[int(h[i:i+2],16)/255 for i in (0,2,4)]
  return tuple((x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4) for x in v)+(1,)
def mat(n,col,rough=.5,metal=0,bump=None,mix=None,**kw):
  """bump=(kind,scale,strength[,stretch]) mix=(kind,col2,scale,stretch,lo,hi)"""
  m=S.materials.new(n); m.use_nodes=True; t=m.node_tree; b=t.nodes['Principled BSDF']; L=t.links.new
  b.inputs['Base Color'].default_value=hx(col); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
  for k,v in kw.items(): b.inputs[k].default_value=v
  co=t.nodes.new('ShaderNodeTexCoord')
  def tex(kind,scale,stretch=(1,1,1),dist=0):
    mp=t.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=stretch; L(co.outputs['Object'],mp.inputs[0])
    if kind=='voronoi':
      n=t.nodes.new('ShaderNodeTexVoronoi'); o='Distance'
    else:
      n=t.nodes.new('ShaderNodeTexNoise'); n.inputs['Detail'].default_value=8; n.inputs['Distortion'].default_value=dist; o=0
    n.inputs['Scale'].default_value=scale; L(mp.outputs[0],n.inputs['Vector']); return n.outputs[o]
  if mix:
    kind,c2,sca,st,lo,hi,dist=mix; r=t.nodes.new('ShaderNodeValToRGB')
    r.color_ramp.elements[0].position=lo; r.color_ramp.elements[1].position=hi
    r.color_ramp.elements[0].color=hx(col); r.color_ramp.elements[1].color=hx(c2)
    o=tex('noise',sca,st,dist)
    if kind=='vein':
      e=r.color_ramp.elements.new(min(1,hi+(hi-lo))); e.color=hx(col)
    L(o,r.inputs[0]); L(r.outputs[0],b.inputs['Base Color'])
  if bump:
    kind,sca,stg=bump[:3]; bp=t.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value=stg; bp.inputs['Distance'].default_value=.02
    L(tex(kind,sca,bump[3] if len(bump)>3 else (1,1,1)),bp.inputs['Height']); L(bp.outputs[0],b.inputs['Normal'])
  return m
def emit(n,col,s):
  m=mat(n,col); b=m.node_tree.nodes['Principled BSDF']; b.inputs['Emission Color'].default_value=hx(col); b.inputs['Emission Strength'].default_value=s; return m
def sweep(n,prof,R,H,m,cap=False,z0=0):
  v=[];f=[];k=len(pts(R,H))
  for d,z in prof: v+=[(x,y,z+z0) for x,y in pts(R-d,H)]
  for i in range(len(prof)-1):
    for j in range(k): a=i*k+j; b=i*k+(j+1)%k; f.append((a,b,b+k,a+k))
  if cap: f.append(tuple(range((len(prof)-1)*k,len(prof)*k)))
  me=S.meshes.new(n); me.from_pydata(v,[],f); me.materials.append(m)
  for p in me.polygons: p.use_smooth=True
  o=S.objects.new(n,me); sc.collection.objects.link(o)
  me.set_sharp_from_angle(angle=math.radians(40)); return o
def arc(cx,cz,rx,rz,a0,a1,n=14): # degrees; d grows inward
  return [(cx-rx*math.cos(math.radians(a0+(a1-a0)*i/n)),cz+rz*math.sin(math.radians(a0+(a1-a0)*i/n))) for i in range(n+1)]
def tube(d,z,r): return arc(d,z,r,r,0,360,12)
def ball(m):
  bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=12,radius=1); o=bpy.context.object; o.data.materials.append(m); bpy.ops.object.shade_smooth(); me=o.data; S.objects.remove(o); return me
def cyl(x,y,z,r,d,m,bev=0,rot=None):
  bpy.ops.mesh.primitive_cylinder_add(vertices=64,radius=r,depth=d,location=(x,y,z)); o=bpy.context.object; o.data.materials.append(m)
  if bev: b=o.modifiers.new('b','BEVEL'); b.width=bev; b.segments=4
  bpy.ops.object.shade_smooth_by_angle(angle=.7); return o
def floor(m,z):
  bpy.ops.mesh.primitive_plane_add(size=60,location=(0,0,z)); bpy.context.object.data.materials.append(m)
def world(col,s):
  w=S.worlds.new('w'); sc.world=w; w.use_nodes=True; b=w.node_tree.nodes['Background']; b.inputs[0].default_value=hx(col); b.inputs[1].default_value=s
def cam(tilt,dist=None,lens=50,ty=0,ortho=None):
  k=S.cameras.new('c'); o=S.objects.new('c',k); sc.collection.objects.link(o); sc.camera=o; k.sensor_fit='VERTICAL'; k.sensor_height=36
  a=math.radians(tilt); D=dist or 20
  o.location=(0,ty-D*math.sin(a),D*math.cos(a)); o.rotation_euler=(a,0,0)
  if ortho: k.type='ORTHO'; k.ortho_scale=ortho
  else: k.lens=lens
feltkw={'Sheen Weight':.35,'Sheen Roughness':.4}
M=.5;R=1.6;PX=250
P=.5 if name=='leather' else 1.0
def pts(R,H,N=60):
  h=P/2; o=[]
  for q,(sx,sy) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1))):
    for i in range(N+1): a=math.pi/2*(q+i/N); o.append((sx*h+R*math.cos(a),sy*h+R*math.sin(a)))
  return o
def ring(R,s,z,mesh,sc3):
  h=P/2
  arcn=round(math.pi/2*R/s); n=round(P/s)
  for q,(sx,sy) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1))):
    b=math.pi/2*q
    L=[(sx*h+R*math.cos(b+math.pi/2*(i+.5)/arcn),sy*h+R*math.sin(b+math.pi/2*(i+.5)/arcn),b+math.pi/2*(i+.5)/arcn+math.pi/2) for i in range(arcn)]
    e=b+math.pi/2; ex,ey=sx*h+R*math.cos(e),sy*h+R*math.sin(e); d=e+math.pi/2
    L+=[(ex+math.cos(d)*(i+.5)*s,ey+math.sin(d)*(i+.5)*s,d) for i in range(n)]
    for x,y,a in L:
      o=S.objects.new('i',mesh); o.location=(x,y,z); o.rotation_euler=(0,0,a); o.scale=sc3; sc.collection.objects.link(o)
def sun(dx,dy,dz,e,ang,col):
  l=S.lights.new('s','SUN'); l.energy=e; l.angle=math.radians(ang); l.color=hx(col)[:3]
  o=S.objects.new('s',l); o.rotation_euler=Vector((-dx,-dy,-dz)).to_track_quat('-Z','Y').to_euler(); sc.collection.objects.link(o)
def catcher(z):
  bpy.ops.mesh.primitive_plane_add(size=30,location=(0,0,z)); bpy.context.object.is_shadow_catcher=True
H=0
sz=2*(M+R)+P; sc.render.resolution_x=sc.render.resolution_y=round(sz*PX); sc.render.film_transparent=True
if name=='leather':
  lea=mat('lea','#6b2f1a',.42,bump=('voronoi',30,.16),**{'Coat Weight':.3,'Coat Roughness':.3})
  br=mat('br','#e0ac48',.25,1); fe=mat('fe','#0e6b43',.95,bump=('noise',160,.5),**feltkw)
  sweep('apron',[(.14,-.3),(.06,-.05),(.05,0)],R,H,mat('wd','#2a130a',.4))
  sweep('rail',arc(.2,0,.2,.2,0,180,24),R,H,lea)
  sweep('trim',tube(.4,.015,.022),R,H,br); sweep('felt',[(.4,-.06),(.42,-.055)],R,H,fe,True)
  sweep('line',[(.62,-.053),(.634,-.053)],R,H,mat('ln','#e8cf8a',.7))
  ring(R-.055,.125,.135,ball(br),(.027,.027,.02))
  ring(R-.30,.0625,.176,ball(mat('st','#e2c69a',.7)),(.02,.006,.005))
  sun(-.55,.75,1.25,3.6,14,'#ffe0b8'); sun(.7,-.6,1.2,.9,30,'#b9caff'); world('#4a5160',.8); catcher(-.42)
else:
  mb=mat('mb','#f1ede6',.14,mix=('vein','#99949a',.9,(1,1.5,1),.487,.5,1.3),**{'Coat Weight':.4})
  # ลายหินจางหายตรงรอยตัด 9 ช่อง ภาพจึงต่อกันสนิท
  t=mb.node_tree; N=t.nodes.new; L=t.links.new; b=t.nodes['Principled BSDF']; src=b.inputs['Base Color'].links[0].from_socket
  g=N('ShaderNodeNewGeometry'); sp=N('ShaderNodeSeparateXYZ'); L(g.outputs['Position'],sp.inputs[0]); fac=None
  def m2(op,a,bv=None):
    n=N('ShaderNodeMath'); n.operation=op
    if hasattr(a,'node'): L(a,n.inputs[0])
    if bv is not None:
      if hasattr(bv,'node'): L(bv,n.inputs[1])
      else: n.inputs[1].default_value=bv
    return n.outputs[0]
  fs=[]
  for ax in ('X','Y'):
    d=m2('ABSOLUTE',m2('SUBTRACT',m2('ABSOLUTE',sp.outputs[ax]),P/2)); r=N('ShaderNodeMapRange'); r.interpolation_type='SMOOTHSTEP'; r.inputs[1].default_value=.02; r.inputs[2].default_value=.16; L(d,r.inputs[0]); fs.append(r.outputs[0])
  mx=N('ShaderNodeMix'); mx.data_type='RGBA'; mx.inputs[6].default_value=hx('#f1ede6'); L(src,mx.inputs[7]); L(m2('MULTIPLY',fs[0],fs[1]),mx.inputs[0]); L(mx.outputs[2],b.inputs['Base Color'])
  br=mat('br','#e8b856',.25,1); gd=mat('gd','#d9a94e',.5,.3)
  fe=mat('fe','#7d1428',.95,bump=('noise',160,.5),**feltkw); wl=mat('wl','#4a0c18',.8)
  sweep('step1',[(-.02,-.5),(-.02,-.36),(0,-.33),(.1,-.33)],R,H,mb); sweep('b0',tube(.055,-.3,.03),R,H,br)
  sweep('rim',[(.07,-.3),(.05,-.03)]+arc(.08,0,.03,.03,0,90,5)+arc(.38,0,.03,.03,90,180,5)+[(.41,-.1)],R,H,mb)
  sweep('b1',tube(.41,-.02,.024),R,H,br); sweep('wall',[(.415,-.03),(.43,-.42)],R,H,wl); sweep('b2',tube(.45,-.4,.02),R,H,br)
  sweep('felt',[(.42,-.42),(.44,-.42)],R,H,fe,True); sweep('line',[(.70,-.418),(.713,-.418)],R,H,gd)
  sun(-.65,.8,1.45,3.4,7,'#fff0da'); sun(.6,-.6,1.2,1.0,40,'#cfe0ff'); world('#5a6068',.8); catcher(-.62)
cam(0,ortho=sz); sc.camera.data.sensor_fit='AUTO'
sc.render.image_settings.file_format='PNG'; sc.render.image_settings.color_mode='RGBA'
sc.render.filepath=os.path.join(OUT, name + '.png'); bpy.ops.render.render(write_still=True)
