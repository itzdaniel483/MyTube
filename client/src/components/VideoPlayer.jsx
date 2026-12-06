import React, { useRef, useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { clock } from '../lib/watch';

// Plays a video, resumes where this person left off (with a quiet "Start over"), and
// reports progress to the server about every 10 seconds. The public read-only demo never reports.
const VideoPlayer = ({ src, videoId, startAt = 0, type = 'video/mp4' }) => {
    const { readOnly } = useAuth();
    const ref = useRef(null);
    const lastSent = useRef(0);
    const [resumedAt, setResumedAt] = useState(0);

    const send = useCallback((force) => {
        const v = ref.current;
        if (readOnly || !videoId || !v || !isFinite(v.duration) || v.duration <= 0) return;
        const now = Date.now();
        if (!force && now - lastSent.current < 10000) return;
        lastSent.current = now;
        fetch(`/api/videos/${videoId}/progress`, {
            method: 'PUT', credentials: 'include', keepalive: true,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ seconds: Math.min(v.currentTime, v.duration), duration: v.duration }),
        }).catch(() => {});
    }, [readOnly, videoId]);

    useEffect(() => () => send(true), [send]);   // save the spot when leaving the page

    const onLoaded = () => {
        const v = ref.current;
        if (v && startAt >= 5 && v.duration && startAt < v.duration * 0.95) {
            v.currentTime = startAt;
            setResumedAt(startAt);
        }
    };

    return (
        <div className="w-full max-w-5xl mx-auto">
            <div className="relative rounded-2xl overflow-hidden bg-black">
                <video
                    ref={ref}
                    controls
                    playsInline
                    className="w-full h-auto max-h-[70vh]"
                    src={src}
                    onLoadedMetadata={onLoaded}
                    onTimeUpdate={() => send(false)}
                    onPause={() => send(true)}
                    onEnded={() => send(true)}
                >
                    <source src={src} type={type} />
                    Your browser does not support the video tag.
                </video>
            </div>
            {resumedAt > 0 && (
                <div className="mt-resume" role="status">
                    <span>Resumed at {clock(resumedAt)}</span>
                    <button type="button" onClick={() => { if (ref.current) ref.current.currentTime = 0; setResumedAt(0); }}>Start over</button>
                </div>
            )}
        </div>
    );
};

export default VideoPlayer;
