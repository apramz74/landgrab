import numpy as np, wave, sys
SR=44100
rng=np.random.default_rng(11)
def midi(n): return 440*2**((n-69)/12)
def T(dur): n=int(dur*SR); return n,np.arange(n)/SR
def env(n,a,d):
    t=np.arange(n)/SR; e=np.exp(-t/d); ai=int(a*SR)
    if ai>0: e[:ai]*=np.linspace(0,1,ai)
    return e
def partials(f,dur,parts,a=.002):
    n,t=T(dur); s=np.zeros(n)
    for r,g,d in parts:
        if f*r<SR/2.2: s+=g*np.sin(2*np.pi*f*r*t+rng.uniform(0,6))*env(n,a,d)
    return s
def toypiano(f,dur=1.4):   # struck metal rod, a bit clanky + detuned
    s=partials(f,dur,[(1,1,.5),(1.006,.5,.5),(3.9,.35,.08),(6.7,.2,.03),(9.8,.1,.012)])
    n,_=T(dur); s+=rng.standard_normal(n)*env(n,0,.003)*.15
    return s*.6
def glock(f,dur=2.0):
    return partials(f,dur,[(1,1,.9),(2.76,.3,.25),(5.40,.15,.08),(8.93,.06,.03)])*.6
def musicbox(f,dur=2.2):   # comb tine: nearly pure, bright pluck
    s=partials(f,dur,[(1,1,1.0),(2,.06,.4),(5.9,.25,.03),(11.6,.08,.01)],a=.0008)
    n,_=T(dur); s+=rng.standard_normal(n)*env(n,0,.0015)*.1
    return s*.6
def xylo(f,dur=.7):
    s=partials(f,dur,[(1,1,.22),(3.93,.4,.04),(9.2,.15,.01)],a=.001)
    n,_=T(dur); s+=rng.standard_normal(n)*env(n,0,.002)*.2
    return s*.7
def woodblock(f=1100,dur=.12):
    return partials(f,dur,[(1,1,.025),(1.58,.5,.015)],a=.0005)*.6
def tick(dur=.03):
    n,_=T(dur); x=rng.standard_normal(n); x=np.diff(x,prepend=0)
    return x*env(n,0,.003)*.3
def pulse(f,dur,duty=.25,decay=.25):  # band-limited cheap-keyboard pulse
    n,t=T(dur); s=np.zeros(n); k=1
    while f*k<min(SR/2.2,6000):
        s+=np.sin(np.pi*k*duty)/k*np.cos(2*np.pi*f*k*t); k+=1
    e=env(n,.004,decay); r=int(.02*SR); e[-r:]*=np.linspace(1,0,r)
    return s*e*.45
def boop(f,dur=.35):
    n,t=T(dur); fg=f*(1+.5*np.exp(-t/.015))
    return np.sin(2*np.pi*np.cumsum(fg)/SR)*env(n,.003,.12)
def pizz(f,dur=.5):
    return partials(f,dur,[(1,1,.15),(2,.4,.08),(3,.2,.05)],a=.003)
def toydrum(dur=.25):
    n,t=T(dur); fg=180*np.exp(-t/.05)+120
    return (np.sin(2*np.pi*np.cumsum(fg)/SR)*env(n,.001,.06)+rng.standard_normal(n)*env(n,0,.012)*.08)*.7
def slide(f0,f1,dur):
    n,t=T(dur); f=f0*(f1/f0)**(t/dur)*(1+.01*np.sin(2*np.pi*6*t))
    e=np.sin(np.pi*t/dur)**.6
    return np.sin(2*np.pi*np.cumsum(f)/SR)*e*.35
class Track:
    def __init__(s,secs): s.b=np.zeros((int((secs+3)*SR),2))
    def add(s,x,at,g=1,pan=0):
        i=int(at*SR); L=np.cos((pan+1)*np.pi/4); R=np.sin((pan+1)*np.pi/4)
        m=min(len(x),len(s.b)-i); s.b[i:i+m,0]+=x[:m]*g*L*1.4; s.b[i:i+m,1]+=x[:m]*g*R*1.4
def reverb(b,decay,mix):
    n=int(decay*SR); t=np.arange(n)/SR; out=b.copy()
    for c in range(2):
        ir=rng.standard_normal(n)*np.exp(-t*6.9/decay); ir=np.convolve(ir,np.ones(10)/10,'same'); ir/=np.sqrt((ir**2).sum())
        F=1<<int(np.ceil(np.log2(len(b)+n)))
        w=np.fft.irfft(np.fft.rfft(b[:,c],F)*np.fft.rfft(ir,F),F)[:len(b)]
        out[:,c]=b[:,c]*(1-mix)+w*mix*1.5
    return out
def finish(tr,secs,name,rv=1.2,mix=.25):
    b=reverb(tr.b,rv,mix)[:int(secs*SR)]
    fo=int(1.0*SR); b[-fo:]*=np.linspace(1,0,fo)[:,None]
    b=b/np.abs(b).max()*.5; b=np.tanh(b*1.2)/np.tanh(1.2)*.5
    with wave.open(name,'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((b*32767).astype(np.int16).tobytes())
S=10
# 1 Toy piano waltz (3/4, 138bpm): toy piano melody, glock sparkles, wood-block oom-pah-pah
def c1():
    tr=Track(S); b=60/138
    prog=[(48,[64,67]),(48,[64,67]),(43,[65,67]),(43,[65,71]),(45,[64,69]),(41,[65,69]),(43,[65,71]),(48,[64,67])]
    mel=[(76,0,2),(74,2,1),(72,3,1),(74,4,1),(76,5,1),(79,6,2),(77,8,1),(76,9,1),(74,10,1),(72,11,1),(71,12,1),(72,13,1),
         (74,15,2),(72,17,1),(76,18,1.5),(74,19.5,.5),(72,20,1),(71,21,2),(72,23,1)]
    for i,(r,ch) in enumerate(prog):
        t=i*3*b
        tr.add(pizz(midi(r)),t,.5); tr.add(woodblock(900),t,.15,-.3)
        for k in (1,2):
            for m in ch: tr.add(toypiano(midi(m),.6),t+k*b,.16,-.25)
            tr.add(woodblock(1400),t+k*b,.08,-.3)
    for m,st,_ in mel: tr.add(toypiano(midi(m)),st*b,.42,.2)
    for st,m in [(6,91),(12,88),(18,93),(21,91)]: tr.add(glock(midi(m)),st*b+b/2,.12,.5)
    finish(tr,S,'t1.wav',1.0,.22)
# 2 Music box with wind-up: key-winding clicks, then a gentle tune with slight wobble
def c2():
    tr=Track(S); b=60/88
    t=0
    for k in range(10): tr.add(tick(),k*.06,.6 if k%3==0 else .35,.2)
    start=.9
    mel=[(84,0),(79,.5),(76,1),(79,1.5),(84,2),(86,2.5),(88,3),(86,4),(84,4.5),(83,5),(84,5.5),(86,6),
         (79,7),(81,8),(83,8.5),(84,9),(88,9.5),(91,10),(88,11),(86,11.5),(84,12)]
    low=[(60,0),(67,1),(64,2),(67,3),(65,4),(69,5),(67,6),(71,7),(69,8),(72,9),(64,10),(67,11),(60,12)]
    def at(x): return start+x*b+.004*np.sin(x*1.7)  # mechanical wobble
    for m,x in mel: tr.add(musicbox(midi(m)),at(x),.45,.15)
    for m,x in low: tr.add(musicbox(midi(m+12)),at(x),.28,-.25)
    for x in range(13): tr.add(tick(.015),at(x)+b/2,.08,.5)   # little mechanism ticks
    finish(tr,S,'t2.wav',1.4,.3)
# 3 Toy keyboard bop: pulse-wave melody, boop bass, toy drum + woodblock, 116bpm
def c3():
    tr=Track(S); b=60/116; e=b/2
    bassl=[48,48,55,55,53,53,55,55, 45,45,52,52,53,53,55,43]
    mel=[(72,0,1),(76,1,1),(79,2,1),(76,3,.5),(77,4,1),(76,5,.5),(74,6,1),
         (72,8,1),(74,9,1),(76,10,.5),(74,11,1),(72,12,1),(71,13,.5),(72,14,2),
         (69,16,1),(72,17,1),(76,18,1),(77,19,.5),(76,20,1),(74,21,.5),(72,22,1),(74,24,1),(76,25,1),(79,26,2)]
    for k,m in enumerate(bassl+bassl[:4]):
        tr.add(boop(midi(m)),k*2*e,.45,-.1)
        tr.add(toydrum() if k%2==0 else woodblock(1300),k*2*e,.3 if k%2==0 else .15,.25)
    for m,st,d in mel: tr.add(pulse(midi(m),d*e*1.6,.25,.18),st*e,.22,.15)
    for st in range(0,40,4): tr.add(pulse(midi(84),.1,.5,.04),st*e+e,.05,-.5)
    finish(tr,S,'t3.wav',.9,.18)
# 4 Toybox march: xylophone tune, pizz bass, wood blocks, glock and a slide-whistle wink, 120bpm
def c4():
    tr=Track(S); b=60/120; e=b/2
    prog=[(48,55),(43,50),(45,52),(41,48),(48,55)]
    mel=[(72,0),(72,1),(79,2),(79,3),(81,4),(83,5),(84,6),(79,7),
         (77,8),(77,9),(76,10),(76,11),(74,12),(76,13),(72,14),
         (74,16),(74,17),(76,18),(77,19),(79,20),(77,21),(76,22),(74,23),
         (72,24),(76,25),(79,26),(84,27),(83,28),(84,30),(72,32),(72,33),(79,34),(79,35),(81,36),(83,37),(84,38)]
    for i,(r,f5) in enumerate(prog):
        t=i*4*b
        for k in range(4): tr.add(pizz(midi(r if k%2==0 else f5)),t+k*b,.45,-.2); tr.add(woodblock(1000 if k%2==0 else 1500),t+k*b+(e if k%2 else 0),.12,.4)
    for m,st in mel: tr.add(xylo(midi(m)),st*e,.45,.1); tr.add(xylo(midi(m+12)),st*e+.005,.08,.1)
    tr.add(slide(midi(79),midi(91),.45),15*e,.5,-.3)
    for st,m in [(6,96),(14,91),(22,93),(30,96)]: tr.add(glock(midi(m)),st*e,.12,.5)
    finish(tr,S,'t4.wav',1.0,.2)
if __name__=='__main__': {'1':c1,'2':c2,'3':c3,'4':c4}[sys.argv[1]]()
