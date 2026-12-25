"""Check twist timing and the shipped landing rule over exact real numbers."""

import json
import operator
from pathlib import Path
import subprocess

import esprima
import z3


root = Path(__file__).resolve().parents[1]
source, timing = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', """
  import {twistShortfall} from './web/flight.js'
  import {ReleaseFlight} from './web/release-flight.js'
  const game=new ReleaseFlight({jump:1,flip:1,twist:1},()=>1)
  game.press('Space')
  for(let i=0;i<400&&!game.count;i++)game.step()
  console.log(JSON.stringify([twistShortfall.toString(),{
    deadline:game.twistDeadline, preparation:game.twistPreparation('straight'),
    ...game.twistTiming('straight')
  }]))
"""], cwd=root, text=True), parse_float=str)
function, = esprima.parseScript(source).body
operators = {'-': operator.sub, '*': operator.mul, '<=': operator.le}
R = z3.RealVal


def shortfall(*args):
    values = {parameter.name: value for parameter, value in zip(function.params, args)}

    def expr(node):
        if node.type == 'Identifier':
            return values[node.name]
        if node.type == 'Literal':
            return R(node.raw)
        if node.type == 'BinaryExpression':
            return operators[node.operator](expr(node.left), expr(node.right))
        if node.type == 'ConditionalExpression':
            return z3.If(expr(node.test), expr(node.consequent), expr(node.alternate))
        if (node.type == 'CallExpression' and node.callee.type == 'MemberExpression'
                and not node.callee.computed and node.callee.object.name == 'Math'
                and node.callee.property.name == 'max'):
            a, b = [expr(argument) for argument in node.arguments]
            return z3.If(a >= b, a, b)
        raise ValueError(node)

    result, = function.body.body
    if result.type != 'ReturnStatement':
        raise ValueError(result)
    return expr(result.argument)


def prove(label, given, *claims):
    solver = z3.Solver()
    solver.set(timeout=10000)
    solver.add(*given)
    if solver.check() != z3.sat:
        raise AssertionError(f'{label}: premises are inconsistent or undecided')
    solver.add(z3.Not(z3.And(*claims)))
    outcome = solver.check()
    if outcome != z3.unsat:
        detail = solver.model() if outcome == z3.sat else solver.reason_unknown()
        raise AssertionError(f'{label}: {outcome} {detail}')
    print('PROVED', label)


twist, start, amount, later_start, later_amount = z3.Reals('twist start amount later_start later_amount')
eps = R('0.000000001')
target = start+amount
valid = [twist >= 0, start >= 0, z3.Or(amount == R('.25'), amount == R('.5'))]
remaining = shortfall(twist, start, target)

prove('a tap can contribute at most its original angle', valid,
      remaining >= 0, remaining <= amount*360)
prove('an unstarted tap contributes no shortfall, including rounding noise at the boundary',
      valid+[twist <= start+eps], remaining == 0)
prove('a tap in progress contributes only its remaining angle',
      valid+[twist > start+eps, twist < target], remaining == (target-twist)*360)
prove('a completed tap has no shortfall', valid+[twist >= target], remaining == 0)

ordered = valid + [later_start >= target, z3.Or(later_amount == R('.25'), later_amount == R('.5'))]
later = shortfall(twist, later_start, later_start+later_amount)
prove('at most one tap in the ordered sequence can have a shortfall', ordered,
      z3.Not(z3.And(remaining > 0, later > 0)))

press, dispatch = R('.795'), R('.850')
deadline = R(timing['deadline'])
need = sum(R(str(timing[key])) for key in ('preparation', 'ramp', 'cruise'))
solver = z3.Solver()
solver.add(press+need <= deadline+eps, dispatch+need > deadline+eps, dispatch < deadline)
if solver.check() != z3.sat:
    raise AssertionError('expected a counterexample to applying the tap at dispatch time')
print('COUNTEREXAMPLE: a tap at 795 ms fits the same flight and is rejected if applied at 850 ms')
