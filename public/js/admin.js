// An older open tab may still load the previous HTML shell.
if (!document.getElementById('admin-root')) {
  const container = document.createElement('div');
  container.id = 'admin-root';
  document.body.replaceChildren(container);
}
import('/dist/admin.js');
