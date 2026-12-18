import * as React from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './App.tsx'
import { ToastHost } from './components.tsx'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <ToastHost />
  </React.StrictMode>,
)
