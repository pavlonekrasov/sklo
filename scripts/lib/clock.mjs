export const clock = () => {
  const real = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  const OURS = 1e6;
  let waiting = new Map();
  let id = OURS;
  let held = false;
  let now = 0;
  const { get: happened } = Object.getOwnPropertyDescriptor(Event.prototype, "timeStamp");
  const times = new WeakMap();
  Object.defineProperty(Event.prototype, "timeStamp", {
    configurable: true,
    enumerable: true,
    get() {
      if (!times.has(this)) times.set(this, held ? now : happened.call(this));
      return times.get(this);
    },
  });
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
