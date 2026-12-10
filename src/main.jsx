import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import KineticCalculator from './KineticCalculator.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <KineticCalculator />
  </StrictMode>,
);
