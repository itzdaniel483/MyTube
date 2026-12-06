import React, { useState, useEffect } from 'react';
import VideoPlayer from './components/VideoPlayer';
import VideoCard from './components/VideoCard';
import UploadForm from './components/UploadForm';
import VideoDetails from './components/VideoDetails';
import UserManagement from './components/UserManagement';
import SettingsPage from './components/SettingsPage';
import Trash from './components/Trash';
import MyVideos from './components/MyVideos';
import History from './components/History';
import { inProgress, minutesLeft, viewsLabel } from './lib/watch';
import { AuthProvider, useAuth } from './context/AuthContext';

const svg = (children) => <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;
const ICONS = {
  home: svg(<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />),
  search: svg(<><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>),
  history: svg(<><path d="M4 12a8 8 0 1 0 2.5-5.8" /><path d="M4 4v4h4M12 8v4l3 2" /></>),
  upload: svg(<path d="M12 5v14M5 12h14" />),
};

function AppContent() {
  const [view, setView] = useState('home'); // home, upload, watch, users, trash, myvideos
  const [videos, setVideos] = useState([]);
  const [currentVideo, setCurrentVideo] = useState(null);
  const [categories, setCategories] = useState([]);
  const [tags, setTags] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [history, setHistory] = useState([]);
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState(false);

  const { user, logout, login, loading, readOnly } = useAuth();

  const fetchVideos = async () => {
    try {
      const res = await fetch('/api/videos');
      const data = await res.json();
      setVideos(data);
    } catch (err) {
      console.error('Failed to fetch videos', err);
    }
  };

  const fetchHistory = async () => {
    try {
      const res = await fetch('/api/history', { credentials: 'include' });
      if (res.ok) setHistory(await res.json());
    } catch (err) {
      console.error('Failed to fetch history', err);
    }
  };

  const removeHistory = async (videoId) => {
    setHistory(h => h.filter(i => i.videoId !== videoId));
    try { await fetch(`/api/history/${videoId}`, { method: 'DELETE', credentials: 'include' }); } catch { /* shown again on next load */ }
  };

  const clearHistory = async () => {
    setHistory([]);
    try { await fetch('/api/history', { method: 'DELETE', credentials: 'include' }); } catch { /* shown again on next load */ }
  };

  const fetchMetadata = async () => {
    try {
      const catRes = await fetch('/api/categories');
      const tagRes = await fetch('/api/tags');
      setCategories(await catRes.json());
      setTags(await tagRes.json());
    } catch (err) {
      console.error('Failed to fetch metadata', err);
    }
  };

  useEffect(() => {
    if (user) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch videos when someone signs in
      fetchVideos();
      fetchMetadata();
      fetchHistory();
    }
  }, [user]);

  useEffect(() => {
    if ((view === 'home' || view === 'history') && user) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- refresh the gallery and history when returning
      fetchVideos();
      fetchHistory();
    }
  }, [view, user]);

  const handleUploadSuccess = (newVideo) => {
    setVideos([...videos, newVideo]);
    fetchMetadata(); // Refresh tags/categories
    setView('home');
  };

  const handleVideoClick = (video) => {
    setCurrentVideo(video);
    setView('watch');
  };

  const handleUploadClick = () => {
    setView('upload');
  };

  const handleVideoDelete = async (videoId) => {
    try {
      const res = await fetch(`/api/videos/${videoId}`, {
        method: 'DELETE',
        credentials: 'include'
      });

      if (res.ok) {
        setVideos(videos.filter(v => v.id !== videoId));
      } else {
        console.error('Failed to delete video');
      }
    } catch (err) {
      console.error('Error deleting video', err);
    }
  };

  const filteredVideos = videos.filter(video => {
    if (selectedCategory && video.category !== selectedCategory) return false;
    if (selectedTag && (!video.tags || !video.tags.includes(selectedTag))) return false;
    return true;
  });

  if (loading) {
    return (
      <div className="mt min-h-screen bg-dark-900 flex items-center justify-center text-white">
        <div className="text-center animate-pulse">
          <h2 className="text-2xl font-bold mb-4">Authenticating...</h2>
          <p className="text-gray-400">Verifying your access via Cloudflare Zero Trust</p>
        </div>
      </div>
    );
  }

  if (!user) {
    const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

    return (
      <div className="mt min-h-screen bg-dark-900 flex items-center justify-center text-white">
        <div className="text-center max-w-2xl mx-4">
          {/* Logo/Icon */}
          <div className="text-6xl mb-6">🎬</div>

          {/* Main Heading */}
          <h1 className="text-5xl font-bold mb-4 bg-gradient-to-r from-primary-400 to-purple-500 bg-clip-text text-transparent">
            Welcome to MyTube
          </h1>

          <p className="text-xl text-gray-300 mb-8">
            Your private video hosting platform, secured by Cloudflare Zero Trust
          </p>

          {/* Features */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
            <div className="bg-dark-800 p-6 rounded-xl border border-dark-700">
              <div className="text-3xl mb-3">🔒</div>
              <h3 className="font-bold mb-2">Secure Access</h3>
              <p className="text-sm text-gray-400">Protected by enterprise-grade authentication</p>
            </div>
            <div className="bg-dark-800 p-6 rounded-xl border border-dark-700">
              <div className="text-3xl mb-3">📹</div>
              <h3 className="font-bold mb-2">Video Hosting</h3>
              <p className="text-sm text-gray-400">Upload and manage your video library</p>
            </div>
            <div className="bg-dark-800 p-6 rounded-xl border border-dark-700">
              <div className="text-3xl mb-3">🏷️</div>
              <h3 className="font-bold mb-2">Smart Organization</h3>
              <p className="text-sm text-gray-400">Categories and tags for easy discovery</p>
            </div>
          </div>

          {/* CTA */}
          {isLocalhost ? (
            <div className="bg-yellow-900/20 border border-yellow-900/50 rounded-xl p-6 text-yellow-200">
              <p className="font-semibold mb-2">⚠️ Development Mode</p>
              <p className="text-sm mb-4">You're accessing this on localhost. To log in:</p>
              <ul className="text-sm text-left max-w-md mx-auto space-y-2">
                <li>• Enable "Dev Mock" in Settings (if you're an admin)</li>
                <li>• Or access via your Cloudflare domain for SSO</li>
              </ul>
            </div>
          ) : (
            <div className="bg-dark-800 p-8 rounded-2xl border border-dark-700">
              {new URLSearchParams(window.location.search).get('status') === 'logged_out' ? (
                <div className="animate-fade-in">
                  <div className="text-5xl mb-4">👋</div>
                  <h2 className="text-2xl font-bold text-white mb-2">You have been signed out</h2>
                  <p className="text-gray-400 mb-6">
                    Thank you for using MyTube. Your session has been securely closed.
                  </p>
                  <button
                    onClick={() => {
                      const cfLogoutUrl = localStorage.getItem('cf_logout_url');
                      if (cfLogoutUrl) {
                        // Create hidden iframe to logout via Cloudflare
                        const iframe = document.createElement('iframe');
                        iframe.style.display = 'none';
                        iframe.src = cfLogoutUrl;
                        document.body.appendChild(iframe);

                        // Wait a moment for logout to process, then reload
                        setTimeout(() => {
                          login();
                          window.location.href = '/';
                        }, 1000);
                      } else {
                        login();
                        window.location.href = '/';
                      }
                    }}
                    className="px-8 py-3 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-bold transition-colors shadow-lg shadow-primary-500/25"
                  >
                    Sign In Again
                  </button>
                </div>
              ) : (
                <>
                  <p className="text-gray-300 mb-4">
                    This application is protected by Cloudflare Access.
                  </p>
                  <p className="text-sm text-gray-400">
                    If you're seeing this page, authentication may have failed. Try refreshing or contact your administrator.
                  </p>
                  <button
                    onClick={login}
                    className="mt-6 px-8 py-3 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-bold transition-colors shadow-lg shadow-primary-500/25"
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  const initial = (user.displayName || user.name || user.username || '?').trim().charAt(0).toUpperCase();
  const progressOf = (id) => history.find(h => h.videoId === id);
  const resumeItems = history.filter(inProgress);
  const hero = resumeItems[0];
  const more = resumeItems.slice(1, 9);
  const needle = q.trim().toLowerCase();
  const found = videos.filter(v => !needle || `${v.title} ${v.category} ${(v.tags || []).join(' ')}`.toLowerCase().includes(needle));
  const go = (v) => { setMenu(false); setView(v); window.scrollTo(0, 0); };
  const openFromHistory = (video) => handleVideoClick(video);
  const tabs = [['home', 'Home'], ['search', 'Search'], ['history', 'History'], ...(readOnly ? [] : [['upload', 'Upload']])];
  const navOn = (k) => view === k || (k === 'home' && view === 'watch');
  const navBtn = (k, label) => (
    <button key={k} type="button" className={`mt-nav ${navOn(k) ? 'on' : ''}`} onClick={() => go(k)} aria-current={navOn(k) ? 'page' : undefined}>
      <b>{ICONS[k]}</b>{label}
    </button>
  );

  return (
    <div className="mt min-h-screen">
      <nav className="mt-rail" aria-label="Main">
        <button type="button" className="mt-logo" onClick={() => go('home')} aria-label="MyTube home">M</button>
        {tabs.map(([k, l]) => navBtn(k, l))}
      </nav>

      <main className="mt-main">
        <div className="mt-top" style={{ position: 'relative' }}>
          <input
            className="mt-search"
            type="search"
            placeholder="Search your videos"
            aria-label="Search your videos"
            value={q}
            onChange={(e) => { setQ(e.target.value); if (view !== 'search') setView('search'); }}
          />
          {!readOnly && <button type="button" className="mt-b1" onClick={() => go('upload')} style={{ height: 44 }}>+ Upload</button>}
          <button type="button" className="mt-av" onClick={() => setMenu(m => !m)} aria-label="Account menu" aria-expanded={menu}>{initial}</button>
          {menu && (
            <div className="mt-menu" role="menu">
              <div style={{ padding: '6px 12px 8px', fontSize: 13, color: 'var(--mut)' }}>{user.displayName || user.name || user.username}{user.email ? <><br />{user.email}</> : null}</div>
              {!readOnly && <button type="button" role="menuitem" onClick={() => go('myvideos')}>My videos</button>}
              {user?.role === 'admin' && !readOnly && (<>
                <button type="button" role="menuitem" onClick={() => go('users')}>Users</button>
                <button type="button" role="menuitem" onClick={() => go('settings')}>Settings</button>
                <button type="button" role="menuitem" onClick={() => go('trash')}>Trash</button>
              </>)}
              <button type="button" role="menuitem" onClick={logout}>Sign out</button>
            </div>
          )}
        </div>

        {readOnly && (
          <div className="mb-6 px-4 py-3 rounded-xl border border-primary-500/40 bg-primary-600/10 text-sm" role="status">
            <b>Public demo</b>: you can browse and watch. Uploading, editing and admin pages are switched off here.
          </div>
        )}

        {view === 'upload' && !readOnly && <UploadForm onUploadSuccess={handleUploadSuccess} />}
        {view === 'myvideos' && !readOnly && <MyVideos />}

        {view === 'watch' && currentVideo && (
          <div className="space-y-8">
            <button type="button" onClick={() => setView('home')} className="text-gray-400 hover:text-primary-500">&larr; Back</button>
            <VideoPlayer key={currentVideo.id} src={`${currentVideo.path}`} videoId={currentVideo.id} startAt={(() => { const p = progressOf(currentVideo.id); return p && !p.completed ? p.seconds : 0; })()} />
            <VideoDetails
              video={currentVideo}
              onTagsUpdate={(updatedVideo) => {
                setCurrentVideo(updatedVideo);
                setVideos(videos.map(v => v.id === updatedVideo.id ? updatedVideo : v));
                fetchMetadata();
              }}
              onVideoDeleted={(videoId) => {
                setVideos(videos.filter(v => v.id !== videoId));
                setView('home');
                fetchMetadata();
              }}
            />
          </div>
        )}

        {view === 'history' && (
          <History items={history} onOpen={openFromHistory} onRemove={removeHistory} onClear={clearHistory} />
        )}

        {view === 'search' && (
          <div>
            <h2 className="mt-h2">{needle ? `Results for “${q.trim()}”` : 'All videos'}</h2>
            {found.length === 0 ? <p className="text-gray-400">No videos match.</p> : (
              <div className="mt-row">{found.map(v => <VideoCard key={v.id} video={v} onClick={handleVideoClick} onDelete={handleVideoDelete} progress={progressOf(v.id)} />)}</div>
            )}
          </div>
        )}

        {view === 'home' && (
          <div>
            {hero && (
              <>
                <h2 className="mt-h2">Pick up where you left off</h2>
                <div className="mt-hero">
                  <button type="button" className="mt-card mt-im" style={{ cursor: 'pointer' }} onClick={() => handleVideoClick(hero.video)} aria-label={`Resume ${hero.video.title}`}>
                    {hero.video.thumbnail && <img src={hero.video.thumbnail} alt="" />}
                    <div className="mt-bar" style={{ height: 8 }}><i style={{ width: `${Math.round((hero.seconds / hero.duration) * 100)}%` }} /></div>
                  </button>
                  <div className="mt-hero-tx">
                    <span className="mt-pill">{Math.round((hero.seconds / hero.duration) * 100)}% watched</span>
                    <h1>{hero.video.title}</h1>
                    <span className="mt-meta" style={{ marginTop: 0, fontSize: 14.5 }}>
                      {hero.video.category}{viewsLabel(hero.video.viewCount) ? ` · ${viewsLabel(hero.video.viewCount)}` : ''} · {minutesLeft(hero.seconds, hero.duration)}
                    </span>
                    <div className="flex gap-3 flex-wrap" style={{ marginTop: 6 }}>
                      <button type="button" className="mt-b1" onClick={() => handleVideoClick(hero.video)}>▶ Resume</button>
                      <button type="button" className="mt-b2" onClick={() => { removeHistory(hero.videoId); }}>Remove from list</button>
                    </div>
                  </div>
                </div>
              </>
            )}
            {more.length > 0 && (
              <section style={{ marginBottom: 34 }}>
                <h2 className="mt-h2">Continue watching</h2>
                <div className="mt-row">
                  {more.map(i => <VideoCard key={i.videoId} video={i.video} onClick={handleVideoClick} progress={i} />)}
                </div>
              </section>
            )}

            <h2 className="mt-h2">{hero ? 'All videos' : 'Videos'}</h2>
            <div className="flex flex-wrap gap-3 items-center" style={{ marginBottom: 20 }}>
              <select aria-label="Category" value={selectedCategory} onChange={(e) => setSelectedCategory(e.target.value)} className="p-2.5 bg-dark-800 border border-dark-700 rounded-lg" style={{ minWidth: 150 }}>
                <option value="">All categories</option>
                {categories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
              </select>
              <select aria-label="Tag" value={selectedTag} onChange={(e) => setSelectedTag(e.target.value)} className="p-2.5 bg-dark-800 border border-dark-700 rounded-lg" style={{ minWidth: 150 }}>
                <option value="">All tags</option>
                {tags.map(tag => <option key={tag} value={tag}>{tag}</option>)}
              </select>
              {(selectedCategory || selectedTag) && (
                <button type="button" onClick={() => { setSelectedCategory(''); setSelectedTag(''); }} className="mt-b2">Clear filters</button>
              )}
            </div>
            {filteredVideos.length === 0 ? (
              <div className="text-center py-24">
                <h3 className="text-2xl font-semibold mb-2">No videos found</h3>
                <p className="text-gray-400 mb-8">{readOnly ? 'Try clearing your filters.' : 'Upload a video to get started or try clearing your filters.'}</p>
                {!readOnly && <button type="button" onClick={handleUploadClick} className="mt-b1">Upload video</button>}
              </div>
            ) : (
              <div className="mt-row">
                {filteredVideos.map(video => (
                  <VideoCard key={video.id} video={video} onClick={handleVideoClick} onDelete={handleVideoDelete} progress={(() => { const p = progressOf(video.id); return p && inProgress(p) ? p : undefined; })()} />
                ))}
              </div>
            )}
          </div>
        )}

        {view === 'users' && !readOnly && <UserManagement />}
        {view === 'settings' && user.role === 'admin' && !readOnly && <SettingsPage />}
        {view === 'trash' && !readOnly && <Trash />}
      </main>

      <nav className="mt-tabs" aria-label="Main">
        {tabs.map(([k, l]) => navBtn(k, l))}
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
