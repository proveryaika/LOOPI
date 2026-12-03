import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import {
  Heart, MessageCircle, PlusSquare, UserRound, Compass, Home, LogOut,
  Search, Users, Bell, Play, Volume2, VolumeX, ArrowLeft, Send, X,
  Bookmark, MoreHorizontal, Check, Film, Settings
} from 'lucide-react';

const mediaUrl = (path) => supabase.storage.from('loopi-videos').getPublicUrl(path).data.publicUrl;
const initials = (name = 'L') => name.trim().slice(0, 1).toUpperCase();

export default function App() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState(null);
  const [videos, setVideos] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [liked, setLiked] = useState(new Set());
  const [following, setFollowing] = useState(new Set());
  const [tab, setTab] = useState('for-you');
  const [profileTarget, setProfileTarget] = useState(null);
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [caption, setCaption] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState('');
  const [emailSent, setEmailSent] = useState(false);
  const [muted, setMuted] = useState(true);
  const [commentsFor, setCommentsFor] = useState(null);
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState('');
  const [notifications, setNotifications] = useState([]);
  const [inboxMessages, setInboxMessages] = useState([]);
  const [activeChat, setActiveChat] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatText, setChatText] = useState('');
  const [inboxMode, setInboxMode] = useState('notifications');
  const [reportTarget, setReportTarget] = useState(null);
  const [reportReason, setReportReason] = useState('other');
  const [reportDetails, setReportDetails] = useState('');
  const [blockedIds, setBlockedIds] = useState(new Set());
  const [canMessage, setCanMessage] = useState(false);

  const loadProfile = useCallback(async (user) => {
    if (!user) { setProfile(null); return; }
    const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (error) { setNotice(error.message); return; }
    setProfile(data);
    setUsername(data?.username || '');
    setDisplayName(data?.display_name || user.user_metadata?.full_name || '');
    setBio(data?.bio || '');
  }, []);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session)).finally(() => setAuthLoading(false));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setAuthLoading(false);
      if (!next) { setProfile(null); setLiked(new Set()); setFollowing(new Set()); }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => { if (session?.user) loadProfile(session.user); }, [session?.user?.id, loadProfile]);

  const loadFeed = useCallback(async () => {
    if (!supabase) return;
    const { data: blockRows } = await supabase.from('blocks').select('blocked_id').eq('blocker_id', session?.user?.id || '00000000-0000-0000-0000-000000000000');
    const blocked = new Set((blockRows || []).map(x => x.blocked_id));
    setBlockedIds(blocked);
    let query = supabase.from('videos').select('*').eq('visibility', 'public').order('created_at', { ascending: false }).limit(60);
    if (blocked.size) query = query.not('user_id', 'in', '(' + [...blocked].join(',') + ')');
    if (tab === 'following' && session?.user?.id) {
      const { data: rows } = await supabase.from('follows').select('following_id').eq('follower_id', session.user.id);
      const ids = (rows || []).map(x => x.following_id);
      setFollowing(new Set(ids));
      if (!ids.length) { setVideos([]); return; }
      query = query.in('user_id', ids);
    } else if (tab === 'profile' && profileTarget?.id) {
      query = query.eq('user_id', profileTarget.id);
    } else if (tab === 'profile' && session?.user?.id) {
      query = query.eq('user_id', session.user.id);
    }
    const { data, error } = await query;
    if (error) { setNotice(error.message); return; }
    const list = data || [];
    setVideos(list);
    const ids = [...new Set(list.map(v => v.user_id))];
    if (ids.length) {
      const { data: people } = await supabase.from('profiles').select('id,username,display_name,bio,avatar_path').in('id', ids);
      setProfiles(prev => ({ ...prev, ...Object.fromEntries((people || []).map(p => [p.id, p])) }));
    }
    if (session?.user?.id) {
      const { data: likes } = await supabase.from('video_likes').select('video_id').eq('user_id', session.user.id);
      setLiked(new Set((likes || []).map(x => x.video_id)));
      const { data: follows } = await supabase.from('follows').select('following_id').eq('follower_id', session.user.id);
      setFollowing(new Set((follows || []).map(x => x.following_id)));
    }
    if (list.length) {
      const { data: counts } = await supabase.from('video_likes').select('video_id').in('video_id', list.map(v => v.id));
      const countMap = {};
      (counts || []).forEach(x => { countMap[x.video_id] = (countMap[x.video_id] || 0) + 1; });
      setVideos(list.map(v => ({ ...v, like_count: countMap[v.id] || 0 })));
    }
  }, [tab, session?.user?.id, profileTarget?.id]);

  useEffect(() => { if (session) loadFeed(); else setVideos([]); }, [session?.user?.id, tab, profileTarget?.id, loadFeed]);

  async function signInWithEmail(e) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) { setNotice('Введи адрес электронной почты.'); return; }
    setBusy(true); setNotice(''); setEmailSent(false);
    const redirectTo = new URL(import.meta.env.BASE_URL || '/', window.location.origin).toString();
    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: { emailRedirectTo: redirectTo, shouldCreateUser: true }
    });
    setBusy(false);
    if (error) setNotice(error.message);
    else setEmailSent(true);
  }

  async function saveProfile(e) {
    e.preventDefault();
    const clean = username.trim();
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(clean)) { setNotice('Юзернейм: 3–24 символа, только латиница, цифры и _.'); return; }
    setBusy(true); setNotice('');
    const { data, error } = await supabase.from('profiles').update({
      username: clean, display_name: displayName.trim().slice(0, 40), bio: bio.trim().slice(0, 160)
    }).eq('id', session.user.id).select().single();
    setBusy(false);
    if (error) setNotice(error.code === '23505' ? 'Этот юзернейм уже занят. Выбери другой.' : error.message);
    else { setProfile(data); setNotice('Профиль сохранён!'); setTab('for-you'); }
  }

  async function toggleLike(video) {
    if (!session) return;
    const had = liked.has(video.id);
    setLiked(prev => { const next = new Set(prev); had ? next.delete(video.id) : next.add(video.id); return next; });
    setVideos(prev => prev.map(v => v.id === video.id ? { ...v, like_count: Math.max(0, (v.like_count || 0) + (had ? -1 : 1)) } : v));
    const result = had
      ? await supabase.from('video_likes').delete().eq('video_id', video.id).eq('user_id', session.user.id)
      : await supabase.from('video_likes').insert({ video_id: video.id, user_id: session.user.id });
    if (result.error) { setNotice(result.error.message); loadFeed(); }
    else if (!had && video.user_id !== session.user.id) notify(video.user_id, 'like', video.id);
  }

  async function toggleFollow(userId) {
    if (!session || userId === session.user.id) return;
    const had = following.has(userId);
    setFollowing(prev => { const next = new Set(prev); had ? next.delete(userId) : next.add(userId); return next; });
    const result = had
      ? await supabase.from('follows').delete().eq('follower_id', session.user.id).eq('following_id', userId)
      : await supabase.from('follows').insert({ follower_id: session.user.id, following_id: userId });
    if (result.error) { setNotice(result.error.message); loadFeed(); }
    else if (!had) notify(userId, 'follow');
  }

  async function notify(userId, type, videoId = null) {
    if (!session || !userId || userId === session.user.id) return;
    await supabase.from('notifications').insert({ user_id: userId, actor_id: session.user.id, type, video_id: videoId });
  }

  async function deleteVideo(video) {
    if (!session || video.user_id !== session.user.id || !window.confirm('Удалить это видео?')) return;
    const { error: fileError } = await supabase.storage.from('loopi-videos').remove([video.video_path]);
    if (fileError) { setNotice(fileError.message); return; }
    const { error } = await supabase.from('videos').delete().eq('id', video.id).eq('user_id', session.user.id);
    if (error) setNotice(error.message); else { setNotice('Видео удалено.'); loadFeed(); }
  }

  async function blockUser(userId) {
    if (!session || !userId || userId === session.user.id) return;
    const { error } = await supabase.from('blocks').insert({ blocker_id: session.user.id, blocked_id: userId });
    if (error && error.code !== '23505') { setNotice(error.message); return; }
    await supabase.from('follows').delete().eq('follower_id', session.user.id).eq('following_id', userId);
    await supabase.from('follows').delete().eq('follower_id', userId).eq('following_id', session.user.id);
    setProfileTarget(null); setTab('for-you'); setNotice('Пользователь заблокирован.'); loadFeed();
  }

  async function submitReport(e) {
    e.preventDefault();
    if (!reportTarget || !session) return;
    const { error } = await supabase.from('reports').insert({ reporter_id: session.user.id, target_type: reportTarget.type, target_id: reportTarget.id, reason: reportReason, details: reportDetails.trim() });
    setNotice(error ? error.message : 'Жалоба отправлена на проверку.');
    setReportTarget(null); setReportDetails('');
  }

  async function loadNotifications() {
    if (!session) return;
    const { data } = await supabase.from('notifications').select('*').eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(50);
    const ids = [...new Set((data || []).map(n => n.actor_id))];
    const { data: people } = ids.length ? await supabase.from('profiles').select('id,username,display_name').in('id', ids) : { data: [] };
    const map = Object.fromEntries((people || []).map(p => [p.id, p]));
    setNotifications((data || []).map(n => ({ ...n, is_read: true, actor: map[n.actor_id] })));
    const unread = (data || []).filter(n => !n.is_read).map(n => n.id);
    if (unread.length) await supabase.from('notifications').update({ is_read: true }).in('id', unread);
  }

  async function loadInboxMessages() {
    if (!session) return;
    const uid = session.user.id;
    const { data, error } = await supabase.from('direct_messages').select('*').or('sender_id.eq.' + uid + ',recipient_id.eq.' + uid).order('created_at', { ascending: false }).limit(200);
    if (error) { setNotice(error.message); return; }
    const latest = new Map();
    (data || []).forEach(m => { const peer = m.sender_id === uid ? m.recipient_id : m.sender_id; if (!latest.has(peer)) latest.set(peer, { ...m, peer }); });
    const ids = [...latest.keys()];
    const { data: people } = ids.length ? await supabase.from('profiles').select('id,username,display_name').in('id', ids) : { data: [] };
    const map = Object.fromEntries((people || []).map(p => [p.id, p]));
    setInboxMessages([...latest.values()].map(m => ({ ...m, person: map[m.peer] })));
  }

  async function openChat(person) {
    if (!session || !person?.id || person.id === session.user.id) return;
    const { data } = await supabase.from('follows').select('follower_id').eq('follower_id', person.id).eq('following_id', session.user.id).maybeSingle();
    if (!data || !following.has(person.id)) { setNotice('Сообщения доступны только взаимным подпискам.'); return; }
    setActiveChat(person); setInboxMode('messages'); setTab('inbox'); loadChat(person.id);
  }

  async function loadChat(peerId) {
    if (!session || !peerId) return;
    const uid = session.user.id;
    const filter = 'and(sender_id.eq.' + uid + ',recipient_id.eq.' + peerId + '),and(sender_id.eq.' + peerId + ',recipient_id.eq.' + uid + ')';
    const { data, error } = await supabase.from('direct_messages').select('*').or(filter).order('created_at').limit(200);
    if (error) { setNotice(error.message); return; }
    setChatMessages(data || []);
    await supabase.from('direct_messages').update({ read_at: new Date().toISOString() }).eq('sender_id', peerId).eq('recipient_id', uid).is('read_at', null);
  }

  async function sendDirectMessage(e) {
    e.preventDefault();
    if (!session || !activeChat || !chatText.trim()) return;
    const { error } = await supabase.from('direct_messages').insert({ sender_id: session.user.id, recipient_id: activeChat.id, body: chatText.trim() });
    if (error) setNotice(error.message); else { setChatText(''); loadChat(activeChat.id); loadInboxMessages(); }
  }

  useEffect(() => {
    if (!session) return;
    loadNotifications(); loadInboxMessages();
    const channel = supabase.channel('loopi-inbox-' + session.user.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + session.user.id }, loadNotifications)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: 'recipient_id=eq.' + session.user.id }, payload => { loadInboxMessages(); if (activeChat?.id === payload.new.sender_id) loadChat(payload.new.sender_id); })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [session?.user?.id, activeChat?.id]);

  useEffect(() => {
    if (!session || tab !== 'profile' || !profileTarget || profileTarget.id === session.user.id) { setCanMessage(false); return; }
    supabase.from('follows').select('follower_id').eq('follower_id', profileTarget.id).eq('following_id', session.user.id).maybeSingle()
      .then(({ data }) => setCanMessage(!!data && following.has(profileTarget.id)));
  }, [session?.user?.id, tab, profileTarget?.id, following]);

  async function uploadVideo(e) {
    e.preventDefault();
    if (!session || !file) return;
    if (!file.type.startsWith('video/')) { setNotice('Выбери видеофайл.'); return; }
    if (file.size > 100 * 1024 * 1024) { setNotice('Максимальный размер — 100 МБ.'); return; }
    setBusy(true); setNotice('');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = session.user.id + '/' + crypto.randomUUID() + '-' + safeName;
    const uploaded = await supabase.storage.from('loopi-videos').upload(path, file, { contentType: file.type, upsert: false });
    if (uploaded.error) { setNotice(uploaded.error.message); setBusy(false); return; }
    const saved = await supabase.from('videos').insert({ user_id: session.user.id, caption: caption.trim(), video_path: path }).select().single();
    setBusy(false);
    if (saved.error) { setNotice(saved.error.message); return; }
    setCaption(''); setFile(null); setNotice('Видео опубликовано!');
    setTab('for-you'); loadFeed();
  }

  async function openComments(video) {
    setCommentsFor(video);
    const { data, error } = await supabase.from('comments').select('id,body,created_at,user_id').eq('video_id', video.id).order('created_at');
    if (error) { setNotice(error.message); return; }
    const ids = [...new Set((data || []).map(c => c.user_id))];
    const { data: people } = ids.length ? await supabase.from('profiles').select('id,username').in('id', ids) : { data: [] };
    const map = Object.fromEntries((people || []).map(p => [p.id, p.username]));
    setComments((data || []).map(c => ({ ...c, username: map[c.user_id] || 'loopi_user' })));
  }

  async function sendComment(e) {
    e.preventDefault();
    if (!session || !commentText.trim() || !commentsFor) return;
    const { error } = await supabase.from('comments').insert({ video_id: commentsFor.id, user_id: session.user.id, body: commentText.trim() });
    if (error) setNotice(error.message);
    else { if (commentsFor.user_id !== session.user.id) notify(commentsFor.user_id, 'comment', commentsFor.id); setCommentText(''); openComments(commentsFor); }
  }

  async function searchUsers(e) {
    e.preventDefault();
    const term = searchText.trim().replace(/^@/, '');
    if (!term) { setSearchResults([]); return; }
    const { data, error } = await supabase.from('profiles').select('id,username,display_name,bio').ilike('username', '%' + term + '%').limit(20);
    if (error) setNotice(error.message); else setSearchResults(data || []);
  }

  function goProfile(person = null) {
    setProfileTarget(person);
    setTab('profile');
  }

  const needsUsername = !!session && (!profile || !profile.username || profile.username.startsWith('user_'));
  const currentProfile = profileTarget || profile;
  const displayVideos = videos;

  if (!supabase) return <main className="setup"><div className="brand">LOOPI<span>.</span></div><h1>Почти готово</h1><p>Не удалось загрузить настройки входа. Проверь конфигурацию Supabase.</p></main>;

  if (authLoading) return <main className="login-screen"><div className="login-card"><div className="brand">LOOPI<span>.</span></div><p>Проверяем вход…</p></div></main>;

  if (!session) return <main className="login-screen">
    <section className="login-card">
      <div className="brand">LOOPI<span>.</span></div>
      <div className="eyebrow">ТВОЯ ЛЕНТА. ТВОИ МОМЕНТЫ.</div>
      <h1>Добро пожаловать в <span>LOOPI</span></h1>
      {emailSent ? <>
        <p className="login-success">Письмо со ссылкой для входа отправлено на <b>{email.trim()}</b>. Открой его и нажми на ссылку — вернёшься в LOOPI автоматически.</p>
        <button className="outline-button full" onClick={() => { setEmailSent(false); setNotice(''); }}>Использовать другую почту</button>
      </> : <form className="email-login-form" onSubmit={signInWithEmail}>
        <label htmlFor="login-email">Электронная почта</label>
        <input id="login-email" className="field" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com"/>
        <button className="accent-button full" disabled={busy}>{busy ? 'Отправляем письмо…' : 'Получить ссылку для входа'}</button>
      </form>}
      <p className="login-hint">Если аккаунта ещё нет, он создастся автоматически после подтверждения почты.</p>
      {notice && <p className="login-notice">{notice}</p>}
    </section>
  </main>;

  return <div className="app-shell">
    <aside className="sidebar">
      <button className="brand brand-button" onClick={() => { setTab('for-you'); setProfileTarget(null); }}>LOOPI<span>.</span></button>
      <nav className="side-nav">
        <button className={tab === 'for-you' ? 'nav-item active' : 'nav-item'} onClick={() => { setTab('for-you'); setProfileTarget(null); }}><Home/>Для тебя</button>
        <button className={tab === 'following' ? 'nav-item active' : 'nav-item'} onClick={() => { setTab('following'); setProfileTarget(null); }}><Users/>Подписки</button>
        <button className={tab === 'explore' ? 'nav-item active' : 'nav-item'} onClick={() => setTab('explore')}><Compass/>Интересное</button>
        <button className={tab === 'upload' ? 'nav-item active' : 'nav-item'} onClick={() => setTab('upload')}><PlusSquare/>Загрузить</button>
        <button className={tab === 'inbox' ? 'nav-item active' : 'nav-item'} onClick={() => setTab('inbox')}><Bell/>Входящие</button>
        <button className={tab === 'profile' ? 'nav-item active' : 'nav-item'} onClick={() => goProfile()}><UserRound/>Профиль</button>
      </nav>
      <div className="sidebar-bottom">
        {session ? <><div className="signed-user"><span className="avatar">{initials(profile?.display_name || profile?.username)}</span><div><b>{profile?.display_name || profile?.username || 'Твой аккаунт'}</b><small>@{profile?.username || 'настрой профиль'}</small></div></div><button className="nav-item" onClick={() => supabase.auth.signOut()}><LogOut/>Выйти</button></> : <p className="muted">Смотри. Создавай. Повторяй.</p>}
      </div>
    </aside>

    <main className="main-area">
      <header className="topbar">
        <button className="mobile-logo" onClick={() => setTab('for-you')}>LOOPI<span>.</span></button>
        <div className="top-tabs">
          <button className={tab === 'following' ? 'top-tab active' : 'top-tab'} onClick={() => setTab('following')}>Подписки</button>
          <button className={tab !== 'following' ? 'top-tab active' : 'top-tab'} onClick={() => { setTab('for-you'); setProfileTarget(null); }}>Для тебя</button>
        </div>
        {session ? <button className="top-avatar" onClick={() => goProfile()}>{initials(profile?.display_name || profile?.username)}</button> : <button className="google-small" onClick={() => {}}>Войти</button>}
      </header>

      {notice && <button className="notice" onClick={() => setNotice('')}>{notice}<X size={16}/></button>}

      {!session && <section className="welcome-panel">
        <div className="welcome-copy"><div className="eyebrow">ТВОЯ ЛЕНТА. ТВОИ МОМЕНТЫ.</div><h1>Добро пожаловать в <span>LOOPI</span></h1><p>Войди через Google, чтобы смотреть, публиковать видео и подписываться на авторов.</p></div>
        <button className="google-button" disabled={busy} onClick={() => {}}><span className="google-g">G</span>{busy ? 'Переходим к Google…' : 'Продолжить с Google'}</button>
      </section>}

      {needsUsername && <div className="onboarding-backdrop"><form className="onboarding-card" onSubmit={saveProfile}>
        <div className="onboarding-mark">LOOPI<span>.</span></div><div className="eyebrow">ПОСЛЕДНИЙ ШАГ</div><h1>Придумай свой ник</h1><p>Google подключён. Теперь выбери уникальный юзернейм — по нему тебя смогут найти.</p>
        <label>Юзернейм</label><div className="username-input"><span>@</span><input value={username} onChange={e => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, '').slice(0,24))} placeholder="your_name" minLength={3} maxLength={24} required autoFocus/></div>
        <label>Как тебя называть</label><input className="field" value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="Имя или псевдоним" maxLength={40}/>
        <button className="accent-button full" disabled={busy}>{busy ? 'Сохраняем…' : 'Продолжить'}</button><small>3–24 символа: латинские буквы, цифры и подчёркивание.</small>
      </form></div>}

      {session && !needsUsername && tab === 'upload' && <section className="page-panel upload-page"><div className="eyebrow">СОЗДАТЬ</div><h1>Опубликовать видео</h1><p>Загрузи вертикальный ролик и добавь подпись.</p><form onSubmit={uploadVideo} className="upload-form">
        <label className="drop-zone"><Film size={34}/><b>{file ? file.name : 'Выбери видео для публикации'}</b><span>MP4, WebM или QuickTime · до 100 МБ</span><input type="file" accept="video/mp4,video/webm,video/quicktime" onChange={e => setFile(e.target.files?.[0] || null)} required/></label>
        <label className="field-label">Подпись</label><textarea className="field" value={caption} onChange={e => setCaption(e.target.value)} placeholder="О чём твоё видео?" maxLength={2200} rows={4}/><button className="accent-button" disabled={busy || !file}>{busy ? 'Публикуем…' : 'Опубликовать'}</button>
      </form></section>}

      {session && !needsUsername && tab === 'explore' && <section className="page-panel"><div className="eyebrow">ПОИСК АВТОРОВ</div><h1>Интересное</h1><form className="search-form" onSubmit={searchUsers}><Search/><input value={searchText} onChange={e => setSearchText(e.target.value)} placeholder="Найти пользователя по юзернейму"/><button className="accent-button">Найти</button></form><div className="people-list">{searchResults.map(person => <button className="person-row" key={person.id} onClick={() => goProfile(person)}><span className="avatar">{initials(person.display_name || person.username)}</span><span><b>{person.display_name || person.username}</b><small>@{person.username}</small></span><span className="person-bio">{person.bio}</span></button>)}</div></section>}

      {session && !needsUsername && tab === 'inbox' && <section className="page-panel inbox-page">
        <div className="eyebrow">АКТИВНОСТЬ</div><h1>Входящие</h1>
        <div className="inbox-tabs"><button className={inboxMode === 'notifications' ? 'active' : ''} onClick={() => { setInboxMode('notifications'); setActiveChat(null); loadNotifications(); }}>Уведомления</button><button className={inboxMode === 'messages' ? 'active' : ''} onClick={() => { setInboxMode('messages'); setActiveChat(null); loadInboxMessages(); }}>Сообщения</button></div>
        {inboxMode === 'notifications' && <div className="inbox-list">{notifications.map(n => <div className="notification-row" key={n.id}><span className="avatar">{initials(n.actor?.display_name || n.actor?.username)}</span><div><b>@{n.actor?.username || 'loopi_user'}</b> {n.type === 'like' ? 'оценил(а) твоё видео' : n.type === 'comment' ? 'прокомментировал(а) твоё видео' : 'подписался(ась) на тебя'}<small>{new Date(n.created_at).toLocaleString('ru-RU')}</small></div></div>)}{!notifications.length && <p className="muted">Пока нет уведомлений.</p>}</div>}
        {inboxMode === 'messages' && <div className="messages-layout"><div className="message-contacts">{inboxMessages.map(m => <button className={activeChat?.id === m.peer ? 'message-contact active' : 'message-contact'} key={m.peer} onClick={() => openChat(m.person)}><span className="avatar">{initials(m.person?.display_name || m.person?.username)}</span><span><b>@{m.person?.username || 'loopi_user'}</b><small>{m.body}</small></span></button>)}{!inboxMessages.length && <p className="muted">Диалоги появятся здесь. Начать переписку можно с профиля взаимной подписки.</p>}</div>
          {activeChat ? <div className="chat-window"><div className="chat-title"><button className="back-button" onClick={() => setActiveChat(null)}><ArrowLeft/></button><b>@{activeChat.username}</b></div><div className="chat-history">{chatMessages.map(m => <div className={m.sender_id === session.user.id ? 'chat-bubble mine' : 'chat-bubble'} key={m.id}>{m.body}<small>{new Date(m.created_at).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}</small></div>)}</div><form onSubmit={sendDirectMessage} className="chat-send"><input value={chatText} onChange={e => setChatText(e.target.value)} placeholder="Сообщение…" maxLength={2000}/><button className="accent-button"><Send size={17}/></button></form></div> : <div className="chat-placeholder"><MessageCircle/><p>Выбери диалог слева или открой профиль взаимной подписки.</p></div>}
        </div>}
      </section>}

      {session && !needsUsername && tab === 'profile' && currentProfile && <section className="profile-page">
        <div className="profile-head"><div className="profile-avatar">{initials(currentProfile.display_name || currentProfile.username)}</div><div className="profile-details"><h1>{currentProfile.display_name || currentProfile.username}</h1><b>@{currentProfile.username}</b><p>{currentProfile.bio || 'Пока без описания'}</p><div className="profile-stats"><span><b>{displayVideos.length}</b> видео</span><span><b>{following.size}</b> подписок</span></div>
        {currentProfile.id !== session.user.id && <div className="profile-actions"><button className={following.has(currentProfile.id) ? 'outline-button' : 'accent-button'} onClick={() => toggleFollow(currentProfile.id)}>{following.has(currentProfile.id) ? 'Вы подписаны' : 'Подписаться'}</button>{canMessage && <button className="outline-button" onClick={() => openChat(currentProfile)}><MessageCircle size={16}/> Сообщение</button>}<button className="outline-button" onClick={() => setReportTarget({type:'profile',id:currentProfile.id})}>Пожаловаться</button><button className="outline-button danger-button" onClick={() => blockUser(currentProfile.id)}>Заблокировать</button></div>}
        {currentProfile.id === session.user.id && <button className="outline-button" onClick={() => setTab('edit-profile')}><Settings size={16}/> Изменить профиль</button>}
        </div></div><div className="profile-grid-title">Видео</div>
      </section>}

      {session && !needsUsername && tab === 'edit-profile' && <section className="page-panel"><button className="back-button" onClick={() => setTab('profile')}><ArrowLeft/> Назад</button><h1>Изменить профиль</h1><form className="edit-form" onSubmit={saveProfile}><label>Юзернейм</label><input className="field" value={username} onChange={e => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g,'').slice(0,24))} minLength={3} maxLength={24}/><label>Имя</label><input className="field" value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={40}/><label>О себе</label><textarea className="field" value={bio} onChange={e => setBio(e.target.value)} maxLength={160} rows={3}/><button className="accent-button" disabled={busy}>Сохранить</button></form></section>}

      {session && !needsUsername && ['for-you','following','profile'].includes(tab) && <section className={tab === 'profile' ? 'video-feed profile-feed' : 'video-feed'}>
        {displayVideos.length === 0 ? <div className="empty-page"><Play size={38}/><h2>{tab === 'following' ? 'Пока нет видео от подписок' : tab === 'profile' ? 'Здесь пока нет видео' : 'Лента пока пуста'}</h2><p>{tab === 'following' ? 'Найди авторов в разделе «Интересное» и подпишись на них.' : 'Будь первым, кто опубликует ролик в LOOPI.'}</p>{tab === 'following' && <button className="accent-button" onClick={() => setTab('explore')}>Найти авторов</button>}{tab !== 'profile' && tab !== 'following' && <button className="accent-button" onClick={() => setTab('upload')}>Опубликовать видео</button>}</div> :
          displayVideos.map(video => {
            const creator = profiles[video.user_id] || {};
            return <article className="video-card" key={video.id}>
              <div className="video-stage"><video src={mediaUrl(video.video_path)} controls playsInline loop muted={muted} onPlay={e => document.querySelectorAll('video').forEach(v => { if (v !== e.currentTarget) v.pause(); })}/><button className="sound-toggle" onClick={() => setMuted(!muted)}>{muted ? <VolumeX/> : <Volume2/>}</button></div>
              <div className="video-side-actions">{video.user_id === session.user.id ? <button className="video-delete" onClick={() => deleteVideo(video)}><X/><small>Удалить</small></button> : <button onClick={() => setReportTarget({type:'video',id:video.id})}><MoreHorizontal/><small>Жалоба</small></button>}<button className={liked.has(video.id) ? 'liked' : ''} onClick={() => toggleLike(video)}><Heart fill={liked.has(video.id) ? 'currentColor' : 'none'}/><small>{video.like_count || 0}</small></button><button onClick={() => openComments(video)}><MessageCircle/><small>Коммент.</small></button><button onClick={() => goProfile(creator.id ? creator : { id: video.user_id, username: 'loopi_user' })}><UserRound/><small>Профиль</small></button></div>
              <div className="video-meta"><button className="creator-link" onClick={() => goProfile(creator.id ? creator : { id: video.user_id, username: 'loopi_user' })}><span className="avatar mini">{initials(creator.display_name || creator.username)}</span>@{creator.username || 'loopi_user'}</button>{creator.id && creator.id !== session.user.id && <button className="follow-chip" onClick={() => toggleFollow(creator.id)}>{following.has(creator.id) ? 'Вы подписаны' : 'Подписаться'}</button>}<p>{video.caption || ' '}</p><small>{new Date(video.created_at).toLocaleDateString('ru-RU')}</small></div>
            </article>;
          })}
      </section>}
    </main>

    <nav className="mobile-nav">
      <button className={tab === 'for-you' ? 'active' : ''} onClick={() => setTab('for-you')}><Home/><small>Главная</small></button>
      <button className={tab === 'explore' ? 'active' : ''} onClick={() => setTab('explore')}><Compass/><small>Интересное</small></button>
      <button className="mobile-create" onClick={() => session ? setTab('upload') : setTab('for-you')}><PlusSquare/></button>
      <button className={tab === 'inbox' ? 'active' : ''} onClick={() => setTab('inbox')}><Bell/><small>Входящие</small></button>
      <button className={tab === 'profile' ? 'active' : ''} onClick={() => goProfile()}><UserRound/><small>Профиль</small></button>
    </nav>

    {reportTarget && <div className="modal-backdrop" onClick={() => setReportTarget(null)}><form className="report-panel" onSubmit={submitReport} onClick={e => e.stopPropagation()}><div className="comments-heading"><h2>Пожаловаться</h2><button type="button" onClick={() => setReportTarget(null)}><X/></button></div><p className="muted">Выбери причину жалобы.</p><select value={reportReason} onChange={e => setReportReason(e.target.value)}><option value="spam">Спам</option><option value="harassment">Травля или преследование</option><option value="hate">Ненависть или дискриминация</option><option value="dangerous">Опасный контент</option><option value="sexual">Неподходящий контент</option><option value="copyright">Авторские права</option><option value="other">Другое</option></select><textarea className="field" rows={3} value={reportDetails} onChange={e => setReportDetails(e.target.value)} placeholder="Дополнительные сведения (необязательно)" maxLength={1000}/><button className="accent-button full">Отправить жалобу</button></form></div>}
    {commentsFor && <div className="modal-backdrop" onClick={() => setCommentsFor(null)}><section className="comments-panel" onClick={e => e.stopPropagation()}><div className="comments-heading"><h2>Комментарии</h2><button onClick={() => setCommentsFor(null)}><X/></button></div><div className="comment-list">{comments.map(c => <p key={c.id}><b>@{c.username}</b> {c.body} {c.user_id !== session.user.id && <button className="comment-report" onClick={() => { setCommentsFor(null); setReportTarget({type:'comment',id:c.id}); }}>Пожаловаться</button>}</p>)}{comments.length === 0 && <p className="muted">Пока нет комментариев.</p>}</div><form onSubmit={sendComment}><input value={commentText} onChange={e => setCommentText(e.target.value)} placeholder="Написать комментарий…" maxLength={500}/><button className="accent-button"><Send size={17}/></button></form></section></div>}
  </div>;
}
