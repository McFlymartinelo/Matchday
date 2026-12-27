import sys
from PIL import Image
S,D=sys.argv[1:3]; import os; os.makedirs(D,exist_ok=True); sheet=Image.new('RGB',(1600,900),'#0B1524')
for i,n in enumerate("cdm euro copa ldc lib ballon ligue coupe can europa".split()):
    t=Image.open(f'{S}/out/{n}.png').convert('RGBA'); t=t.crop(t.getchannel('A').point(lambda a:255*(a>12)).getbbox())
    k=min(232/t.width,296/t.height); t=t.resize((round(t.width*k),round(t.height*k)),Image.LANCZOS)
    c=Image.new('RGBA',(240,300)); c.paste(t,((240-t.width)//2,300-t.height)); c.save(f'{D}/{n}.webp',quality=86,method=6)
    x,y=i%5*320+40,i//5*420+20; bg=Image.new('RGBA',(320,420),'#ffffff' if i>=5 else '#0B1524'); sheet.paste(bg,(i%5*320,i//5*420)); sheet.paste(c,(x,y),c)
    s=c.resize((48,60),Image.LANCZOS); sheet.paste(s,(x+96,y+318),s)
sheet.save(f'{S}/m.png')
