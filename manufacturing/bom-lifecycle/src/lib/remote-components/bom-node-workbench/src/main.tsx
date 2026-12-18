import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { BomFlowApp } from '../../bom-lifecycle-flow/src/App'
const root = document.getElementById('root')
if (!root) throw new Error('Remote view root element is missing')
createRoot(root).render(<BomFlowApp workspaceOnly />)
