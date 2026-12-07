import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const $ = (id) => document.getElementById(id);
let currentUser = null;
let currentTab = "feed";
let feedCache = [];

function toast(message) {
  const node = $("toast");
  node.textContent = message;
  node.classList.add("show");
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => node.classList.remove("show"), 2800);
}
function showAuthError(message) { $("auth-error").textContent = message || ""; }
function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
async function ensureProfile(user) {
  const suggested = (user.user_metadata?.full_name || user.user_metadata?.name || "loopi_user")
    .toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 14) || "loopi_user";
  const { error } = await supabase.from("profiles").upsert({
    id: user.id,
    username: suggested + "_" + user.id.slice(0, 5),
    display_name: (user.user_metadata?.full_name || user.user_metadata?.name || (user.is_anonymous ? "Гость" : "Пользователь")).slice(0, 40)
  }, { onConflict: "id", ignoreDuplicates: true });
  if (error) console.warn("Profile setup:", error.message);
  const { data } = await supabase.from("profiles").select("username,display_name").eq("id", user.id).maybeSingle();
  return data;
}
function showApp(user, profile) {
  currentUser = user;
  $("auth-screen").classList.add("hidden");
  $("app").classList.remove("hidden");
  const display = profile?.display_name || (user.is_anonymous ? "Гость" : "Пользователь");
  $("user-label").textContent = user.is_anonymous ? "Гость · данные на этом устройстве" : display;
  $("profile-name").textContent = display;
  $("profile-handle").textContent = "@" + (profile?.username || "loopi_user");
  $("profile-avatar").textContent = display.slice(0,1).toUpperCase();
  $("link-google").classList.toggle("hidden", !user.is_anonymous);
  loadFeed();
  loadProfileStats();
}
async function handleSession(session) {
  if (!session?.user) {
    currentUser = null;
    $("app").classList.add("hidden");
    $("auth-screen").classList.remove("hidden");
    return;
  }
  const profile = await ensureProfile(session.user);
  showApp(session.user, profile);
}
async function signInGuest() {
  showAuthError("");
  const { data, error } = await supabase.auth.signInAnonymously();
  if (error) return showAuthError("Не удалось войти как гость: " + error.message);
  await handleSession(data.session);
}
async function signInGoogle() {
  showAuthError("");
  const { data: sessionData } = await supabase.auth.getSession();
  const user = sessionData.session?.user;
  const result = user?.is_anonymous
    ? await supabase.auth.linkIdentity({ provider: "google", options: { redirectTo: window.location.href } })
    : await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.href } });
  if (result.error) {
    showAuthError(result.error.message.includes("manual")
      ? "Чтобы сохранить гостевые данные, включи Manual Identity Linking в Supabase Auth."
      : "Google-вход пока не настроен. Проверь провайдера Google в Supabase.");
  }
}
async function switchTab(tab) {
  currentTab = tab;
  for (const name of ["feed","saved","profile"]) $(name + "-view").classList.toggle("hidden", name !== tab);
  document.querySelectorAll("[data-tab]").forEach((el) => el.classList.toggle("active", el.dataset.tab === tab));
  $("page-title").textContent = ({feed:"Для тебя",saved:"Сохранённое",profile:"Профиль"})[tab];
  if (tab === "saved") loadSaved();
  if (tab === "profile") loadProfileStats();
}
async function loadFeed() {
  const { data: videos, error } = await supabase.from("videos")
    .select("id,user_id,caption,storage_path,created_at,status")
    .eq("status", "approved").order("created_at", { ascending: false }).limit(30);
  const list = $("feed-list");
  if (error) { list.innerHTML = '<div class="empty-state"><h2>Не удалось загрузить ленту</h2><p>Проверь подключение и настройки базы данных.</p></div>'; return; }
  feedCache = videos || [];
  if (!feedCache.length) {
    list.innerHTML = '<div class="empty-state"><div class="empty-icon">▶</div><h2>Лента скоро оживёт</h2><p>Здесь появятся одобренные видео. Загрузка доступна после входа через Google.</p></div>';
    return;
  }
  const ids = [...new Set(feedCache.map(v => v.user_id))];
  const [{ data: profiles }, { data: likes }] = await Promise.all([
    supabase.from("profiles").select("id,username,display_name").in("id", ids),
    supabase.from("video_likes").select("video_id,user_id").in("video_id", feedCache.map(v => v.id))
  ]);
  const profileMap = new Map((profiles || []).map(p => [p.id,p]));
  const liked = new Set((likes || []).filter(l => l.user_id === currentUser.id).map(l => l.video_id));
  const counts = new Map();
  (likes || []).forEach(l => counts.set(l.video_id,(counts.get(l.video_id)||0)+1));
  const rendered = await Promise.all(feedCache.map(async video => {
    const { data: signed } = await supabase.storage.from("loopi-videos").createSignedUrl(video.storage_path, 3600);
    const profile = profileMap.get(video.user_id);
    return `<article class="video-card" data-video="${video.id}">
      <video src="${signed?.signedUrl || ""}" controls playsinline preload="metadata"></video>
      <div class="video-overlay"><div class="video-author">@${escapeHtml(profile?.username || "loopi_user")}</div><p class="video-caption">${escapeHtml(video.caption)}</p></div>
      <div class="video-actions">
        <button class="action-btn ${liked.has(video.id)?"selected":""}" data-like="${video.id}" aria-label="Лайк">♥<small>${counts.get(video.id)||0}</small></button>
        <button class="action-btn" data-save="${video.id}" aria-label="Сохранить">▣<small>Сохранить</small></button>
      </div></article>`;
  }));
  list.innerHTML = rendered.join("");
  list.querySelectorAll("[data-like]").forEach(btn => btn.addEventListener("click", () => toggleLike(btn.dataset.like, btn)));
  list.querySelectorAll("[data-save]").forEach(btn => btn.addEventListener("click", () => saveVideo(btn.dataset.save)));
}
async function toggleLike(videoId, button) {
  const { data: existing } = await supabase.from("video_likes").select("video_id").eq("video_id",videoId).eq("user_id",currentUser.id).maybeSingle();
  if (existing) {
    const { error } = await supabase.from("video_likes").delete().eq("video_id",videoId).eq("user_id",currentUser.id);
    if (!error) { button.classList.remove("selected"); toast("Лайк убран"); }
  } else {
    const { error } = await supabase.from("video_likes").insert({video_id:videoId,user_id:currentUser.id});
    if (!error) { button.classList.add("selected"); toast("Лайк поставлен"); }
  }
  loadFeed();
}
async function saveVideo(videoId) {
  const { error } = await supabase.from("saved_videos").insert({video_id:videoId,user_id:currentUser.id});
  toast(error && error.code !== "23505" ? "Не удалось сохранить видео" : "Видео сохранено");
}
async function loadSaved() {
  const { data, error } = await supabase.from("saved_videos").select("video_id, videos(id,caption,user_id)").order("created_at",{ascending:false});
  const list = $("saved-list");
  if (error || !data?.length) { list.innerHTML = '<p class="muted">Пока ничего не сохранено.</p>'; return; }
  list.innerHTML = data.map(row => `<div class="saved-tile"><strong>▶ LOOPI</strong><p>${escapeHtml(row.videos?.caption || "Видео")}</p></div>`).join("");
}
async function loadProfileStats() {
  const [{count: videos},{count: likes}] = await Promise.all([
    supabase.from("videos").select("*",{count:"exact",head:true}).eq("user_id",currentUser.id),
    supabase.from("video_likes").select("video_id, videos!inner(user_id)",{count:"exact",head:true}).eq("videos.user_id",currentUser.id)
  ]);
  $("profile-videos").textContent = videos ?? 0;
  $("profile-likes").textContent = likes ?? 0;
}
async function uploadVideo(file) {
  if (!currentUser || currentUser.is_anonymous) return toast("Для загрузки сначала свяжи аккаунт с Google.");
  if (!file || !file.type.startsWith("video/")) return toast("Выбери видеофайл.");
  if (file.size > 100 * 1024 * 1024) return toast("Максимальный размер видео — 100 МБ.");
  const ext = (file.name.split(".").pop() || "mp4").toLowerCase().replace(/[^a-z0-9]/g,"") || "mp4";
  const path = currentUser.id + "/" + crypto.randomUUID() + "." + ext;
  toast("Загружаю видео…");
  const { error: uploadError } = await supabase.storage.from("loopi-videos").upload(path,file,{contentType:file.type,upsert:false});
  if (uploadError) return toast("Ошибка загрузки: " + uploadError.message);
  const caption = prompt("Добавь подпись к видео (необязательно):") || "";
  const { error } = await supabase.from("videos").insert({user_id:currentUser.id,storage_path:path,caption:caption.slice(0,180),status:"pending"});
  if (error) {
    await supabase.storage.from("loopi-videos").remove([path]);
    return toast("Не удалось отправить видео на проверку.");
  }
  toast("Видео отправлено на проверку. После одобрения оно появится в ленте.");
  $("video-file").value = "";
}
$("guest-login").addEventListener("click",signInGuest);
$("google-login").addEventListener("click",signInGoogle);
$("link-google").addEventListener("click",signInGoogle);
$("upload-open").addEventListener("click",() => {
  if (currentUser?.is_anonymous) return toast("Загрузка откроется после привязки Google.");
  $("video-file").click();
});
$("video-file").addEventListener("change",e => uploadVideo(e.target.files?.[0]));
document.querySelectorAll("[data-tab]").forEach(el => el.addEventListener("click",() => switchTab(el.dataset.tab)));
supabase.auth.onAuthStateChange((_event, session) => { queueMicrotask(() => { if (session?.user) handleSession(session); else handleSession(null); }); });
const { data: initial } = await supabase.auth.getSession();
if (initial.session?.user) await handleSession(initial.session);
