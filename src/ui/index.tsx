import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { initializeStudio } from '../studio/studio.jsx';
import { Landing } from './landing';
import { StudioDialogs, StudioWorkspace } from './studio-layout';

function App() {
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
flushSync(() => root.render(<App />));

initializeStudio();
const lucian = '/js/lucian-v15.js?v=15';
void import(/* @vite-ignore */ lucian);
