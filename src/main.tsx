import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {installByokFetchInterceptor} from './lib/byokVault.ts';

installByokFetchInterceptor();

createRoot(document.getElementById('root')!).render(<App />);
