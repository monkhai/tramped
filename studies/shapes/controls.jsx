import {ChevronDown} from 'lucide-react'
import {Button, ToggleGroup, ToggleGroupItem, Tooltip, TooltipContent, TooltipTrigger} from './ui'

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
