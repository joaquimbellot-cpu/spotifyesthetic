import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { retryImages } from './cover.js'
import { ErrorBoundary } from './ErrorBoundary.jsx'
import './styles.css'

retryImages()
createRoot(document.getElementById('root')).render(<StrictMode><ErrorBoundary><App /></ErrorBoundary></StrictMode>)
