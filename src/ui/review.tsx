import React from 'react';
import { createRoot } from 'react-dom/client';
import { ReviewPage } from './review-page.tsx';

createRoot(document.getElementById('review-app')!).render(<ReviewPage />);
