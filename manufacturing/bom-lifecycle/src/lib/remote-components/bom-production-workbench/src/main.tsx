import * as React from 'react'
import { createRoot } from 'react-dom/client'
import '@xpert-ai/plugin-shadcn-ui/style.css'
import { FulfillmentWorkbench } from '../../fulfillment-workbench/FulfillmentWorkbench'
import '../../fulfillment-workbench/app.css'

const root = document.getElementById('root')
if (!root) throw new Error('Remote view root element is missing')
createRoot(root).render(<FulfillmentWorkbench kind="production" />)
