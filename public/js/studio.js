// An older open tab may still load the previous HTML shell.
if (!document.getElementById('app')) {
  const container = document.createElement('div');
  container.id = 'app';
  document.body.replaceChildren(container);
}
import('/dist/index.js');
