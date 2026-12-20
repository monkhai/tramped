"""Bake the MakeHuman upper body to the studio bind pose. See pose/assets/SOURCES.md."""
from collections import defaultdict
from pathlib import Path
from math import sqrt, exp
import gzip
import json
import sys

source = Path(sys.argv[1])
vertices, groups = [], defaultdict(list)
for line in (source/'base.obj').read_text().splitlines():
    a = line.split()
    if not a:
        continue
    if a[0]=='v':
        vertices.append(list(map(float, a[1:4])))
    if a[0]=='g':
        group = a[1]
    if a[0]=='f':
        groups[group].append([int(e.split('/')[0])-1 for e in a[1:]])

# Same identity as head.obj. Fade the muscle shape out at the neck.
sculpt = [('african-male-young',.20), ('asian-male-young',.15),
                     ('caucasian-male-young',.65), ('universal-male-young-maxmuscle-averageweight',1),
                     ('torso-muscle-pectoral-incr',.47), ('torso-muscle-dorsi-incr',.40)]
for side in ('l','r'):
    for part,factor in [('upperarm-shoulder',.7),('upperarm',.75),('lowerarm',.67)]:
        sculpt.append((f'{side}-{part}-muscle-incr',factor))
for name,weight in sculpt:
    for line in gzip.open(source/(name+'.target.gz'),'rt'):
        a=line.split()
        if a and a[0].isdigit():
            pt=vertices[int(a[0])]
            mix=weight * (min(1,max(0,6.9-pt[1])) if name.startswith('universal') else 1)
            for k,e in enumerate(a[1:]):
                pt[k]+=float(e)*mix

def center(name):
    points={i for face in groups[name] for i in face}
    return [sum(c)/len(points) for c in zip(*(vertices[i] for i in points))]

def minus(a,b):
    return [x-y for x,y in zip(a,b)]

def dot(a,b):
    return sum(x*y for x,y in zip(a,b))

def unit(a):
    return [x/sqrt(dot(a,a)) for x in a]

def cross(a,b):
    return [a[(k+1)%3]*b[(k+2)%3]-a[(k+2)%3]*b[(k+1)%3] for k in range(3)]

def sat(x):
    return max(0,min(1,x))

def ease(x):
    t=sat(x)
    return t*t*(3-2*t)

def blend(a,b,f):
    return [x*(1-f)+y*f for x,y in zip(a,b)]

def average(seq):
    return [sum(a)/len(a) for a in zip(*seq)]

rig=json.loads((source/'rig.game_engine.json').read_text())
weights=json.loads((source/'weights.game_engine.json').read_text())['weights']
# Work symmetrically in MakeHuman's local left arm space.
def joint(bone):
    return center(rig[bone+'_l']['head']['cube_name'])

shoulder,elbow,wrist=map(joint,['upperarm','lowerarm','hand'])
arm=minus(elbow,shoulder)
forearm=minus(wrist,elbow)
palm=minus(center('joint-l-finger-3-1'),wrist)
finger=minus(center('joint-l-finger-2-1'),center('joint-l-finger-5-1'))

def basis(axis,front):
    along=unit(axis)
    out=unit(cross(front,along))
    return [unit(cross(along,out)),along,out]

upper=basis(arm,[0,0,1])
lower=basis(forearm,finger)
hand=basis(palm,finger)

# Group source bones by studio joint. Keep the fingers as part of the hand
# except for the grip blend used near the shins.
digits=defaultdict(list)
for digit,offset,distal,distance in [('index',-.005,-.010,.004),('middle',.004,.009,0),
                                     ('ring',.006,.022,.004),('pinky',.010,.029,.013)]:
    for j in range(1,4):
        for i,w in weights[digit+'_0'+str(j)+'_l']+weights[digit+'_0'+str(j)+'_r']:
            digits[i].append((w,offset,distal,distance))

influences=defaultdict(lambda:defaultdict(float))
for name,rows in weights.items():
    bone=('upper' if name.startswith('upperarm') else 'lower' if name.startswith('lowerarm')
          else 'hand' if name.startswith('hand') else
          'finger' if name.split('_')[0] in ['index','middle','ring','pinky','thumb'] else 'body')
    for i,w in rows:
        if w>0:
            influences[i][bone]+=w

def torso(x,y,z):
    h=(y-1.1)*.1105
    if y>5.75:
        h=.514+(y-5.75)*.084
    # Tuck the lower edge beneath the waistband. Keep the neckline and 
    # clavicles continuous with the head and the long shoulder line.
    waist=ease((h-.082)/.082)
    horizontal=.098+.004*ease((h-.28)/.17)
    depth=.099
    # Smooth the waist and angle the clavicles up into a natural neckline.
    pos=[(z-.27)*depth, h, x*horizontal]
    if h>.495 and x<2:
        pos[1]-=.025*exp(-((h-.576)/.056)**2)*ease(x/1.18)
    pos[2]*=1-.027*exp(-((h-.173)/.061)**2)
    pos[0]+=.004*exp(-((h-.477)/.068)**2)*ease(z)
    pos[0]-=.007*exp(-((h-.4)/.1)**2)*(1-ease(z+.7))
    rad=sqrt((pos[0]/.093)**2+(pos[2]/.133)**2)
    if rad>.01:
        pos[0]*=waist+(1-waist)*.975/rad
        pos[2]*=waist+(1-waist)*.975/rad
    neck=ease((h-.535)/.09)
    # Turn the cut edge into a short overlap inside the head, under the jaw.
    tip=ease((y-6.768)/.14)
    return blend(pos,[(z-.39)*.091*(1-.13*tip),.59+(y-6.48)*.094+.016*tip,x*.087*(1-.11*tip)],neck)

def fit(i):
    x,y,z=vertices[i]
    p=[abs(x),y,z]
    w=influences[i]
    a,b,c=w['upper'],w['lower'],w['hand']+w['finger']
    total=a+b+c+w['body'] or 1
    armWeight=(a+b+c)/total
    initial=torso(*p)
    result=[q*(1-armWeight) for q in initial]
    for weight,pivot,axes,h,length,scale in [
        (a,shoulder,upper,.53,.30/sqrt(dot(arm,arm)),.104),
        (b,elbow,lower,.23,.255/sqrt(dot(forearm,forearm)),.106),
        (c,wrist,hand,-.025,.090,.092)]:
        if not weight: continue
        delta=minus(p,pivot)
        py=h-dot(delta,axes[1])*length
        if axes==upper:
            scale*=1+.064*exp(-((py-.378)/.074)**2)
        pt=[dot(delta,axes[0])*scale,py,.188+dot(delta,axes[2])*scale]
        if axes==hand:
            # Gather spread fingers and draw the thumb in toward the index.
            distal=ease((-py-.105)/.093)
            if digits[i]:
                # Preserve finger thickness by translating each digit around
                # its own axis rather than flattening the hand horizontally.
                n=sum(item[0] for item in digits[i]) or 1
                for wt,o,d,extra in digits[i]:
                    pt[0]+=(wt/n)*((1-distal)*o+distal*d)*ease((-py-.08)/.057)
                    pt[1]-=(wt/n)*extra*distal
            else:
                pt[0]*=1-.23*ease((-py-.065)/.059)
            thumb=ease((pt[0]-.022)/.030)*ease((.175-pt[2])/.023)
            pt[0]-=.014*thumb
            pt[2]+=.013*thumb
            pt[1]-=.010*thumb
        for k in range(3):
            result[k]+=pt[k]*weight/total
    # Shape the deltoid insertions and relaxed forearm in the card's proportions.
    px,py,pz=result
    delt=exp(-((py-.475)/.065)**2)
    belly=exp(-((py-.353)/.062)**2)
    fore=exp(-((py-.151)/.065)**2)
    outer=ease((pz-.182)/.049)
    result[0]+=(px-.002)*(.17*delt+.085*belly+.075*fore)*armWeight
    result[2]+=(.008*delt-.002*belly-.004*fore)*outer
    result[2]+=.0045*ease((py-.04)/.11)*ease((.24-py)/.1)*armWeight
    result[0]+=.002*ease((py-.18)/.18)*(1-armWeight)
    # Define the deltoid insertion, elbow and the taper into the wrist.
    armMask=armWeight*ease((.595-py)/.087)
    radial=pz-.188
    inner=1-ease((pz-.113)/.067)
    ab=exp(-((py-.342)/.054)**2)
    eb=exp(-((py-.234)/.038)**2)
    wristBlend=exp(-((py-.001)/.079)**2)
    result[0]+=armMask*(.003+.011*delt-.006*ab+.005*eb+.13*px*wristBlend)
    result[2]+=armMask*(.13*radial*ab+.20*radial*eb+.36*radial*wristBlend-.004*fore)
    result[2]-=.008*ease((pz-.188)/.075)*ease((py-.46)/.083)
    result[2]+=.006*ease((py-.328)/.15)*ease((.587-py)/.105)*inner*armMask
    if py < -.04 and armWeight>.9:
        result[1]-=.018*ease((-py-.05)/.079)
        result[2]+=.009*ease((-py-.067)/.08)
    # The armhole exposes the clavicle. Maintain a hint of its ridge.
    if py>.46 and pz<.173 and px>.01:
        result[0]+=.004*exp(-((py-.527-.149*pz)/.009)**2)
    # Fine fit to the landmarks of the front and profile drawings. The
    # shoulder cap sits below the trapezius, with the fuller part of the
    # deltoid centred just above the biceps.
    side=ease((pz-.127)/.095)
    top=ease((py-.326)/.152)
    cap=ease((py-.426)/.14)
    result[1]-=side*(.022*top+.007*cap)
    result[2]-=side*(.018*top+.015*cap+.008*exp(-((py-.416)/.032)**2)*outer)
    result[2]+=armWeight*(.012*exp(-((py-.120)/.077)**2)+.009*eb)
    result[2]-=.013*exp(-((py-.195)/.057)**2)*max(0,radial/.063)*armWeight
    result[2]-=.018*ease((-py-.118)/.12)*armWeight
    result[0]-=armWeight*(.012*top+.008*exp(-((py-.232)/.19)**2))
    result[0]+=px*armWeight*(.12*eb+.12*fore-.08*ab)
    if py>.26 and pz<.158:
        result[0]-=.009*ease((py-.26)/.126)*ease((.55-py)/.11)*ease((-px-.015)/.073)
    result[0]+=armWeight*.017*exp(-((py-.489)/.056)**2)*ease((px-.012)/.058)
    result[2]-=armWeight*.004*exp(-((py-.373)/.054)**2)
    result[1]-=.011*armWeight*ease((.072-py)/.193)
    result[1]+=.005*ease((pz-.123)/.072)*ease((py-.412)/.074)
    rim=ease((pz-.13)/.095)
    result[1]+=.012*rim*ease((py-.437)/.099)
    result[1]-=.015*exp(-((pz-.117)/.057)**2)*ease((py-.458)/.09)
    result[2]-=.007*exp(-((py-.406)/.036)**2)*outer
    result[2]+=.007*exp(-((py-.488)/.051)**2)*outer
    result[0]+=.010*exp(-((py-.464)/.047)**2)*ease(px/.066)*armWeight
    result[0]+=.003*ease(px/.08)*ease((py-.26)/.07)*(1-armWeight)
    # Ease the clavicle-to-arm transition. The upper arm is fullest
    # at its lateral cap, with an inset between biceps and deltoid.
    result[1]-=.008*ease((py-.398)/.062)*ease((pz-.12)/.068)
    result[2]-=.004*exp(-((py-.365)/.056)**2)*outer
    result[2]-=.005*exp(-((py-.248)/.029)**2)*outer
    result[0]+=.005*exp(-((py-.336)/.058)**2)*ease(px/.043)*armWeight
    result[2]*=-1 if x>0 else 1
    return result, [armWeight,(b+c)/total,c/total,w['finger']/total]

# Cut hidden geometry under the trousers and inside the separately textured head.
def visible(i):
    x,y,z=vertices[i]
    return (y>1.7 or abs(x)>3) and (y<6.87 or (y<7.32 and z<.8))

faces=[face for face in groups['body'] if any(visible(i) for i in face) and
       not any(vertices[i][1]<.55 for i in face)]
ids=sorted({i for face in faces for i in face})
positions,skin={},{}
for i in ids:
    positions[i],skin[i]=fit(i)

adj=defaultdict(set)
for face in faces:
    for i,j in zip(face,face[1:]+face[:1]):
        adj[i].add(j)
        adj[j].add(i)

# Relax gradients at the shoulder and elbow after bringing the A-pose arms down.
for step in range(3):
    after={}
    for i,p in positions.items():
        u,l,h,_=skin[i]
        amount=max(4*u*(1-u),4*l*(1-l),4*h*(1-h))
        amount=max(amount,.59*ease((.21-abs(p[1]-.46))/.088)*u)
        after[i]=blend(p,average([positions[k] for k in adj[i]]),.48*amount)
    positions=after

# Residuals from scripts/check-outline.mjs. Keep corrections in neutral
# body space so they move with the athlete, at every camera angle.
for i in ids:
    x,y,z=positions[i]
    arm=skin[i][0]
    def falloff(h,r):
        return exp(-((y-h)/r)**2)
    front=ease((x+.028)/.116)
    back=ease((-x+.006)/.079)
    outer=ease((abs(z)-.158)/.066)
    # Give the abdomen depth without changing the spine or moving the arms.
    lower=ease((y-.041)/.091)*(1-ease((y-.291)/.136))
    dx=(1-arm)*front*lower*(.026+.009*falloff(.234,.08))
    dx+=(1-arm)*front*(.010*falloff(.39,.054)-.014*falloff(.491,.044))
    dx-=back*(.005*falloff(.408,.096)+.014*falloff(.549,.043)+.010*falloff(.556,.024))
    dz=.009*(1-arm)*falloff(.249,.068)*ease(abs(z)/.119)
    dz-=outer*(.007*falloff(.463,.038)+.007*falloff(.255,.036))
    dz+=arm*(.006*falloff(-.047,.048)-.008*falloff(-.211,.032))
    # The outer contour is close, but the negative space between arm and
    # waist is too wide. Add volume on the medial side of the relaxed arm.
    inner=1-ease((abs(z)-.155)/.049)
    dz-=arm*inner*(.012*falloff(.31,.088)+.014*falloff(.126,.114)+.013*falloff(-.105,.088))
    dz-=outer*.0042*falloff(.408,.077)
    y-=.004*ease((abs(z)-.121)/.056)*ease((y-.453)/.079)
    # The outline of the triceps lies inside the torso silhouette in
    # profile. Match that contour independently of the chest and back.
    dx-=arm*back*(.015*falloff(.304,.099)+.010*falloff(.22,.091))
    dx-=arm*front*.007*falloff(.414,.048)
    dz-=arm*inner*.008*falloff(.381,.051)
    dz+=arm*inner*.005*falloff(.208,.077)
    dz+=arm*outer*(.003*falloff(.413,.03)-.003*falloff(-.127,.082))
    # Fill the neck above the trapezius, narrowing its base into the strap.
    dz+=(1-arm)*(.007*falloff(.626,.038)-.008*falloff(.572,.021))*ease(abs(z)/.064)
    positions[i]=[x+dx,y,z+(dz if z>=0 else -dz)]

idx={i:n for n,i in enumerate(ids)}
packed=[[round(q,6) for q in positions[i]]+[round(sat(w),4) for w in skin[i]] for i in ids]
asset=dict(vertices=packed,faces=[[idx[i] for i in face] for face in faces])
path=Path(__file__).resolve().parents[1]/'pose/assets/body.json'
path.write_text(json.dumps(asset,separators=(',',':'))+'\n')
print('Fitted',len(ids),'vertices and',len(faces),'faces')
