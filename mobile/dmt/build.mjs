import {mkdir} from 'node:fs/promises'
import {standalone} from '../../web/home/pages.mjs'

const output = new URL('./build/', import.meta.url)
await mkdir(output, {recursive:true})
const bytes = await standalone('phone', new URL('DoubleMini.html', output))
console.log('Built offline Double Mini for iOS · ' + (bytes/1e6).toFixed(2) + ' MB')
