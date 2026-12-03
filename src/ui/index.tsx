import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { initializeStudio } from '../studio/studio.tsx';
import { Landing } from './landing';
import { StudioDialogs, StudioWorkspace } from './studio-layout';

function App() {
  useEffect(initializeStudio, []);
  return (
    <>
      <a className="skip-link" href="#main-content">Bỏ qua điều hướng</a>
      <Landing />
      <StudioWorkspace />
      {createPortal(<StudioDialogs />, document.body)}
    </>
  );
}

const root = createRoot(document.getElementById('app')!);
root.render(<App />);
