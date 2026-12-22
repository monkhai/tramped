"""LYR-118. Check the shipped scalar JS functions over exact real numbers.

Run from any directory with the Python dependencies in requirements.txt
and the root npm dependencies installed. No network or device is needed.
"""
import json
import operator
from pathlib import Path
import subprocess

import esprima
import z3 as z


# Read the actual functions, including Three's interpolation conventions.
# Reject syntax outside this small, side-effect-free arithmetic subset.
source = subprocess.check_output(["node", "--input-type=module", "-e", """
  import {MathUtils} from 'three'
  import * as contact from './web/visuals/contact.js'
  import * as camera from './web/visuals/camera.js'
  const names=['contactLevel','patchRadiusSquared','sheetWeight','projectNode',
    'releaseHeight','armRise','smoothstep','clamp','lerp','triangleHeight','soleClearance',
    'localClearance','followHeight','panHeight']
  console.log(JSON.stringify(names.map(k=>(contact[k]??camera[k]??MathUtils[k]).toString())))
"""], cwd=Path(__file__).resolve().parents[1])
functions = {}
for text in json.loads(source):
    fn, = esprima.parseScript(text).body
    functions[fn.id.name] = fn

# The two functions are private to the actual bed sampler. Read only this
# section so an unsupported change to either polynomial fails the check.
bed = (Path(__file__).resolve().parents[1] / 'studies/trampoline/bed.js').read_text()
fragment = bed[bed.index('const tangent='):bed.index('function alongRow')]
decl, cubic = esprima.parseScript(fragment).body
tangent, = decl.declarations
functions[tangent.id.name] = tangent.init
functions[cubic.id.name] = cubic

R = z.RealVal
ops = {'+': operator.add, '-': operator.sub, '*': operator.mul,
       '/': operator.truediv, '<=': operator.le, '>=': operator.ge, '>': operator.gt}


def js(name, *args):
    fn = functions[name]
    if len(args) != len(fn.params):
        raise ValueError(name)
    env = {key.name: value for key, value in zip(fn.params, args)}

    def expr(e):
        if e.type == 'Identifier':
            return env[e.name]
        if e.type == 'Literal':
            return R(e.raw)
        if e.type == 'UnaryExpression' and e.operator == '-':
            return -expr(e.argument)
        if e.type == 'BinaryExpression':
            a, b = expr(e.left), expr(e.right)
            if e.operator == '**' and e.right.raw == '2':
                return a * a
            return ops[e.operator](a, b)
        if e.type == 'ConditionalExpression':
            return z.If(expr(e.test), expr(e.consequent), expr(e.alternate))
        if e.type == 'CallExpression':
            params = [expr(x) for x in e.arguments]
            if e.callee.type == 'Identifier':
                return js(e.callee.name, *params)
            if e.callee.type == 'MemberExpression' and e.callee.object.name == 'Math':
                a, b = params
                op = {'min': operator.le, 'max': operator.ge}[e.callee.property.name]
                return z.If(op(a, b), a, b)
        raise ValueError(e)

    def body(statements):
        s, *rest = statements
        if s.type == 'ReturnStatement' and not rest:
            return expr(s.argument)
        if s.type == 'VariableDeclaration' and s.kind == 'const':
            for d in s.declarations:
                env[d.id.name] = expr(d.init)
        elif s.type == 'IfStatement' and not s.alternate and s.consequent.type == 'ReturnStatement':
            return z.If(expr(s.test), expr(s.consequent.argument), body(rest))
        elif s.type == 'ExpressionStatement' and s.expression.type == 'AssignmentExpression':
            a = s.expression
            if a.operator != '=' or a.left.name not in env:
                raise ValueError(s)
            env[a.left.name] = expr(a.right)
        else:
            raise ValueError(s)
        return body(rest)

    return z.simplify(expr(fn.body) if fn.type == 'ArrowFunctionExpression' else body(fn.body.body))


def prove(label, given, claim):
    solver = z.SolverFor('QF_NRA')
    solver.set(timeout=15000)
    solver.add(*given)
    if solver.check() != z.sat:
        raise AssertionError(f'{label} has inconsistent or undecided premises')
    solver.add(z.Not(claim))
    result = solver.check()
    if result != z.unsat:
        detail = solver.model() if result == z.sat else solver.reason_unknown()
        raise AssertionError(f'{label} failed ({result}) {detail}')
    print('PROVED', label)


x, y, a, b, r, w, u, v = z.Reals('x y a b r w u v')
zero, one = R(0), R(1)
step = R('0.005')
inside = lambda k: z.And(0 <= k, k <= 1)
level = lambda k: js('contactLevel', k)
project = lambda raw, h, rad: js('projectNode', raw, h, rad)

# Accepted solver positions have world low >= 0 and rest plane 1.3525 m.
prove('depth map preserves order and cannot enlarge vertical travel', [x <= y],
      z.And(level(x) <= level(y), level(y)-level(x) <= y-x))
prove('valid hull stays above the visual floor', [x >= R('-1.3525')],
      level(x) >= R('-1.11'))
prove('central cell corners share the contact patch',
      [x >= 0, x <= R('.42'), y >= 0, y <= R('.17')],
      js('patchRadiusSquared', x, y) == 0)
prove('smoothstep is a convex weight', [a < b], inside(js('smoothstep', x, a, b)))
prove('sheet blending is bounded', [r >= 0], inside(js('sheetWeight', y, r)))
prove('central nodes reject arbitrary raw kicks under load', [y <= R('-.20')],
      project(x, y, zero) == y)
prove('all projected heights stay above the frame floor',
      [x >= R('-1.11'), y >= R('-1.11'), r >= 0], project(x, y, r) >= R('-1.11'))
prove('all nodes reject arbitrary raw kicks under deep load', [y <= R('-.76'), r >= 0],
      project(x, y, r) == y/(1+r))
prove('free sheet is unchanged above the transition', [y >= R('.60'), r >= 0],
      project(x, y, r) == x)
prove('the cloth sampler preserves constant spans with arbitrary neighbours', [inside(u)],
      js('cubic', a, x, x, b, u) == x)
prove('the harmonic tangent vanishes at a sign change', [a*b <= 0],
      js('tangent', a, b) == 0)
prove('a positive span tangent is at most twice the span', [b > 0],
      z.And(0 <= js('tangent', a, b), js('tangent', a, b) <= 2*b))
prove('negating a span negates its tangent', [],
      js('tangent', -a, -b) == -js('tangent', a, b))
span = js('cubic', a, x, y, b, u)
prove('rising Hermite spans introduce no overshoot', [x <= y, inside(u)],
      z.And(x <= span, span <= y))
prove('falling Hermite spans introduce no overshoot', [x >= y, inside(u)],
      z.And(y <= span, span <= x))
lo, hi = z.Reals('lo hi')
mesh = js('triangleHeight', a, b, x, y, u, v)
prove('bed triangles remain between their vertex heights',
      [inside(u), inside(v)] + [z.And(lo <= p, p <= hi) for p in [a, b, x, y]],
      z.And(lo <= mesh, mesh <= hi))
prove('both bed triangles agree on their diagonal', [inside(u), u+v == 1],
      mesh == y+(x-y)*(1-u)+(b-y)*(1-v))

# Induction step for the maximum over both socks. If every vertex's
# required lift changes by at most r, changing which one wins is harmless.
def greater(i, j):
    return z.If(i >= j, i, j)


prove('switching supporting vertices cannot magnify their largest change',
      [r >= 0, z.Abs(x-y) <= r, z.Abs(a-b) <= r],
      z.Abs(greater(x, a)-greater(y, b)) <= r)

# In the central two rows both bracketing corners equal the contact level.
# One constant cubic along each row, then one across, gives exactly that
# level. The next theorem connects the hull to the support over two ticks.
def loaded_bound(lo, hi, raw_lo, raw_hi):
    delta = project(raw_hi, level(hi), zero)-project(raw_lo, level(lo), zero)
    return z.And(0 <= delta, delta <= hi-lo)


prove('two loaded samples cannot reverse course or outrun a rising hull',
      [a <= b, level(b) <= R('-.20')], loaded_bound(a, b, x, y))

# Use a more general interval and weight for the non-expansion lemma.
def projection(t):
    return js('lerp', t, js('clamp', t, a, b), w)


prove('projection cannot amplify a raw height error',
      [a <= b, inside(w), x <= y],
      z.And(projection(x) <= projection(y), projection(y)-projection(x) <= y-x))
prove('fixed lateral offset cannot amplify deep hull motion',
      [x <= y, y <= R('-.76'), r >= 0], (y-x)/(1+r) <= y-x)
# Finite differences of 1/(1+p²+q²), factored by the change of p.
prove('radial slope is at most 0.65',
      [x >= 0, y >= 0, r >= 0],
      x+y <= R('.65')*(1+x*x+r)*(1+y*y+r))
prove('placement is exactly planted at zero gap', [],
      js('releaseHeight', a, b, zero) == a)
prove('placement never sinks below its support', [x >= 0],
      js('releaseHeight', a+x, b, x) >= a)
prove('clear flight follows the body', [x >= R('.8'), b >= a],
      js('releaseHeight', a+x, b, x) == b)
prove('local clearance and contact use the same supporting height', [],
      a+js('localClearance', x, y, a) == greater(a, x+y))
prove('the foot correction never decreases clearance', [inside(w), x >= 0],
      js('soleClearance', x, b, a, w) >= x)
gap = js('soleClearance', x, b, a, one)
prove('full upright correction never pulls an opening tuck below the mass trajectory',
      [x >= 0], js('releaseHeight', a+gap, b, gap) >= b)
prove('a fixed 220 degree arm arc advances by at most 12.7 degrees per tick', [],
      220*z.Abs(js('armRise', x+step)-js('armRise', x)) <= R('12.7'))
prove('interpolation cannot overshoot a pair of ordered samples', [a <= b, inside(u)],
      z.And(a <= js('lerp', a, b, u), js('lerp', a, b, u) <= b))
prove('fractional rendering follows wall time one simulation step behind',
      [a >= step, v >= 0, v < step],
      js('lerp', a-step, a, js('clamp', v/step, zero, one)) == a+v-step)

# Check arbitrary phases inside one interval, including times the replay
# cannot sample. Two unrelated raw spring heights must have no influence
# on the loaded centre. The next interval shares the same endpoint.
def loaded(raw, start, end, phase):
    return project(raw, level(js('lerp', start, end, phase)), zero)


# Prove the premises for the already checked two-sample lemma separately.
# This avoids expanding two rational projections inside a quartic search.
left, right = js('lerp', x, y, u), js('lerp', x, y, v)
interval = [x <= y, level(y) <= R('-.20'), inside(u), inside(v), u <= v]
premises = z.And(left <= right, level(right) <= R('-.20'), right-left == (v-u)*(y-x))
prove('ordered subframes remain loaded with exactly proportional hull travel',
      interval, premises)
travel = loaded(b, x, y, v) - loaded(a, x, y, u)
prove('arbitrary subframes respect the loaded hull travel bound',
      [premises, loaded_bound(left, right, a, b)],
      z.And(0 <= travel, travel <= (v-u)*(y-x)))
prove('adjacent loaded intervals meet despite arbitrary raw patches',
      [level(y) <= R('-.20')],
      loaded(a, x, y, one) == loaded(b, y, r, zero))

# For a gravity-only segment through the same two sampled heights, the
# arc is above its chord by g*h²*u*(1-u)/2. Referencing the endpoints
# explicitly keeps this independent of any accumulated integration error.
gravity = R('9.8')
velocity_at_start = (b-a)/step + gravity*step/2
arc = a + velocity_at_start*u*step - gravity*(u*step)*(u*step)/2
error = arc - js('lerp', a, b, u)
prove('free flight differs from its endpoint parabola by at most 0.030625 mm',
      [inside(u)], z.And(error >= 0, error <= R('.000030625')))
prove('the free flight bound is attained halfway through a tick',
      [u == R('.5')], error == R('.000030625'))

# The browser side camera has a fixed radius, pitch and field of view on
# a straight bounce. No filtering or assumptions about frame cadence.
pan = lambda height: js('panHeight', height, R('5.24'))
prove('the regular camera is stationary under 60 cm', [y <= R('.6')],
      pan(y) == R('1.5'))
prove('the regular camera travels at most 92 percent of any vertical interval',
      [x <= y], z.And(0 <= pan(y)-pan(x), pan(y)-pan(x) <= R('.92')*(y-x)))
prove('above 3.2 m at least eight percent of the rise remains relative to the target',
      [R('3.2') <= x, x <= y], (y-pan(y))-(x-pan(x)) == R('.08')*(y-x))

# The centre at (x, y, 0) has this signed vertical image coordinate,
# up to a fixed positive multiplier. The camera looks along -Z at a
# downward pitch with horizontal distance D and vertical offset P.
def projected(offset):
    d, p = R('10.4'), R('1.74')
    return d*offset/(d*d + p*p - p*offset)


prove('the physical centre remains in front of the regular lens',
      [R('-1.3525') <= y, y <= R('7.1655')],
      z.And(-3 < y-pan(y), y-pan(y) < 2))
prove('a rising centre relative to the target cannot move down on screen',
      [-3 <= x, x < y, y <= 2], projected(x) < projected(y))

# Replay the control run and the four isolated interventions. Bound the
# one-axis update in engine/springs.hpp with ±0.001 N of measurement
# tolerance and 10^-7 m of positional rounding under zero normal impulse.
sample = json.loads(subprocess.check_output(
    ['node', 'witness.mjs'], cwd=Path(__file__).resolve().parent))['base']
if sample['impulse'] != 0 or sample['dt'] != .005:
    raise AssertionError('The recorded unloaded step has changed')
force = R(sample['force'])
velocity = (R(sample['velocity']) + x*step/R(sample['mass'])) * (1-R(sample['damping'])*step)
prove('tick 890 necessarily lifts node 35 by over 47 cm at the measured force',
      [z.Abs(x-force) <= R('.001'), z.Abs(y) <= R('.0000001')],
      velocity*step+y > R('.47'))
