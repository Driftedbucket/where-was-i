// Short messages in the corner. One that went wrong stays longer, and can be closed.
window.toast = function toast({ title, text = '', bad = false }) {
  const { el, button, calm } = window.dom;
  const box = el('div', bad ? 'toast bad' : 'toast');
  box.append(el('strong', '', title));
  if (text) box.append(el('p', '', text));

  let timer;
  const close = () => {
    clearTimeout(timer);
    if (calm.matches || document.hidden) return box.remove();
    box.animate({ opacity: [1, 0], translate: ['0 0', '0 10px'] }, { duration: 180, easing: 'ease-in', fill: 'forwards' })
      .finished.then(() => box.remove());
  };
  const wait = () => {
    clearTimeout(timer);
    if (!box.matches(':hover, :focus-within')) timer = setTimeout(close, bad ? 9000 : 5000);
  };
  if (bad) box.append(button('toast-btn', 'Close', close));
  box.addEventListener('mouseenter', () => clearTimeout(timer));
  box.addEventListener('focusin', () => clearTimeout(timer));
  box.addEventListener('mouseleave', wait);
  box.addEventListener('focusout', () => setTimeout(wait));

  const stack = document.getElementById('toasts');
  stack.append(box);
  while (stack.children.length > 3) stack.firstElementChild.remove();
  if (!calm.matches) box.animate({ opacity: [0, 1], translate: ['0 18px', '0 0'] }, { duration: 260, easing: 'cubic-bezier(.2, .9, .3, 1)' });
  wait();
};
