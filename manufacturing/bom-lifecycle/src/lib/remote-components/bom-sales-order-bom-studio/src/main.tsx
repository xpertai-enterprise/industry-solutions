import * as React from 'react'
import { createRoot } from 'react-dom/client'
import '../../shared/workbench.css'
import { DocumentBomStudio } from '../../document-bom-studio/DocumentBomStudio'

const root = document.getElementById('root')
if (!root) throw new Error('Remote view root element is missing')
createRoot(root).render(<DocumentBomStudio kind="sales_order" />)
