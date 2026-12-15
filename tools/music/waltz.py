import numpy as np, wave
from toys import *
b=60/138; BAR=3*b
C=(48,[64,67]); G7=(43,[65,71]); G=(43,[62,67]); Am=(45,[64,69]); F=(41,[65,69]); Dm=(50,[65,69])
A_prog=[C,C,G7,G7,Am,F,G7,C]
A_mel=[(76,0),(74,2),(72,3),(74,4),(76,5),(79,6),(77,8),(76,9),(74,10),(72,11),(71,12),(72,13),(74,15),(72,17),(76,18),(74,19.5),(72,20),(71,21),(72,23)]
A2_prog=[C,C,G,F,C,Dm,G7,C]
A2_mel=[(76,0),(74,2),(72,3),(74,4),(76,5),(79,6),(81,9),(79,10),(77,11),(76,12),(74,13),(76,14),(77,15),(76,17),(74,18),(72,19),(71,20),(72,21)]
B_prog=[Am,Am,F,F,C,C,G,G7]
B_mel=[(76,0),(72,2),(69,3),(72,4),(76,5),(77,6),(76,8),(72,9),(69,10),(72,12),(76,14),(79,15),(77,16.5),(76,17),(74,18),(71,20),(74,21),(77,22),(71,23)]
B2_mel=B_mel[:-5]+[(79,18),(77,20),(74,21),(71,22),(67,23)]
sections=[(A_prog,A_mel,'A'),(A2_prog,A2_mel,'A2'),(B_prog,B_mel,'B'),(B_prog,B2_mel,'B2'),(A_prog,A_mel,'A3'),(A2_prog,A2_mel,'A4')]
NB=sum(len(p) for p,_,_ in sections); LOOP=NB*BAR
def render(tr,t0):
    for si,(prog,mel,name) in enumerate(sections):
        ts=t0+si*8*BAR; light=name.startswith('B')
        for i,(r,ch) in enumerate(prog):
            t=ts+i*BAR
            tr.add(pizz(midi(r)),t,.5); tr.add(woodblock(900),t,.12 if light else .15,-.3)
            for k in ((2,) if light else (1,2)):
                for m in ch: tr.add(toypiano(midi(m),.6),t+k*b,.16,-.25)
                if not light: tr.add(woodblock(1400),t+k*b,.08,-.3)
            if light: tr.add(pizz(midi(r+7)),t+2*b,.25)
        for m,st in mel:
            tr.add(toypiano(midi(m)),ts+st*b,.42,.2)
            if name=='A4': tr.add(glock(midi(m+12)),ts+st*b+.01,.07,.45)
        sp={'A':[(6,91),(12,88),(18,93),(21,91)],'A2':[(8,93),(14,91),(20,88)],'B':[(6,88),(15,91)],'B2':[(3,93),(12,91),(21,95)],'A3':[(6,91),(12,88),(18,93),(21,91)],'A4':[]}[name]
        for st,m in sp: tr.add(glock(midi(m)),ts+st*b+b/2,.12,.5)
tr=Track(LOOP*2+1)
render(tr,0); render(tr,LOOP)
out=reverb(tr.b,1.0,.22)
i0=int(round(LOOP*SR)); i1=int(round(2*LOOP*SR))
loop=out[i0:i1]
loop=loop/np.abs(loop).max()*.5; loop=np.tanh(loop*1.2)/np.tanh(1.2)*.5
# marker: 20ms 1kHz burst at full level, then exactly 0.25s (from marker start) to loop start
n=int(.02*SR); tt=np.arange(n)/SR; mk=np.sin(2*np.pi*1000*tt)*.9*np.hanning(n)
pre=np.zeros((int(.25*SR),2)); pre[:n,0]=mk; pre[:n,1]=mk
full=np.concatenate([pre,loop,loop[:int(.3*SR)]])  # extra tail so decoder end padding never eats the loop
with wave.open('waltz-loop.wav','wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((full*32767).astype(np.int16).tobytes())
with wave.open('waltz-preview.wav','wb') as w:
    pv=np.concatenate([loop,loop[:int(8*SR)]])
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((pv*32767).astype(np.int16).tobytes())
print('loop seconds',LOOP, 'samples',i1-i0)
