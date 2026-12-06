import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { minutesLeft, viewsLabel } from '../lib/watch';

// progress: optional { seconds, duration } for this person. Shows a bar and "N min left".
const VideoCard = ({ video, onClick, onDelete, progress }) => {
    const { user, readOnly } = useAuth();
    const [showConfirm, setShowConfirm] = useState(false);
    const views = viewsLabel(video.viewCount);
    const left = progress ? minutesLeft(progress.seconds, progress.duration) : '';
    const pct = progress && progress.duration ? Math.min(100, Math.round((progress.seconds / progress.duration) * 100)) : 0;

    const stop = (e) => e.stopPropagation();

    return (
        <div className="group relative">
            <button type="button" className="mt-card" onClick={() => onClick(video)} aria-label={`Play ${video.title}${left ? `, ${left}` : ''}`}>
                <div className="mt-im">
                    {video.thumbnail ? (
                        <img src={`${video.thumbnail}`} alt="" />
                    ) : (
                        <div className="w-full h-full flex items-center justify-center text-4xl">▶</div>
                    )}
                    {left && <span className="mt-dur">{left}</span>}
                    {pct > 0 && <div className="mt-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Watched"><i style={{ width: `${pct}%` }} /></div>}
                </div>
                <span className="mt-title">{video.title}</span>
                <span className="mt-meta">
                    {video.category}{views ? ` · ${views}` : ''}
                </span>
            </button>

            {user?.role === 'admin' && !readOnly && onDelete && (
                <button
                    type="button"
                    onClick={(e) => { stop(e); setShowConfirm(true); }}
                    className="absolute top-2 right-2 w-10 h-10 bg-red-600 text-white rounded-full opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity z-10"
                    title="Delete video"
                    aria-label={`Delete ${video.title}`}
                >
                    🗑
                </button>
            )}

            {showConfirm && (
                <div className="absolute inset-0 bg-white/95 flex flex-col items-center justify-center p-4 z-20 text-center rounded-2xl border border-dark-700">
                    <p className="font-semibold mb-4">Delete this video?</p>
                    <div className="flex gap-2">
                        <button type="button" onClick={(e) => { stop(e); onDelete(video.id); setShowConfirm(false); }} className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium">Confirm</button>
                        <button type="button" onClick={(e) => { stop(e); setShowConfirm(false); }} className="px-4 py-2 bg-gray-600 text-white rounded-lg text-sm font-medium">Cancel</button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default VideoCard;
