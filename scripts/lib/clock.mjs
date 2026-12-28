/**
 * For `addInitScript`. Lets a page run frame by frame: `window.hold()` stops its clock, `window.step(frames)`
 * moves it on by 60ths of a second, and `window.release()` lets it run again.
 */
export const clock = () => {
  const real = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  const OURS = 1e6;
  let waiting = new Map();
  let id = OURS;
  let held = false;
  let now = 0;
  window.requestAnimationFrame = (callback) => {
    if (!held) return real(callback);
    waiting.set(++id, callback);
    return id;
  };
  window.cancelAnimationFrame = (which) => (which > OURS ? void waiting.delete(which) : cancel(which));
  window.hold = () =>
    new Promise((resolve) =>
      real(() => {
        held = true;
        // What was asked for earlier in this frame still comes with the next one.
        real((time) => {
          now = time;
          resolve();
        });
      }),
    );
  window.step = async (frames) => {
    for (let i = 0; i < frames; i++) {
      now += 1000 / 60;
      const due = waiting;
      waiting = new Map();
      for (const callback of due.values()) callback(now);
      await new Promise((resolve) => setTimeout(resolve));
    }
  };
  window.release = () => {
    held = false;
    const due = waiting;
    waiting = new Map();
    for (const callback of due.values()) real(callback);
  };
};
