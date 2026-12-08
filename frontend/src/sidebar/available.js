import { isSecondaryInstrument } from './secondaryInstruments.js';

const VALID_RESPONSES = new Set(['ja', 'kanske']);

export function computeAvailable(event) {
    const placed = new Set((event.lineup || []).map(e => e.userId));
    const signups = Object.entries(event.signups || {});

    // Members with a valid signup on a non-secondary instrument — they are
    // hidden from secondary (skakagogo) sections.
    const hasPrimary = new Set();
    for (const [instrument, entries] of signups) {
        if (isSecondaryInstrument(instrument)) continue;
        for (const e of entries) if (VALID_RESPONSES.has(e.response)) hasPrimary.add(e.id);
    }

    const result = {};
    for (const [instrument, entries] of signups) {
        const secondary = isSecondaryInstrument(instrument);
        const filtered = entries.filter(e =>
            VALID_RESPONSES.has(e.response) && !placed.has(e.id)
            && !(secondary && hasPrimary.has(e.id))
        );
        if (filtered.length > 0) result[instrument] = filtered;
    }
    return result;
}

export function renderAvailable(container, event) {
    container.replaceChildren();
    const available = computeAvailable(event);
    for (const [instrument, entries] of Object.entries(available)) {
        const section = document.createElement('details');
        section.className = 'available-section';
        section.open = true;

        const header = document.createElement('summary');
        header.textContent = instrument;
        section.appendChild(header);

        for (const entry of entries) {
            const row = document.createElement('div');
            row.className = 'available-row';
            row.dataset.userId = entry.id;
            row.dataset.instrument = instrument;
            row.textContent = entry.name;
            section.appendChild(row);
        }

        container.appendChild(section);
    }
}
