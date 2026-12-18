import { ReactDOM, h } from './vendor'
import { injectStyles } from './styles'
import { post } from './runtime'
import { BomReviewApp } from './app-shell'

injectStyles()
ReactDOM.createRoot(document.getElementById('root')).render(h(BomReviewApp))
post('ready')
