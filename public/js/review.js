// An older open tab may still load the previous HTML shell.
if (!document.getElementById('review-app')) {
  const container = document.createElement('div');
  container.id = 'review-app';
  document.body.replaceChildren(container);
}
import('/dist/review.js');
