import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { recarregarSeVersaoMudou } from './recarregarVersao';

recarregarSeVersaoMudou();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
