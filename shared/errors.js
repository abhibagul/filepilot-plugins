// Errors as people read them.

/** The message of an error (or of whatever was thrown). */
export const errorText = (e) => String((e && e.message) || e);

/** Whether a run ended because the person pressed Stop (FilePilot's "Stopped…" error). */
export const isStop = (e) => /^Stopped/.test(errorText(e));

/** In a catch: let Stop through (the run ends), and go on after any other error. */
export const notStopped = (e) => {
  if (isStop(e)) throw e;
};
