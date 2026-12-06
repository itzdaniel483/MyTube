// Small helpers for watch progress and labels (UI only; the server owns the data).
export function minutesLeft(seconds, duration) {
    const left = Math.max(0, (Number(duration) || 0) - (Number(seconds) || 0));
    if (!duration) return '';
    if (left < 60) return 'under 1 min left';
    return `${Math.round(left / 60)} min left`;
}

export function viewsLabel(n) {
    n = Number(n) || 0;
    if (n <= 0) return '';                       // hidden at zero
    const text = n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '')}K` : String(n);
    return `${text} view${n === 1 ? '' : 's'}`;
}

export function clock(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const mm = h ? String(m).padStart(2, '0') : String(m);
    return `${h ? h + ':' : ''}${mm}:${String(s).padStart(2, '0')}`;
}

// A video counts as "in progress" if some of it was watched and it is not finished.
export function inProgress(item) {
    return item && !item.completed && Number(item.seconds) >= 5 && Number(item.duration) > 0;
}

export function dayGroup(iso) {
    const d = new Date(iso); if (isNaN(d)) return 'Earlier';
    const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((start(new Date()) - start(d)) / 86400000);
    return diff <= 0 ? 'Today' : diff === 1 ? 'Yesterday' : 'Earlier';
}
