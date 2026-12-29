// Keep the packaged game available on devices when Metro is offline.
const {appendFileSync,existsSync,readFileSync} = require('node:fs')

const env = 'ios/.xcode.env.local'
const setting = 'unset SKIP_BUNDLING'
const current = existsSync(env) ? readFileSync(env,'utf8') : ''
if (!current.split(/\r?\n/).includes(setting)) appendFileSync(env,'\n' + setting + '\n')
