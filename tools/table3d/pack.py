# ทำภาพจาก render.py เป็น webp ใน table/: python pack.py โฟลเดอร์ที่มี leather.png และ marble.png
from PIL import Image,ImageEnhance,ImageDraw,ImageFilter,ImageChops
import os, sys
SRC = sys.argv[1]
O = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'table', '')
def nine(im,C,P,w,h,k):
  """วาดแบบเดียวกับ border-image: k = ย่อเหลือกี่เท่า"""
  c=round(C*k); im=im.resize((round(im.width*k),)*2,Image.LANCZOS); p=im.width-2*c
  o=Image.new('RGBA',(w,h)); X=[(0,c,0,c),(c,c+p,c,w-c),(c+p,im.width,w-c,w)]; Y=[(0,c,0,c),(c,c+p,c,h-c),(c+p,im.width,h-c,h)]
  for a,b,x0,x1 in X:
    for d,e,y0,y1 in Y:
      if x1>x0 and y1>y0: o.paste(im.crop((a,d,b,e)).resize((x1-x0,y1-y0),Image.LANCZOS),(x0,y0))
  return o
for n,P,br,sat in (('leather',125,.97,.92),('marble',250,1.1,1.02)):
  im=Image.open(os.path.join(SRC, n + '.png')).convert('RGBA'); a=im.getchannel('A')
  rgb=ImageEnhance.Color(ImageEnhance.Brightness(im.convert('RGB')).enhance(br)).enhance(sat)
  # เงานอกโต๊ะจางหายก่อนถึงขอบภาพ
  m=Image.new('L',im.size,0); ImageDraw.Draw(m).rounded_rectangle((34,34,im.width-35,im.height-35),440,fill=255); m=m.filter(ImageFilter.GaussianBlur(16))
  rgb.putalpha(ImageChops.multiply(a,m)); rgb.save(O+n+'.webp',quality=82,alpha_quality=80,method=6)
  t=nine(rgb,525,P,264,152,.145); t.save(O+n+'-mini.webp',quality=80)
  print(n,os.path.getsize(O+n+'.webp'),os.path.getsize(O+n+'-mini.webp'))
