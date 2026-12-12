"use client";

import { trackActivity, flushActivity } from "@/lib/activity-client";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { ArrowRight, BadgeCheck, BookOpen, Cloud, Download, GraduationCap, KeyRound, LayoutDashboard, LogOut, ShieldCheck, UserRound } from "lucide-react";
import { WorkspaceHeading } from "@/components/layout/workspace-heading";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase/client";
import { clearLearningData, restoreFromCloud, saveToCloud } from "@/lib/cloud-storage";
import { StudentIdentity } from "@/components/kairo/student-identity";
import { ProfileEditor } from "@/components/account/profile-editor";

export default function AccountPage() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [signup, setSignup] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [cloudStatus, setCloudStatus] = useState("Dəyişikliklər avtomatik sinxronlaşdırılır.");

  useEffect(() => {
    const onStatus = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (detail) setCloudStatus(detail);
    };
    window.addEventListener("kairo:cloud-status", onStatus);
    return () => window.removeEventListener("kairo:cloud-status", onStatus);
  }, []);

  useEffect(() => {
    let active = true;
    try {
      const db = getSupabase();
      void db.auth.getUser().then(async ({ data }) => {
        if (!active) return;
        setUser(data.user);
        if (data.user) {
          const { data: isAdmin } = await db.rpc("is_admin");
          if (active) setAdmin(isAdmin === true);
        }
        if (active) setLoading(false);
      }).catch(() => { if (active) { setMessage("Hesab xidməti ilə əlaqə qurulmadı."); setLoading(false); } });
      const { data: listener } = db.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        setUser(session?.user ?? null);
        if (event === "PASSWORD_RECOVERY") setRecovery(true);
      });
      return () => { active = false; listener.subscription.unsubscribe(); };
    } catch (error) {
      queueMicrotask(() => { if (active) { setMessage((error as Error).message); setLoading(false); } });
    }
    return () => { active = false; };
  }, []);

  useEffect(()=>{if(!user?.email_confirmed_at||recovery)return;const next=new URLSearchParams(window.location.search).get("next");if(next&&/^\/(?:kairo(?:\/[a-zA-Z0-9/_-]+)?|dashboard|plan|results|quiz)$/.test(next))window.location.replace(next);},[user,recovery]);
  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage("");
    try { await action(); } catch (error) { setMessage(error instanceof Error ? error.message : "Əməliyyat alınmadı."); }
    finally { setBusy(false); }
  }

  async function signInWithGoogle() {
    await run(async () => {
      const requestedNext = new URLSearchParams(window.location.search).get("next");
      const safeNext = requestedNext && /^\/(?:kairo(?:\/[a-zA-Z0-9/_-]+)?|dashboard|plan|results|quiz)$/.test(requestedNext)
        ? requestedNext
        : "/dashboard";
      const redirect = new URL("/account", window.location.origin);
      redirect.searchParams.set("next", safeNext);
      const { error } = await getSupabase().auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: redirect.toString(),
          queryParams: { prompt: "select_account" },
        },
      });
      if (error) throw new Error("Google girişi başlamadı. Bir az sonra yenidən cəhd edin.");
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const db = getSupabase();
      if (recovery) {
        const { error } = await db.auth.updateUser({ password });
        if (error) throw new Error("Şifrə yenilənmədi. Ən azı 10 simvol istifadə edin.");
        setRecovery(false); setPassword(""); setMessage("Şifrəniz yeniləndi."); return;
      }
      if (signup) {
        const { error } = await db.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: `${window.location.origin}/account` } });
        if (error) throw new Error("Qeydiyyat alınmadı. Ünvanı yoxlayın və bir az sonra yenidən cəhd edin.");
        setMessage("E-poçtunuza göndərilən təsdiq keçidini açın, sonra hesabınıza daxil olun."); setSignup(false); setPassword("");
      } else {
        const { data, error } = await db.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw new Error("E-poçt və ya şifrə yanlışdır, yaxud e-poçt təsdiqlənməyib.");
        // A different account must never inherit another student's browser records.
        const previousOwner = localStorage.getItem("kairo.cloud.owner");
        if (previousOwner && previousOwner !== data.user.id) clearLearningData();
        localStorage.setItem("kairo.cloud.owner", data.user.id);
        const { data: isAdmin } = await db.rpc("is_admin");
        setAdmin(isAdmin === true); setUser(data.user); setPassword("");
        setMessage("Daxil oldunuz. Təhsil məlumatlarınız avtomatik yüklənir və saxlanır.");
      }
    });
  }

  return <div className="kairo-page"><Navbar /><main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 md:px-6 md:py-16">
    <WorkspaceHeading index="07 / HESAB MƏRKƏZİ" title={user ? "Hesab ayarları" : "Təhsil yolun, bir yerdə."} description={user ? "Profilini, öyrənmə məlumatlarını və hesab təhlükəsizliyini idarə et." : "Profilin, nəticələrin və fərdi planın. Harada olursan ol, qaldığın yerdən davam et."} />
    {loading ? <p role="status">Hesab yoxlanılır…</p> : user ? <div className="grid items-start gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="kairo-card account-center-menu rounded-2xl p-4 lg:sticky lg:top-24" aria-label="Hesab bölmələri">
        <p className="eyebrow px-3 py-2">HESABIN</p>
        <nav className="grid gap-1" aria-label="Hesab naviqasiyası">
          <a className="account-center-nav-link" href="#account-overview"><UserRound size={16}/> Ümumi baxış</a>
          <a className="account-center-nav-link" href="#profile-settings"><BadgeCheck size={16}/> Şəxsi profil</a>
          <a className="account-center-nav-link" href="#account-security"><KeyRound size={16}/> Hesab və giriş</a>
          <a className="account-center-nav-link" href="#account-learning"><BookOpen size={16}/> Təhsil bölmələri</a>
          <a className="account-center-nav-link" href="#account-sync"><Cloud size={16}/> Bulud yaddaşı</a>
          {admin && <Link className="account-center-nav-link" href="/admin"><ShieldCheck size={16}/> Admin paneli</Link>}
        </nav>
      </aside>
      <div className="grid min-w-0 gap-5">
        <section id="account-overview" className="kairo-card scroll-mt-24 rounded-2xl p-5 md:p-7">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-4"><div><p className="eyebrow">ŞƏXSİ HESAB</p><h2 className="mt-2 text-2xl font-semibold">Xoş gəldin{user.user_metadata?.full_name ? `, ${String(user.user_metadata.full_name).split(" ")[0]}` : ""}</h2><p className="kairo-muted mt-2 text-sm">Hesab məlumatların və şagird identifikatorun.</p></div><span className="inline-flex items-center gap-2 rounded-full border border-white/10 px-3 py-2 text-xs"><BadgeCheck size={15} className="text-red-400"/>{admin ? "Administrator" : "Təsdiqlənmiş hesab"}</span></div>
          <StudentIdentity />
        </section>
        <ProfileEditor userId={user.id} />
        <section id="account-security" className="kairo-card scroll-mt-24 rounded-2xl p-5 md:p-7">
          <div className="flex items-start gap-4"><div className="grid size-11 shrink-0 place-items-center rounded-xl bg-red-500/10 text-red-400"><KeyRound size={20}/></div><div className="min-w-0 flex-1"><h2 className="text-lg font-semibold">Hesab və təhlükəsizlik</h2><p className="kairo-muted mt-1 text-sm">Giriş üsulunu yoxla və sessiyalarını idarə et.</p></div></div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-white/10 p-4"><p className="eyebrow">E-POÇT</p><p className="mt-2 break-all text-sm">{user.email || "E-poçt göstərilməyib"}</p><p className="kairo-muted mt-1 text-xs">{user.email_confirmed_at ? "Təsdiqlənib" : "Təsdiq gözləyir"}</p></div><div className="rounded-xl border border-white/10 p-4"><p className="eyebrow">GİRİŞ ÜSULU</p><p className="mt-2 text-sm">{Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers.map((provider: string) => provider === "google" ? "Google" : provider === "email" ? "E-poçt və şifrə" : provider).join(" · ") : "Hesab girişi"}</p><p className="kairo-muted mt-1 text-xs">Giriş üsulları məxfi saxlanılır.</p></div></div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><button type="button" disabled={busy || !user.email} className="account-center-action" onClick={() => void run(async () => { const { error } = await getSupabase().auth.resetPasswordForEmail(user.email!, { redirectTo: `${window.location.origin}/account` }); if (error) throw new Error("Şifrə bərpa keçidi göndərilmədi."); setMessage("Hesab mövcuddursa, şifrə yeniləmə keçidi e-poçtuna göndərildi."); })}><KeyRound size={15}/> Şifrəni yenilə</button><button type="button" disabled={busy} className="account-center-action account-center-action-danger" onClick={() => { if (!window.confirm("Hesab bütün cihazlardan çıxarılacaq. Davam edilsin?")) return; void run(async () => { trackActivity("auth.signed_out"); await flushActivity();
          const { error } = await getSupabase().auth.signOut({ scope: "global" }); if (error) throw error; clearLearningData(); localStorage.removeItem("kairo.cloud.owner"); setUser(null); setAdmin(false); setMessage("Hesab bütün cihazlardan çıxarıldı."); }); }}><LogOut size={15}/> Bütün cihazlardan çıxış</button></div>
        </section>
        <section id="account-learning" className="kairo-card scroll-mt-24 rounded-2xl p-5 md:p-7"><p className="eyebrow">DAVAM ET</p><h2 className="mt-2 text-lg font-semibold">Təhsil bölmələrin</h2><div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Link className="account-center-shortcut" href="/dashboard"><LayoutDashboard size={18}/><span><strong>İnkişaf</strong><small>Gündəlik irəliləyişin</small></span><ArrowRight size={15}/></Link><Link className="account-center-shortcut" href="/results"><BookOpen size={18}/><span><strong>Nəticələr</strong><small>Sınaq tarixçən</small></span><ArrowRight size={15}/></Link><Link className="account-center-shortcut" href="/plan"><BadgeCheck size={18}/><span><strong>Təhsil planı</strong><small>Fərdi planların</small></span><ArrowRight size={15}/></Link><Link className="account-center-shortcut" href="/kairo/university-goals"><GraduationCap size={18}/><span><strong>Universitet hədəfi</strong><small>İxtisas seçimin</small></span><ArrowRight size={15}/></Link></div></section>
        <section id="account-sync" className="kairo-card scroll-mt-24 rounded-2xl p-5 md:p-6"><div className="flex flex-wrap items-center justify-between gap-4"><div className="flex min-w-0 items-center gap-3"><div className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-500/10 text-red-400"><Cloud size={19}/></div><div><h2 className="font-semibold">Bulud yaddaşı</h2><p className="kairo-muted mt-1 text-xs" role="status">{cloudStatus}</p></div></div><div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy} onClick={() => void run(async () => { await saveToCloud(); setCloudStatus("Məlumatlar indi bazaya saxlanıldı."); setMessage("Təhsil məlumatların bazada saxlanıldı."); })}><Cloud className="mr-2 size-4"/>İndi saxla</Button><Button size="sm" variant="secondary" disabled={busy} onClick={() => { if (!window.confirm("Bu cihazdakı təhsil məlumatları bazadakı nüsxə ilə əvəzlənəcək. Davam edilsin?")) return; void run(async () => { await restoreFromCloud(); setCloudStatus("Bazadakı məlumatlar bu cihaza bərpa edildi."); setMessage("Məlumatlar bərpa olundu. Dashboard-a keçə bilərsiniz."); }); }}><Download className="mr-2 size-4"/>Bərpa et</Button></div></div><p className="kairo-muted mt-3 text-xs">Bərpa bu cihazdakı təhsil məlumatlarını əvəz edə bilər. Tema və dil seçimin toxunulmaz qalır.</p></section>
      </div>
    </div> : <div className="mx-auto grid w-full max-w-xl gap-6">
      <section className="rounded-3xl border border-white/10 bg-white/5 p-6 md:p-8">
        <UserRound className="mb-5 size-8 text-red-400" /><h2 className="text-xl font-semibold">{recovery ? "Yeni şifrə" : signup ? "Hesab yarat" : "Xoş gəldin"}</h2>
          {!recovery && <button type="button" disabled={busy} onClick={() => void signInWithGoogle()} className="mt-6 flex w-full items-center justify-center gap-3 rounded-xl border border-white/20 bg-white px-4 py-3 font-medium text-[#202124] transition hover:bg-zinc-100 disabled:cursor-wait disabled:opacity-60"><svg aria-hidden="true" viewBox="0 0 48 48" className="size-5"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.01 13.22l7.98 6.19C11.88 13.72 17.43 9.5 24 9.5Z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.75 7.18l7.73 6C44.43 37.98 46.98 31.88 46.98 24.55Z"/><path fill="#FBBC05" d="M9.99 28.59A14.4 14.4 0 0 1 9.22 24c0-1.59.28-3.13.77-4.59l-7.98-6.2A23.9 23.9 0 0 0 0 24c0 3.87.93 7.53 2.58 10.78l7.41-6.19Z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6C30.03 37.88 27.2 39 24 39c-6.57 0-12.12-4.22-14.01-10.09l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/></svg>{busy ? "Google-a qoşulur…" : "Google hesabı ilə davam et"}</button>}
          {!recovery && <div className="my-5 flex items-center gap-3 text-xs text-zinc-500"><span className="h-px flex-1 bg-white/10"/><span>və ya e-poçtla</span><span className="h-px flex-1 bg-white/10"/></div>}
          <form onSubmit={submit} className={recovery ? "mt-6 space-y-4" : "space-y-4"}>
          {!recovery && <label className="block text-sm">E-poçt<input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className="mt-2 w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3" /></label>}
          <label className="block text-sm">Şifrə<input type="password" required minLength={signup || recovery ? 10 : 1} maxLength={128} autoComplete={signup || recovery ? "new-password" : "current-password"} value={password} onChange={e => setPassword(e.target.value)} className="mt-2 w-full rounded-xl border border-white/15 bg-black/20 px-4 py-3" /></label>
          <Button type="submit" className="w-full" disabled={busy}>{busy ? "Gözləyin…" : recovery ? "Şifrəni yenilə" : signup ? "Qeydiyyatdan keç" : "Daxil ol"}</Button>
          {!recovery && <><button type="button" disabled={busy} className="text-sm text-red-400" onClick={() => { setSignup(!signup); setMessage(""); }}>{signup ? "Hesabın var? Daxil ol" : "Yeni hesab yarat"}</button><button type="button" disabled={busy} className="block text-sm text-zinc-400" onClick={() => void run(async () => {
            if (!email.includes("@")) throw new Error("Əvvəlcə e-poçt ünvanını daxil edin.");
            const { error } = await getSupabase().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/account` });
            if (error) throw new Error("Sorğu göndərilmədi. Bir az sonra yenidən cəhd edin.");
            setMessage("Hesab mövcuddursa, şifrə bərpa keçidi e-poçtunuza göndərildi.");
          })}>Şifrəni unutmusunuz?</button></>}
          </form>
      </section>
    </div>}
    {message && <p role="status" aria-live="polite" className="mt-6 rounded-2xl border border-red-400/20 bg-red-400/10 p-4 text-sm">{message}</p>}
  </main><Footer /></div>;
}

