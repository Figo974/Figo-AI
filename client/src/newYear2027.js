export const NEW_YEAR_2027_DISMISSAL_KEY = "figoai_new_year_2027_dismissed";

// Date's non-UTC getters intentionally use the browser's current local timezone.
export function isNewYear2027CelebrationDate(date = new Date()) {
  return date.getFullYear() === 2027 && date.getMonth() === 0 && date.getDate() === 1;
}

export function millisecondsUntilNextLocalMidnight(date = new Date()) {
  const nextMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return Math.max(1, nextMidnight.getTime() - date.getTime());
}

export function wasNewYear2027Dismissed() {
  try {
    return window.localStorage.getItem(NEW_YEAR_2027_DISMISSAL_KEY) === "yes";
  } catch {
    return false;
  }
}

export function dismissNewYear2027() {
  try {
    window.localStorage.setItem(NEW_YEAR_2027_DISMISSAL_KEY, "yes");
  } catch {
    // The in-memory state still closes the celebration if storage is unavailable.
  }
}
