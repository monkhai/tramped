import {preparePanel} from '../visuals/panel-fields.js'

self.onmessage = ({data:{side,pelvis}}) => {
  const panel = preparePanel(side,pelvis)
  const fields = [...Object.values(panel), ...Object.values(panel.fields)]
  self.postMessage(panel, fields.filter(ArrayBuffer.isView).map(a => a.buffer))
}
