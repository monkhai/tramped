import {standalone} from './home/pages.mjs'

await standalone('trampoline', new URL('./index.html', import.meta.url))
await standalone('turntable', new URL('./turntable.html', import.meta.url))
