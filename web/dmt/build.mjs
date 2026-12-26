import {standalone} from '../home/pages.mjs'

await standalone('dmt', new URL('./index.html', import.meta.url))
