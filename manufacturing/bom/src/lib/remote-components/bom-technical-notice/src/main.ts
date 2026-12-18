import { ReactDOM, h } from '../../bom-review/src/vendor'
import { injectStyles } from '../../bom-review/src/styles'
import { post } from '../../bom-review/src/runtime'
import { TechnicalNoticeApp } from './app-shell'

injectStyles()
ReactDOM.createRoot(document.getElementById('root')).render(h(TechnicalNoticeApp))
post('ready')
