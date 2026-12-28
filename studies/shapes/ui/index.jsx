// shadcn/ui, New York registry (ui.shadcn.com/r/styles/new-york-v4).
// Local JSX copies use the studio's CSS on the registry slots and import
// only the Radix primitives we ship in the standalone page. See LICENSE.md.
import * as React from 'react'
import * as Slot from '@radix-ui/react-slot'
import * as SliderPrimitive from '@radix-ui/react-slider'
import * as TabsPrimitive from '@radix-ui/react-tabs'
import * as ToggleGroupPrimitive from '@radix-ui/react-toggle-group'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'

export function Button({variant = 'default', size = 'default', asChild = false, ...props}) {
  const Comp = asChild ? Slot.Root : 'button'
  return <Comp {...props} data-slot="button" data-variant={variant} data-size={size} />
}

export function Slider({defaultValue, value, min = 0, max = 100, labels, ...props}) {
  const values = React.useMemo(() =>
    Array.isArray(value) ? value : Array.isArray(defaultValue) ? defaultValue : [min, max],
  [value, defaultValue, min, max])
  return (
    <SliderPrimitive.Root data-slot="slider" defaultValue={defaultValue}
      value={value} min={min} max={max} {...props}>
      <SliderPrimitive.Track data-slot="slider-track">
        <SliderPrimitive.Range data-slot="slider-range" />
      </SliderPrimitive.Track>
      {values.map((_, index) =>
        <SliderPrimitive.Thumb key={index} data-slot="slider-thumb" aria-label={labels[index]} />
      )}
    </SliderPrimitive.Root>
  )
}

export function Tabs({orientation = 'horizontal', ...props}) {
  return <TabsPrimitive.Root data-slot="tabs" data-orientation={orientation} orientation={orientation} {...props} />
}

export function TabsList({variant = 'default', ...props}) {
  return <TabsPrimitive.List data-slot="tabs-list" data-variant={variant} {...props} />
}

export function TabsTrigger(props) {
  return <TabsPrimitive.Trigger data-slot="tabs-trigger" {...props} />
}

export function TabsContent(props) {
  return <TabsPrimitive.Content data-slot="tabs-content" {...props} />
}

export function ToggleGroup({spacing = 0, ...props}) {
  return <ToggleGroupPrimitive.Root data-slot="toggle-group" data-spacing={spacing}
    style={{'--gap': spacing}} {...props} />
}

export function ToggleGroupItem(props) {
  return <ToggleGroupPrimitive.Item data-slot="toggle-group-item" {...props} />
}

export function TooltipProvider({delayDuration = 450, ...props}) {
  return <TooltipPrimitive.Provider data-slot="tooltip-provider" delayDuration={delayDuration} {...props} />
}

export function Tooltip(props) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

export function TooltipTrigger(props) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

export function TooltipContent({sideOffset = 6, children, ...props}) {
  return <TooltipPrimitive.Portal>
    <TooltipPrimitive.Content data-slot="tooltip-content" sideOffset={sideOffset} {...props}>
      {children}
      <TooltipPrimitive.Arrow />
    </TooltipPrimitive.Content>
  </TooltipPrimitive.Portal>
}
