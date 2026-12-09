// Instrument identity, tied to Discord role IDs instead of role names.
//
// Signups and lineup entries carry the instrument as the role *name* (that's
// how the bot stores them). Names change when a role is renamed on Discord, so
// everything that styles or groups instruments (colour, abbreviation,
// auto-layout, secondary handling) goes through instrumentKey(name), which
// resolves a name to a stable internal key via the role ID.
//
// Name → ID comes from /api/instruments/roles (current guild role names).
// `names` below are fallbacks: used before/without that list (dev mode, API
// failure) and for older events that still carry a role's previous name.
const ROLES = {
    '1139439214346371173': { key: '1a',     names: ['1:a'] },
    '1139439271904821348': { key: '2a',     names: ['2:a'] },
    '1139439361037975602': { key: '3a',     names: ['3:a'] },
    '1139439416646062091': { key: '4a',     names: ['4:a'] },
    '1139438659750346802': { key: 'rep',    names: ['repinique', 'repenique'] },
    '1139439623962120292': { key: 'skak',   names: ['skak/agogo'], secondary: true },
    '1139438961429839922': { key: 'tarol',  names: ['tarol'] },
    '1139439688566976532': { key: 'timbal', names: ['timbal'] },
};

const KEY_INFO = Object.fromEntries(Object.values(ROLES).map(r => [r.key, r]));

const norm = (name) => String(name ?? '').trim().toLowerCase();

function defaultNameMap() {
    const map = new Map();
    for (const { key, names } of Object.values(ROLES)) {
        for (const n of names) map.set(norm(n), key);
    }
    return map;
}

let nameToKey = defaultNameMap();

// list: [{ id, name }] from /api/instruments/roles. Current names are added on
// top of the fallbacks, so a renamed role resolves under both names.
export function setInstrumentRoles(list) {
    nameToKey = defaultNameMap();
    for (const { id, name } of list || []) {
        const role = ROLES[id];
        if (role && name) nameToKey.set(norm(name), role.key);
    }
}

// Stable key ('1a', 'rep', 'skak', …) for an instrument name, or null if the
// name isn't a known instrument role.
export function instrumentKey(name) {
    return nameToKey.get(norm(name)) ?? null;
}

export function isSecondaryInstrument(name) {
    return KEY_INFO[instrumentKey(name)]?.secondary === true;
}
