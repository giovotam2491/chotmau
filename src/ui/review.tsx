import React from 'react';
import { createRoot } from 'react-dom/client';
import { ReviewPage } from './review-page.jsx';

createRoot(document.getElementById('review-app')!).render(<ReviewPage />);
