import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

// Name tags and ground markings are painted with this font, so fetch it early.
void document.fonts?.load('700 32px "Big Shoulders Display Variable"')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
