import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, setGlobalErrorHandler, type Me } from './api';
import { forget, isUnlocked } from './keys';
import { Layout } from './Layout';
import { BASE } from './route';
import { InvitePage } from './pages/Invite';
import { SignInPage } from './pages/SignIn';
import { UnlockPage } from './pages/Unlock';
import { Shell } from './ui';

type View =
  | { k: 'loading' }
  | { k: 'invite'; token: string }
  | { k: 'signin'; notice?: string }
  | { k: 'unlock'; me: Me }
  | { k: 'blocked'; message: string }
  | { k: 'home'; me: Me };

const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'touchstart', 'scroll'] as const;

// Read an invite token once, before React starts, then take it out of the address bar and history.
const START = (() => {
  const path = window.location.pathname;
  if (path !== BASE + '/invite' && path !== '/invite') return { invite: false, token: '' };
  const token = window.location.hash.slice(1);
  window.history.replaceState(null, '', BASE + '/invite');
  return { invite: true, token };
})();

export function App() {
  const [view, setView] = useState<View>({ k: 'loading' });
  const lastActivity = useRef(Date.now());

  const goSignIn = useCallback(async (notice?: string) => {
    await forget();
    window.history.replaceState(null, '', BASE);
    setView({ k: 'signin', notice });
  }, []);

  const sessionEnded = useCallback(
    (e: ApiError) => void goSignIn(e.reason === 'idle' ? e.message : 'Your session has ended. Sign in again.'),
    [goSignIn],
  );

  // Answers that change the whole page: session over, a Settings rule closed the Vault, or the password is due.
  useEffect(() => {
    setGlobalErrorHandler((e) => {
      if (e.reason === 'network' || e.reason === 'hours') {
        void forget().then(() => setView({ k: 'blocked', message: e.message }));
      } else if (e.reason === 'password_expired') {
        api<Me>('auth/me', undefined, { quiet: true }).then((me) => setView({ k: 'home', me })).catch(() => undefined);
      } else if (e.status === 401) {
        sessionEnded(e);
      }
    });
    return () => setGlobalErrorHandler(null);
  }, [sessionEnded]);

  // First load: an invite link, or an existing session.
  useEffect(() => {
    if (START.invite) {
      if (START.token) setView({ k: 'invite', token: START.token });
      else void goSignIn('That invite link is incomplete. Open the full link from your email.');
      return;
    }
    api<Me>('auth/me', undefined, { quiet: true })
      .then((me) => setView(isUnlocked() ? { k: 'home', me } : { k: 'unlock', me }))
      .catch((e: unknown) => {
        if (e instanceof ApiError && (e.reason === 'network' || e.reason === 'hours')) setView({ k: 'blocked', message: e.message });
        else if (e instanceof ApiError && e.reason === 'idle') void goSignIn(e.message);
        else void goSignIn(e instanceof ApiError && e.status !== 401 ? e.message : undefined);
      });
  }, [goSignIn]);

  // Idle time-out in the browser too: forget keys as soon as the limit passes (Design section 8).
  const signedIn = view.k === 'home' || view.k === 'unlock';
  const idleMinutes = signedIn ? view.me.idle_minutes : 0;
  useEffect(() => {
    if (!signedIn) return;
    lastActivity.current = Date.now();
    const touch = () => { lastActivity.current = Date.now(); };
    ACTIVITY_EVENTS.forEach((ev) => window.addEventListener(ev, touch, { passive: true }));
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity.current > idleMinutes * 60_000) {
        window.clearInterval(timer);
        // Ask the server, which ends the session and records it in the audit log.
        api<Me>('auth/me', undefined, { quiet: true })
          .then(async () => {
            await api('auth/logout', {}).catch(() => undefined);
            await goSignIn(`You were signed out after ${idleMinutes} minutes without activity. Sign in again.`);
          })
          .catch((e: unknown) => (e instanceof ApiError ? sessionEnded(e) : goSignIn()));
      }
    }, 15_000);
    return () => {
      window.clearInterval(timer);
      ACTIVITY_EVENTS.forEach((ev) => window.removeEventListener(ev, touch));
    };
  }, [signedIn, idleMinutes, goSignIn, sessionEnded]);

  async function signOut() {
    try {
      await api('auth/logout', {});
    } catch {
      /* already signed out */
    }
    await goSignIn('You have signed out.');
  }

  const signedInAs = (me: Me) => {
    window.history.replaceState(null, '', BASE);
    setView({ k: 'home', me });
  };

  switch (view.k) {
    case 'loading':
      return <Shell><p className="hint">Loading…</p></Shell>;
    case 'invite':
      return <InvitePage token={view.token} onDone={signedInAs} />;
    case 'signin':
      return <SignInPage notice={view.notice} onDone={signedInAs} />;
    case 'unlock':
      return <UnlockPage me={view.me} onUnlocked={() => setView({ k: 'home', me: view.me })} onSignOut={signOut} />;
    case 'blocked':
      return (
        <Shell>
          <h1>Not available now</h1>
          <p className="note bad" role="alert">{view.message}</p>
          <button type="button" className="btn wide" onClick={() => void goSignIn()}>Try again</button>
        </Shell>
      );
    case 'home':
      return <Layout me={view.me} onMe={(me) => setView({ k: 'home', me })} onSignOut={signOut} />;
  }
}
