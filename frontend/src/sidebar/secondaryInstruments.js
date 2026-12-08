// Secondary instruments are ignored for a member who also has a "real"
// instrument signup: they don't appear in that section of the sidebar and
// "Placera alla" doesn't ask which one to use. A member whose only
// instrument is a secondary one is still listed/placed under it, and a dot
// already on the canvas can still be switched to it via the radial menu.
const SECONDARY = ['skakagogo'];

export function isSecondaryInstrument(name) {
    const n = String(name || '').toLowerCase();
    return SECONDARY.some(s => n.includes(s));
}

// Drop secondary instruments from a set/array when at least one
// non-secondary instrument remains. Returns a new Set.
export function dropSecondaryIfOthers(instruments) {
    const all = [...instruments];
    const primary = all.filter(i => !isSecondaryInstrument(i));
    return new Set(primary.length > 0 ? primary : all);
}
