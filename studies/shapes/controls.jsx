import {useState} from 'react'
import {ChevronDown} from 'lucide-react'
import {Button, ToggleGroup, ToggleGroupItem, Tooltip, TooltipContent, TooltipTrigger} from './ui'
import {clamp} from './motion.js'

export function Tool({name, hint, children, variant = 'ghost', size = 'icon', ...props}) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <Button variant={variant} size={size} aria-label={name} {...props}>{children}</Button>
    </TooltipTrigger>
    <TooltipContent>{hint ?? name}</TooltipContent>
  </Tooltip>
}

export function Choices({label, options, value, onChange, className}) {
  return <ToggleGroup type="single" role="radiogroup" aria-label={label} className={className}
    value={value} onValueChange={next => { if (next) onChange(next) }}>
    {Object.entries(options).map(([id, content]) =>
      <ToggleGroupItem key={id} value={id}>{content}</ToggleGroupItem>)}
  </ToggleGroup>
}

export function Select({label, value, children, onChange, ...props}) {
  return <div className="select">
    <select aria-label={label} value={value} onChange={event => onChange(event.target.value)} {...props}>
      {children}
    </select>
    <ChevronDown aria-hidden size={13} />
  </div>
}

export function NumberField({label, value, unit, min, max, onChange, step = 1, onFocus}) {
  const [input, setInput] = useState(null)
  return <span className="number">
    <input type="number" aria-label={label} value={input ?? value} min={min} max={max} step={step}
      onFocus={e => { onFocus?.(); e.target.select() }}
      onChange={e => setInput(e.target.value)}
      onBlur={e => {
        const n = e.target.valueAsNumber
        if (input !== null && Number.isFinite(n)) {
          const next = clamp(Number((Math.round(n / step) * step).toFixed(2)), min, max)
          if (next !== value) onChange(next)
        }
        setInput(null)
      }}
      onKeyDown={e => {
        if (e.key === 'Escape') { e.target.value = value; e.target.blur() }
        else if (e.key === 'Enter') e.target.blur()
      }} />
    {unit}
  </span>
}
