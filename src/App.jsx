import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { Heart, MessageCircle, Plus, UserRound, Compass, Home, LogOut, Play, Volume2, VolumeX } from 'lucide-react';

const mediaUrl = (path) => supabase.storage.from('loopi-videos').getPublicUrl(path).data.publicUrl;

export default function App() {
  const [session, setSession] = useState(null);
  const [videos, setVideos] = useState([]);
  const [profiles, setProfiles] = useState({});
  const [liked, setLiked] = useState(new Set());
  const [authMode, setAuthMode] = useState('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [caption, setCaption] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [muted, setMuted] = useState(true);
  const [commentsFor, setCommentsFor] = useState(null);
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState('');

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => { if (supabase) loadFeed(); }, [session]);

  async function loadFeed() {
    const { data, error } = await supabase.from('videos').select('*').eq('visibility','public').order('created_at',{ascending:false}).limit(40);
    if (error) { setNotice(error.message); return; }
    setVideos(data || []);
    const ids = [...new Set((data || []).map(v => v.user_id))];
    if (ids.length) {
      const { data: people } = await supabase.from('profiles').select('id,username,display_name').in('id',ids);
      setProfiles(Object.fromEntries((people || []).map(p => [p.id,p])));
    }
    if (session?.user?.id) {
      const { data: likes } = await supabase.from('video_likes').select('video_id').eq('user_id',session.user.id);
      setLiked(new Set((likes || []).map(x => x.video_id)));
    }
  }

  async function authenticate(e) {
    e.preventDefault(); setBusy(true); setNotice('');
    const result = authMode === 'up'
      ? await supabase.auth.signUp({ email, password, options: { data: { username: username || undefined, display_name: username || '' } } })
      : await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (result.error) setNotice(result.error.message);
    else if (authMode === 'up' && !result.data.session) setNotice('Проверь почту — подтверди регистрацию.');
  }

  async function toggleLike(video) {
    if (!session) { setNotice('Войди, чтобы ставить лайки.'); return; }
    const had = liked.has(video.id);
    setLiked(prev => { const n = new Set(prev); had ? n.delete(video.id) : n.add(video.id); return n; });
    const result = had
      ? await supabase.from('video_likes').delete().eq('video_id',video.id).eq('user_id',session.user.id)
      : await supabase.from('video_likes').insert({ video_id:video.id, user_id:session.user.id });
    if (result.error) { setNotice(result.error.message); loadFeed(); }
    else setVideos(prev => prev.map(v => v.id === video.id ? {...v, like_count: Math.max(0,(v.like_count || 0) + (had ? -1 : 1))} : v));
  }

  async function uploadVideo(e) {
    e.preventDefault();
    if (!session || !file) return;
    if (!file.type.startsWith('video/')) { setNotice('Выбери видеофайл.'); return; }
    if (file.size > 100 * 1024 * 1024) { setNotice('Максимальный размер — 100 МБ.'); return; }
    setBusy(true); setNotice('');
    const path = session.user.id + '/' + crypto.randomUUID() + '-' + file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
    const up = await supabase.storage.from('loopi-videos').upload(path,file,{contentType:file.type,upsert:false});
    if (up.error) { setNotice(up.error.message); setBusy(false); return; }
    const saved = await supabase.from('videos').insert({user_id:session.user.id,caption,video_path:path}).select().single();
    setBusy(false);
    if (saved.error) setNotice(saved.error.message);
    else { setCaption(''); setFile(null); setNotice('Видео опубликовано!'); loadFeed(); }
  }

  async function openComments(video) {
    setCommentsFor(video);
    const { data, error } = await supabase.from('comments').select('id,body,created_at,user_id').eq('video_id',video.id).order('created_at');
    if (!error) {
      const ids = [...new Set((data || []).map(c => c.user_id))];
      const { data: people } = ids.length ? await supabase.from('profiles').select('id,username').in('id',ids) : {data:[]};
      const map = Object.fromEntries((people || []).map(p => [p.id,p.username]));
      setComments((data || []).map(c => ({...c,username:map[c.user_id] || 'user'})));
    }
  }

  async function sendComment(e) {
    e.preventDefault();
    if (!session || !commentText.trim() || !commentsFor) return;
    const { error } = await supabase.from('comments').insert({video_id:commentsFor.id,user_id:session.user.id,body:commentText.trim()});
    if (error) setNotice(error.message);
    else { setCommentText(''); openComments(commentsFor); }
  }

  if (!supabase) return <main className="setup"><div className="brand">LOOPI<span>.</span></div><h1>Почти готово</h1><p>Добавь ключи Supabase в файл <code>.env</code> по примеру <code>.env.example</code>.</p></main>;

  return <div className="app">
    <aside className="sidebar"><div className="brand">LOOPI<span>.</span></div><nav><a className="active"><Home/> Лента</a><a onClick={()=>document.getElementById('upload')?.scrollIntoView({behavior:'smooth'})}><Plus/> Загрузить</a><a onClick={()=>setNotice('Раздел профиля скоро появится.')}><UserRound/> Профиль</a></nav><div className="side-bottom">{session ? <><span className="small">{session.user.email}</span><button className="ghost" onClick={()=>supabase.auth.signOut()}><LogOut/> Выйти</button></> : <span className="small">Смотри. Создавай. Повторяй.</span>}</div></aside>
    <main className="main"><header><div className="mobile-brand">LOOPI<span>.</span></div><div className="tabs"><span className="selected">Для тебя</span><span onClick={()=>setNotice('Лента подписок скоро появится.')}>Подписки</span></div>{!session && <button className="primary login-top" onClick={()=>document.getElementById('auth')?.scrollIntoView({behavior:'smooth'})}>Войти</button>}</header>
      {notice && <div className="notice" onClick={()=>setNotice('')}>{notice} <b>×</b></div>}
      {!session && <section className="auth panel" id="auth"><div><h2>Присоединяйся к LOOPI</h2><p>Создавай аккаунт, публикуй видео и общайся.</p></div><form onSubmit={authenticate}><div className="switch"><button type="button" className={authMode==='in'?'chosen':''} onClick={()=>setAuthMode('in')}>Вход</button><button type="button" className={authMode==='up'?'chosen':''} onClick={()=>setAuthMode('up')}>Регистрация</button></div>{authMode==='up' && <input placeholder="Имя пользователя" value={username} onChange={e=>setUsername(e.target.value)} minLength="3" maxLength="24"/>}<input type="email" placeholder="Электронная почта" value={email} onChange={e=>setEmail(e.target.value)} required/><input type="password" placeholder="Пароль (от 6 символов)" value={password} onChange={e=>setPassword(e.target.value)} minLength="6" required/><button className="primary" disabled={busy}>{busy?'Подожди…':authMode==='up'?'Создать аккаунт':'Войти'}</button></form></section>}
      {session && <section className="upload panel" id="upload"><div><h2><Plus/> Новое видео</h2><p>Поделись моментом с LOOPI</p></div><form onSubmit={uploadVideo}><input type="file" accept="video/*" onChange={e=>setFile(e.target.files?.[0] || null)} required/><input placeholder="Подпись к видео…" maxLength="2200" value={caption} onChange={e=>setCaption(e.target.value)}/><button className="primary" disabled={busy}>{busy?'Загрузка…':'Опубликовать'}</button></form></section>}
      <section className="feed">{videos.length===0 ? <div className="empty"><Play size={36}/><h2>Лента пока пуста</h2><p>Здесь появятся первые короткие видео.</p></div> : videos.map(video => <article className="video-card" key={video.id}><div className="video-wrap"><video src={mediaUrl(video.video_path)} controls playsInline loop muted={muted} onPlay={e=>{document.querySelectorAll('video').forEach(v=>{if(v!==e.currentTarget)v.pause()})}}/><button className="mute" onClick={()=>setMuted(!muted)}>{muted?<VolumeX/>:<Volume2/>}</button></div><div className="video-info"><div className="creator">@{profiles[video.user_id]?.username || 'loopi_user'}</div><p>{video.caption}</p><div className="actions"><button onClick={()=>toggleLike(video)} className={liked.has(video.id)?'liked':''}><Heart fill={liked.has(video.id)?'currentColor':'none'}/> {video.like_count || 0}</button><button onClick={()=>openComments(video)}><MessageCircle/> Комментарии</button></div></div></article>)}</section>
    </main>
    {commentsFor && <div className="modal-backdrop" onClick={()=>setCommentsFor(null)}><section className="comments panel" onClick={e=>e.stopPropagation()}><button className="close" onClick={()=>setCommentsFor(null)}>×</button><h2>Комментарии</h2><div className="comment-list">{comments.map(c=><p key={c.id}><b>@{c.username}</b> {c.body}</p>)}{comments.length===0 && <p className="small">Пока нет комментариев.</p>}</div><form onSubmit={sendComment}><input value={commentText} onChange={e=>setCommentText(e.target.value)} placeholder="Написать комментарий…" maxLength="500"/><button className="primary">Отправить</button></form></section></div>}
  </div>;
}