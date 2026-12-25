"""Prove the shipped twist accounting rule over exact real numbers."""

import operator
from pathlib import Path
import subprocess

import esprima
import z3


root = Path(__file__).resolve().parents[1]
source = subprocess.check_output([
    'node', '--input-type=module', '-e',
    "import {twistTapAtLanding} from './web/flight.js'; console.log(twistTapAtLanding.toString())",
], cwd=root, text=True)
function, = esprima.parseScript(source).body
operators = {'-': operator.sub, '*': operator.mul, '<=': operator.le}
R = z3.RealVal


def classify(*args):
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

    *declarations, result = function.body.body
    for statement in declarations:
        if statement.type != 'VariableDeclaration' or statement.kind != 'const':
            raise ValueError(statement)
        for declaration in statement.declarations:
            values[declaration.id.name] = expr(declaration.init)
    if result.type != 'ReturnStatement' or result.argument.type != 'ObjectExpression':
        raise ValueError(result)
    return {field.key.name: expr(field.value) for field in result.argument.properties}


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
parts = classify(twist, start, target)
remaining, queued = parts['remaining'], parts['queued']

prove('a tap is either judged or carried at its full original size', valid,
      z3.Or(queued == amount, queued == 0), remaining >= 0, remaining <= amount*360,
      z3.Not(z3.And(queued > 0, remaining > 0)))
prove('an unstarted tap carries in full, including rounding noise at the boundary',
      valid+[twist <= start+eps], remaining == 0, queued == amount)
prove('a tap in progress contributes only its remaining angle',
      valid+[twist > start+eps, twist < target], remaining == (target-twist)*360, queued == 0)
prove('a completed tap cannot be counted or queued again', valid+[twist >= target],
      remaining == 0, queued == 0)

ordered = valid + [later_start >= target, z3.Or(later_amount == R('.25'), later_amount == R('.5'))]
later = classify(twist, later_start, later_start+later_amount)
prove('at most one tap in the ordered sequence can have a shortfall', ordered,
      z3.Not(z3.And(remaining > 0, later['remaining'] > 0)))
prove('the unstarted taps form a suffix that keeps the size of each tap', ordered+[queued > 0],
      later['queued'] == later_amount)
prove('following taps cannot add to the current turn’s landing shortfall', ordered+[remaining > 0],
      later['remaining'] == 0, later['queued'] == later_amount)

solver = z3.Solver()
solver.add(*valid, start == 0, amount == R('.5'), twist == 0, (target-twist)*360 > R('15.00000001'))
if solver.check() != z3.sat:
    raise AssertionError('expected a counterexample to the old Spring landing rule')
print('COUNTEREXAMPLE to the old rule: one tap, zero yaw, 180 degrees charged against the landing')
