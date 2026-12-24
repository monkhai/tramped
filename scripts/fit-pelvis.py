"""Fit the MPFB lower body to Tramped's hips. See pose/assets/SOURCES.md."""
from collections import defaultdict, deque
from math import exp
from pathlib import Path
import gzip
import json
import sys

source = Path(sys.argv[1])
vertices, groups = [], defaultdict(list)
for line in (source/'base.obj').read_text().splitlines():
    a = line.split()
    if not a:
        continue
    if a[0] == 'v':
        vertices.append(list(map(float, a[1:4])))
    if a[0] == 'g':
        group = a[1]
    if a[0] == 'f':
        groups[group].append([int(e.split('/')[0])-1 for e in a[1:]])

# Same morph mix as the original upper body, with the female targets.
for name, amount in [('caucasian-female-young', .65), ('asian-female-young', .15),
                     ('african-female-young', .20), ('universal-female-young-maxmuscle-averageweight', .92)]:
    for line in gzip.open(source/(name+'.target.gz'), 'rt'):
        a = line.split()
        if a and a[0].isdigit():
            p = vertices[int(a[0])]
            for j, v in enumerate(a[1:]):
                p[j] += float(v)*amount

def average(rows):
    return [sum(col)/len(col) for col in zip(*rows)]

rig = json.loads((source/'rig.game_engine.json').read_text())
weights = json.loads((source/'weights.game_engine.json').read_text())['weights']
socket = groups[rig['thigh_l']['head']['cube_name']]
hip = average([vertices[i] for i in sorted({v for f in socket for v in f})])
influence = defaultdict(float)
for bone in ('thigh_l', 'thigh_r'):
    for i, w in weights[bone]:
        influence[i] += w

def edge(a, b):
    return min(a,b), max(a,b)

def edges(face):
    return [edge(i,j) for i,j in zip(face, face[1:]+face[:1])]

# Walk the original quad loops. The hip stays connected across the front,
# back and inseam. Only one side is needed by the two mirrored draw calls.
around, across = defaultdict(set), defaultdict(list)
body = groups['body']
for i, face in enumerate(body):
    for a,b in edges(face):
        around[a].add(b)
        around[b].add(a)
        across[a,b].append(i)

def loop(a, b):
    path = [a, b]
    while True:
        a, b = path[-2:]
        adjacent = {i for f in across[edge(a,b)] for i in body[f]}
        c, = around[b] - adjacent
        if c == path[0]:
            return path
        path.append(c)

waist = loop(4195, 10833)
thigh = loop(13344, 13343)
thigh = thigh[13:] + thigh[:13]  # Start at the front of the quadriceps.
assert len(waist) == 42 and len(thigh) == 20
cut = set(edges(waist) + edges(thigh))
todo = [next(i for i, f in enumerate(body) if 10923 in f)]
used = set()
while todo:
    i = todo.pop()
    if i in used or any(vertices[v][0] < -.0001 for v in body[i]):
        continue
    used.add(i)
    for e in edges(body[i]):
        if e not in cut:
            todo.extend(across[e])
faces = [body[i] for i in sorted(used)]
assert len(faces) == 297

def ease(x):
    x = max(0, min(x, 1))
    return x*x*(3-2*x)

def fit(i):
    # MPFB faces +Z and uses decimetres. Align its angled femur to the
    # narrower game stance, leaving the centre of the garment on Z=0.
    lateral, height, forward = vertices[i]
    d = hip[1]-height
    x = (forward-hip[2]-.10*d*ease(d/1.2)-.08)*.111
    inward = (.006+.021*ease((d+.25)/1.85))*ease(lateral/.86)
    inward += .012*ease(d/.86)*ease(lateral/.22)*(1-ease((lateral-.29)/1.23))
    z = max(0, lateral*.103-inward)
    depth = d*.114
    depth += (-.13-depth)*ease((-depth-.069)/.069)
    if i in waist:
        depth = -.13
    # Tension across the lower back smooths the midline under the suit.
    if x < -.025 and d < .84:
        x -= .032*exp(-((d-.07)/.72)**2-(z/.024)**2)
    return [x, depth, z, influence[i]]

# Catmull-Clark subdivision carries the bone influence along with position.
# Keep the boundary on the mirror plane and retain the ordered thigh loop.
def refine(points, faces, ring):
    neighbors, centers, corners = defaultdict(set), defaultdict(list), defaultdict(list)
    mids = [average([points[i] for i in f]) for f in faces]
    for f, mid in zip(faces, mids):
        for a, b in edges(f):
            centers[a,b].append(mid)
            neighbors[a].add(b)
            neighbors[b].add(a)
        for a in f:
            corners[a].append(mid)
    result = {}
    for i, v in points.items():
        n = len(neighbors[i])
        boundary = [points[j] for j in neighbors[i] if len(centers[edge(i,j)]) == 1]
        if boundary:
            assert len(boundary) == 2
            result[i] = [.75*a+.25*b for a,b in zip(v, average(boundary))]
            if v[2] == 0:
                result[i][2] = 0
        else:
            near = average([points[j] for j in neighbors[i]])
            result[i] = [(a+b+(n-2)*c)/n for a,b,c in zip(average(corners[i]), near, v)]
    offset = max(result)+1
    midpoints = {}
    for (a,b), pair in centers.items():
        midpoints[a,b] = offset
        result[offset] = average([points[a], points[b]] + (pair if len(pair) == 2 else []))
        offset += 1
    quads = []
    for face, mid in zip(faces, mids):
        result[offset] = mid
        for j, i in enumerate(face):
            quads.append([i, midpoints[edge(i,face[(j+1)%4])], offset, midpoints[edge(i,face[j-1])]])
        offset += 1
    border = []
    for a, b in zip(ring, ring[1:]+ring[:1]):
        border.extend([a, midpoints[edge(a,b)]])
    return result, quads, border

points = {i: fit(i) for i in sorted({v for f in faces for v in f})}
for _ in range(2):
    points, faces, thigh = refine(points, faces, thigh)

# Record the row and column of the transition into the analytic lower
# leg. The last row shares indices with the first ring of the leg itself.
near = defaultdict(set)
for f in faces:
    for a,b in edges(f):
        near[a].add(b)
        near[b].add(a)
join = {i: (0,j) for j,i in enumerate(thigh)}
blend_rows = 17
queue = deque(thigh)
while queue:
    i = queue.popleft()
    row, col = join[i]
    if row < blend_rows:
        for j in sorted(near[i]):
            if j not in join:
                join[j] = (row+1, col)
                queue.append(j)
mapping = {i:j for j,i in enumerate(thigh)}
data = []
for i, (x, d, z, w) in points.items():
    if i not in mapping:
        mapping[i] = len(mapping)
        data.append([round(v*100000) for v in (x,d,z)] + [round(w*10000), *join.get(i, (blend_rows+1,0))])
assert len(join) == len(thigh)*(blend_rows+1)
mesh = dict(steps=len(thigh), blendRows=blend_rows, vertices=data,
            quads=[[mapping[i] for i in f] for f in faces])
out = Path(__file__).resolve().parents[1]/'pose/assets/pelvis.json'
out.write_text(json.dumps(mesh, separators=(',',':'))+'\n')
