// The ghost in the reading corner. It reads the open project in its own cloth, leafs through it
// while it loads, looks up at the book you point at, and sleeps when nothing is open.
window.createGhost = function createGhost(scene) {
  const gaze = scene.querySelector('#gaze');
  const held = scene.querySelector('#held');
  const ghost = scene.querySelector('.ghost');
  const corner = scene.closest('.nook');
  return {
    feel(mood, cloth) {
      if (scene.dataset.mood !== mood) scene.dataset.mood = mood;
      corner.classList.toggle('dark', mood === 'asleep');
      if (cloth) held.setAttribute('fill', cloth);
    },
    look(at) {
      if (!at) { gaze.style.translate = ''; return; }
      const a = at.getBoundingClientRect();
      const b = ghost.getBoundingClientRect();
      const dx = a.left + a.width / 2 - (b.left + b.width / 2);
      const dy = a.top + a.height / 2 - (b.top + b.height / 3);
      const far = Math.hypot(dx, dy) || 1;
      gaze.style.translate = `${((dx / far) * 3.2 - 1).toFixed(1)}px ${((dy / far) * 3 + 1).toFixed(1)}px`;
    },
  };
};
