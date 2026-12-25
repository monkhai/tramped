"""Prove the shipped difficulty arithmetic against the FIG per-element rules."""
import operator as op
from pathlib import Path
import subprocess

import esprima
import z3 as z


ROOT = Path(__file__).resolve().parents[1]
NAMES = ('judgedHalfTwists', 'elementDifficulty')
SOURCE = subprocess.check_output(['node', '--input-type=module', '-e', '''
  import {judgedHalfTwists, elementDifficulty} from './web/difficulty.js'
  console.log(judgedHalfTwists.toString())
  console.log(elementDifficulty.toString())
'''], cwd=ROOT).decode()
FUNCTIONS = {fn.id.name: fn for fn in esprima.parseScript(SOURCE).body}
assert tuple(FUNCTIONS) == NAMES
OPERATORS = {'+': op.add, '-': op.sub, '*': op.mul, '/': op.truediv, '%': op.mod,
             '===': op.eq, '>=': op.ge, '&&': z.And}


def maximum(a, b):
    return z.If(a >= b, a, b)


def from_js(name, *arguments):
    fn = FUNCTIONS[name]
    assert len(fn.params) == len(arguments)
    env = dict(zip((p.name for p in fn.params), arguments))

    def expression(node):
        if node.type == 'Literal':
            return z.RealVal(node.raw) if '.' in node.raw else z.IntVal(node.value)
        if node.type == 'Identifier':
            return env[node.name]
        if node.type in ('BinaryExpression', 'LogicalExpression'):
            return OPERATORS[node.operator](expression(node.left), expression(node.right))
        if node.type == 'ConditionalExpression':
            return z.If(expression(node.test), expression(node.consequent), expression(node.alternate))
        if node.type == 'MemberExpression' and node.computed and node.object.type == 'ArrayExpression':
            index = expression(node.property)
            return z.Sum([z.If(index == i, expression(item), 0)
                          for i, item in enumerate(node.object.elements)])
        if node.type == 'CallExpression' and node.callee.object.name == 'Math':
            args = [expression(arg) for arg in node.arguments]
            method = node.callee.property.name
            if method == 'floor':
                # The shipped integer division here is floored on nonnegative inputs.
                return args[0] if z.is_int(args[0]) else z.ToInt(args[0])
            if method == 'ceil':
                return -z.ToInt(-args[0])
            if method == 'max':
                return maximum(*args)
        raise ValueError(node.type)

    def block(statements):
        statement, *rest = statements
        if statement.type == 'ReturnStatement':
            assert not rest
            return expression(statement.argument)
        if statement.type == 'IfStatement' and not statement.alternate and statement.consequent.type == 'ReturnStatement':
            return z.If(expression(statement.test), expression(statement.consequent.argument), block(rest))
        if statement.type == 'VariableDeclaration' and statement.kind == 'const':
            declaration, = statement.declarations
            env[declaration.id.name] = expression(declaration.init)
            return block(rest)
        raise ValueError(statement.type)

    return block(fn.body.body)


def prove(label, domain, claim):
    solver = z.Solver()
    solver.add(domain, z.Not(claim))
    result = solver.check()
    if result != z.unsat:
        raise RuntimeError(f'{label}: {result}, {solver.model() if result == z.sat else solver.reason_unknown()}')
    print(label + ' proved')


t = z.Real('turns')
credit = from_js('judgedHalfTwists', t)
# §21.4.3: Half twist h starts strictly above its lower threshold. At the next
# threshold itself the previous h is still credited. Adjacent intervals partition t >= 0.
prove('Twist credit at every threshold', t >= 0,
      z.And(credit >= 0, 4*t <= 2*credit+1, z.Or(credit == 0, 4*t > 2*credit-1)))

q, h = z.Ints('quarters half_twists')
position, back, jump = z.Bools('pike_or_straight backward shaped_jump_or_seat_drop')


def band(lo, hi):
    return z.And(q >= lo, q <= hi)


# Direct rule bands in §17.1. Count all quarters, then apply the difference
# between the quarter rate and the stated complete somersault values.
base = q + z.If(q >= 4, 1, 0) + z.If(q >= 8, 1, 0) + z.If(q >= 12, 2, 0) + z.If(q >= 16, 2, 0)
form = z.If(z.And(position, band(4, 7), h == 0), 1, 0)
form += z.If(position, z.If(q >= 8, 2, 0) + z.If(q >= 12, 1, 0) + z.If(q >= 16, 1, 0), 0)
direction = z.If(back, z.If(band(8, 11), 1, 0) + z.If(band(12, 15), 2, 0) + z.If(q == 16, 3, 0), 0)
twist = h + z.If(z.And(band(8, 11), h > 4), h - 4, 0)
twist += z.If(z.And(band(12, 15), h > 2), 2*(h - 2), 0) + z.If(band(16, 19), 2*h, 0)
nonrotating = z.If(z.And(q == 0, h == 0, jump), 1, 0)
actual = from_js('elementDifficulty', q, h, position, back, jump)
prove('All element difficulty bands and bonuses', z.And(band(0, 19), h >= 0),
      actual == base + form + direction + twist + nonrotating)
prove('Somersault schedule upper bound', z.And(q >= 20, h >= 0), actual == 0)
