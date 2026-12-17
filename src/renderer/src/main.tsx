import '@fontsource/anton/400.css';
import '@fontsource/dm-mono/400.css';
import '@fontsource/dm-mono/500.css';
import '@fontsource-variable/archivo';
import './styles/app.css';
import './styles/editor.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installHalftones } from './lib/halftone';
import { installTransitions } from './lib/nav';

installHalftones();
installTransitions();
createRoot(document.getElementById('root')!).render(<App />);
