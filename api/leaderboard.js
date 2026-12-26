import {database} from '../server/db.js'
import {handler} from '../server/handler.js'

export default handler(database())
