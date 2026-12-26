import {database} from '../server/db.js'
import {iosHandler} from '../server/ios.js'

export default iosHandler(database())
