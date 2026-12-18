import * as React from 'react'
import { createRoot } from 'react-dom/client'
import '@xpert-ai/plugin-shadcn-ui/style.css'
import { DocumentBomStudio } from '../../document-bom-studio/DocumentBomStudio'
import '../../document-bom-studio/app.css'

const root = document.getElementById('root')
if (!root) throw new Error('Remote view root element is missing')
createRoot(root).render(<DocumentBomStudio kind="sales_order" />)
