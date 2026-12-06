import React, { useState } from 'react';
import { dayGroup, minutesLeft } from '../lib/watch';

// Watch history grouped Today / Yesterday / Earlier. Remove one item, or clear all behind a confirm.
const History = ({ items, onOpen, onRemove, onClear }) => {
    const [confirm, setConfirm] = useState(false);
    const groups = ['Today', 'Yesterday', 'Earlier'];
    const by = (g) => items.filter(i => dayGroup(i.updatedAt) === g);

    return (
        <div>
            <div className="flex items-center mb-2">
                <h1 className="flex-1 m-0" style={{ fontSize: 24, fontWeight: 650 }}>History</h1>
                {items.length > 0 && !confirm && (
                    <button type="button" className="mt-b2" onClick={() => setConfirm(true)}>Clear all</button>
                )}
                {confirm && (
                    <span className="flex items-center gap-2" role="alertdialog" aria-label="Clear history?">
                        <span style={{ fontSize: 14 }}>Clear everything?</span>
                        <button type="button" className="mt-b1" onClick={() => { setConfirm(false); onClear(); }}>Yes, clear</button>
                        <button type="button" className="mt-b2" onClick={() => setConfirm(false)}>Cancel</button>
                    </span>
                )}
            </div>
            {items.length === 0 && <p className="text-gray-400" style={{ marginTop: 24 }}>Nothing here yet. Videos you watch will show up here.</p>}
            {groups.map(g => by(g).length > 0 && (
                <section key={g}>
                    <div className="mt-hg">{g}</div>
                    {by(g).map(i => {
                        const pct = i.duration ? Math.min(100, Math.round((i.seconds / i.duration) * 100)) : 0;
                        return (
                            <div className="mt-hi" key={i.videoId}>
                                <button type="button" className="mt-card" style={{ width: 150, flex: 'none' }} onClick={() => onOpen(i.video)} aria-label={`Play ${i.video.title}`}>
                                    <div className="mt-im" style={{ borderRadius: 10 }}>
                                        {i.video.thumbnail && <img src={i.video.thumbnail} alt="" />}
                                        {pct > 0 && <div className="mt-bar"><i style={{ width: `${pct}%` }} /></div>}
                                    </div>
                                </button>
                                <div style={{ minWidth: 0 }}>
                                    <button type="button" onClick={() => onOpen(i.video)} className="mt-title" style={{ marginTop: 0, background: 'none', border: 0, padding: 0, textAlign: 'left', cursor: 'pointer', maxWidth: '100%' }}>{i.video.title}</button>
                                    <span className="mt-meta">{i.completed ? 'Watched' : minutesLeft(i.seconds, i.duration)}</span>
                                </div>
                                <button type="button" className="mt-x" onClick={() => onRemove(i.videoId)} aria-label={`Remove ${i.video.title} from history`}>✕</button>
                            </div>
                        );
                    })}
                </section>
            ))}
        </div>
    );
};

export default History;
